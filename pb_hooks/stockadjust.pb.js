/// <reference path="../pb_data/types.d.ts" />
// Stock Adjustment (ปรับปรุงจำนวนสินค้าในคลังสินค้า) and Inventory Count (ตรวจนับสินค้า) like SabuySoft.
// POST /api/pos/stock-adjust { branch?, date, comment, replaces?, force?, lines: [{ product, unit, delta, counted?, unit_cost?, comment }] }
//   delta and counted are in the line's unit; unit_cost is per that unit (only used for goods added).
// POST /api/pos/stock-adjust/{id}/void { force? }
// GET  /api/pos/stock/count?branch=&group=&brand=      the branch's counting list and totals
// POST /api/pos/stock/count { branch?, product, qty, mode: "add" | "set" }   qty in the smallest unit
// POST /api/pos/stock/count/clear { branch? }

routerAdd(
  "POST",
  "/api/pos/stock-adjust",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    pos.need(e.auth, "StockAdjustment", "ไม่มีสิทธิ์ปรับปรุงสต็อก (Stock Adjustment)");
    const body = e.requestInfo().body || {};
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter((l) => l && l.product);
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    let result = null;
    $app.runInTransaction((tx) => {
      let old = null;
      if (body.replaces) {
        old = tx.findRecordById("stock_adjusts", body.replaces);
        if (old.getString("status") !== "active") throw new BadRequestError("เอกสารนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      }
      const branch = old ? old.getString("branch") : pos.resolveBranch(tx, e.auth, body.branch);
      const when = body.date && !isNaN(new Date(body.date).getTime()) ? new Date(body.date).toISOString() : old ? new Date(old.getString("date").replace(" ", "T")).toISOString() : new Date().toISOString();
      const touched = {};
      const oldItems = old ? tx.findRecordsByFilter("stock_adjust_items", "adjust = {:id}", "line", 0, 0, { id: old.id }) : [];
      if (old) {
        sd.undoMoves(tx, "stock_adjusts", old.id, { back: "adjust", out: "adjust" }, e.auth.id, "แก้ไขใบปรับปรุงสต็อก " + old.getString("doc_no")).forEach((id) => (touched[id] = 1));
        old.set("status", "replaced");
        tx.save(old);
      }
      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "adjust", branch, when);
      const doc = new Record(tx.findCollectionByNameOrId("stock_adjusts"));
      doc.load({
        branch, doc_no: docNo, date: when, user: e.auth.id, status: "active", edit_count: old ? old.getInt("edit_count") + 1 : 0, comment: String(body.comment || "").slice(0, 1000),
        legacy_id: old ? old.getInt("legacy_id") : 0, created_by: old ? old.getString("created_by") || old.getString("user") : e.auth.id,
        first_at: old ? old.getString("first_at") || old.getString("created") : new Date().toISOString(),
      });
      tx.save(doc);
      const itemsCol = tx.findCollectionByNameOrId("stock_adjust_items");
      let qtyUp = 0, valueUp = 0, qtyDown = 0, valueDown = 0;
      lines.forEach((l, i) => {
        const p = tx.findRecordById("products", l.product);
        const prev = oldItems.find((it) => it.getString("product") === p.id && it.getString("unit") === l.unit);
        const unit = l.unit || p.getString("unit");
        const factor = sd.unitFactor(tx, p, unit, prev ? prev.getFloat("factor") : 0);
        const before = pos.branchQty(tx, p.id, branch);
        const delta = pos.r4(pos.num(l.delta));
        const base = pos.r4(delta * factor);
        let unitCost = l.unit_cost === undefined || l.unit_cost === null || l.unit_cost === "" ? (p.getFloat("last_buy_cost") || p.getFloat("std_cost")) * factor : pos.num(l.unit_cost);
        if (unitCost < 0) unitCost = 0;
        let value = 0;
        const ctx = { branch, doc_no: docNo, user: e.auth.id, note: String(l.comment || body.comment || "").slice(0, 300) };
        if (base > 0) {
          pos.addLot(tx, p, base, unitCost / factor, { branch, source: "adjust", source_id: doc.id, doc_no: docNo, date: when, moveType: "adjust", ref_collection: "stock_adjusts", user: e.auth.id, note: ctx.note });
          value = pos.r2(base * (unitCost / factor));
          qtyUp += base; valueUp += value;
        } else if (base < 0) {
          value = pos.r2(pos.consume(tx, p, -base, Object.assign({ type: "adjust", ref_collection: "stock_adjusts", ref_id: doc.id }, ctx), true));
          unitCost = base ? pos.r4((value / -base) * factor) : 0;
          qtyDown += -base; valueDown += value;
        }
        if (base) touched[p.id] = 1;
        const it = new Record(itemsCol);
        it.load({
          adjust: doc.id, line: i + 1, product: p.id, name: p.getString("name"), unit, factor, stock_qty: pos.r4(before / factor),
          counted: pos.r4(before / factor + delta), delta, base_delta: base, unit_cost: pos.r4(unitCost), value, comment: String(l.comment || "").slice(0, 500),
        });
        tx.save(it);
      });
      doc.set("qty_up", pos.r4(qtyUp));
      doc.set("value_up", pos.r2(valueUp));
      doc.set("qty_down", pos.r4(qtyDown));
      doc.set("value_down", pos.r2(valueDown));
      tx.save(doc);
      sd.checkNegative(tx, branch, Object.keys(touched), body.force);
      result = { id: doc.id, doc_no: docNo, edit_count: doc.getInt("edit_count"), qty_up: pos.r4(qtyUp), qty_down: pos.r4(qtyDown) };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/stock-adjust/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    pos.need(e.auth, "StockAdjustment", "ไม่มีสิทธิ์ปรับปรุงสต็อก (Stock Adjustment)");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const doc = tx.findRecordById("stock_adjusts", e.request.pathValue("id"));
      if (doc.getString("status") !== "active") throw new BadRequestError("เอกสารนี้ถูกยกเลิกไปแล้ว");
      const touched = sd.undoMoves(tx, "stock_adjusts", doc.id, { back: "adjust", out: "adjust" }, e.auth.id, "ยกเลิกใบปรับปรุงสต็อก " + doc.getString("doc_no"));
      doc.set("status", "void");
      doc.set("user", e.auth.id);
      tx.save(doc);
      sd.checkNegative(tx, doc.getString("branch"), touched, body.force);
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// ---------- Inventory Count ----------
routerAdd(
  "GET",
  "/api/pos/stock/count",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.can(e.auth, "InventoryCount") && !pos.can(e.auth, "StockAdjustment")) throw new ForbiddenError("ไม่มีสิทธิ์ตรวจนับสินค้า");
    const qv = (k) => String(e.request.url.query().get(k) || "").trim();
    const branch = pos.resolveBranch($app, e.auth, qv("branch"));
    const where = ["p.active = 1"];
    const params = { branch };
    if (qv("group")) { where.push('p."group" = {:grp}'); params.grp = qv("group"); }
    if (qv("brand")) { where.push("p.brand = {:brand}"); params.brand = qv("brand"); }
    const rows = arrayOf(new DynamicModel({ id: "", pn: 0, code: "", barcode: "", name: "", unit: "", dec: 0, stock: -0, counted: -0, uname: "", updated: "" }));
    $app
      .db()
      .newQuery(
        `SELECT p.id AS id, IFNULL(p.legacy_pn,0) AS pn, p.code AS code, p.barcode AS barcode, p.name AS name, p.unit AS unit, IFNULL(p.allow_decimal,0) AS dec,
          IFNULL(s.qty,0) AS stock, c.qty AS counted, IFNULL(u.name,'') AS uname, c.updated AS updated
         FROM stock_counts c JOIN products p ON p.id = c.product
         LEFT JOIN branch_stock s ON s.product = c.product AND s.branch = c.branch
         LEFT JOIN users u ON u.id = c.user
         WHERE c.branch = {:branch} AND ${where.join(" AND ")} ORDER BY c.updated DESC`
      )
      .bind(params)
      .all(rows);
    const tot = new DynamicModel({ n: 0 });
    $app
      .db()
      .newQuery(`SELECT COUNT(*) AS n FROM branch_stock s JOIN products p ON p.id = s.product WHERE s.branch = {:branch} AND s.qty > 0 AND ${where.join(" AND ")}`)
      .bind(params)
      .one(tot);
    const items = rows.map((x) => ({ id: x.id, pn: x.pn, code: x.code, barcode: x.barcode, name: x.name, unit: x.unit, dec: !!x.dec, stock: x.stock, counted: x.counted, diff: pos.r4(x.counted - x.stock), user: x.uname, updated: x.updated }));
    return e.json(200, {
      branch,
      items,
      totals: { in_stock: tot.n, counted: items.length, short: items.filter((x) => x.diff < 0).length, over: items.filter((x) => x.diff > 0).length },
    });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/stock/count",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.can(e.auth, "InputInventoryCount") && !pos.can(e.auth, "InventoryCount")) throw new ForbiddenError("ไม่มีสิทธิ์ป้อนข้อมูลตรวจนับ");
    const body = e.requestInfo().body || {};
    let out = null;
    $app.runInTransaction((tx) => {
      const branch = pos.resolveBranch(tx, e.auth, body.branch);
      const p = tx.findRecordById("products", body.product);
      const qty = pos.r4(pos.num(body.qty));
      const found = tx.findRecordsByFilter("stock_counts", "branch = {:b} && product = {:p}", "", 1, 0, { b: branch, p: p.id });
      const rec = found.length ? found[0] : new Record(tx.findCollectionByNameOrId("stock_counts"));
      const now = found.length && body.mode !== "set" ? pos.r4(rec.getFloat("qty") + qty) : qty;
      if (now < 0) throw new BadRequestError("จำนวนที่นับได้ต้องไม่ติดลบ");
      rec.load({ branch, product: p.id, qty: now, user: e.auth.id });
      tx.save(rec);
      out = { product: p.id, name: p.getString("name"), counted: now, stock: pos.branchQty(tx, p.id, branch) };
    });
    return e.json(200, out);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/stock/count/clear",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "InventoryCount", "ไม่มีสิทธิ์ตรวจนับสินค้า");
    const body = e.requestInfo().body || {};
    let n = 0;
    $app.runInTransaction((tx) => {
      const branch = pos.resolveBranch(tx, e.auth, body.branch);
      if (body.product) {
        for (const r of tx.findRecordsByFilter("stock_counts", "branch = {:b} && product = {:p}", "", 0, 0, { b: branch, p: body.product })) { tx.delete(r); n++; }
      } else {
        n = tx.db().newQuery("DELETE FROM stock_counts WHERE branch = {:b}").bind({ b: branch }).execute().rowsAffected();
      }
    });
    return e.json(200, { removed: n });
  },
  $apis.requireAuth("users")
);
