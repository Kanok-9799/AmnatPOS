/// <reference path="../pb_data/types.d.ts" />
// Produce (ผลิตสินค้า) like SabuySoft: finished products come into stock, their raw materials (recipe per 1 smallest
// unit) go out; the finished goods' cost is what the materials cost. Each product's recipe is kept for next time.
// POST /api/pos/produce { date, comment, replaces?, force?, lines: [{ product, unit, qty, materials: [{ product, qty }] }] }
// POST /api/pos/produce/{id}/void { force? }

routerAdd(
  "POST",
  "/api/pos/produce",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    pos.need(e.auth, "Produce", "ไม่มีสิทธิ์ผลิตสินค้า (Produce)");
    const body = e.requestInfo().body || {};
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) throw new BadRequestError("ยังไม่มีสินค้าสำเร็จรูป");
    let result = null;
    $app.runInTransaction((tx) => {
      let old = null;
      if (body.replaces) {
        pos.need(e.auth, "CancelProduce", "ไม่มีสิทธิ์แก้ไข/ยกเลิกรายการผลิต");
        old = tx.findRecordById("produces", body.replaces);
        if (old.getString("status") !== "active") throw new BadRequestError("รายการผลิตนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      }
      const branch = old ? old.getString("branch") : pos.resolveBranch(tx, e.auth, body.branch);
      const when = body.date && !isNaN(new Date(body.date).getTime()) ? new Date(body.date).toISOString() : old ? new Date(old.getString("date").replace(" ", "T")).toISOString() : new Date().toISOString();
      const touched = {};
      const oldItems = old ? tx.findRecordsByFilter("produce_items", "produce = {:id}", "line", 0, 0, { id: old.id }) : [];
      if (old) {
        sd.undoMoves(tx, "produces", old.id, { back: "produce_in", out: "produce_out" }, e.auth.id, "แก้ไขรายการผลิต " + old.getString("doc_no")).forEach((id) => (touched[id] = 1));
        old.set("status", "replaced");
        tx.save(old);
      }
      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "produce", branch, when);
      const pr = new Record(tx.findCollectionByNameOrId("produces"));
      pr.load({ branch, doc_no: docNo, date: when, user: e.auth.id, status: "active", edit_count: old ? old.getInt("edit_count") + 1 : 0, comment: String(body.comment || ""), legacy_id: old ? old.getInt("legacy_id") : 0,
        created_by: old ? old.getString("created_by") || old.getString("user") : e.auth.id, first_at: old ? old.getString("first_at") || old.getString("created") : new Date().toISOString() });
      tx.save(pr);
      const itemsCol = tx.findCollectionByNameOrId("produce_items");
      const matCol = tx.findCollectionByNameOrId("produce_materials");
      const recipeCol = tx.findCollectionByNameOrId("product_materials");
      let costTotal = 0;
      lines.forEach((l, i) => {
        const p = tx.findRecordById("products", l.product);
        const prev = oldItems.find((it) => it.getString("product") === p.id && it.getString("unit") === l.unit);
        const factor = sd.unitFactor(tx, p, l.unit, prev ? prev.getFloat("factor") : 0);
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนผลิตต้องมากกว่า 0 (" + p.getString("name") + ")");
        const base = pos.r4(qty * factor);
        const mats = (Array.isArray(l.materials) ? l.materials : []).filter((m) => m && m.product && pos.num(m.qty) > 0);
        let cost = 0;
        mats.forEach((m, k) => {
          if (m.product === p.id) throw new BadRequestError("วัตถุดิบเป็นสินค้าตัวเดียวกับสินค้าสำเร็จรูปไม่ได้ (" + p.getString("name") + ")");
          const mp = tx.findRecordById("products", m.product);
          const use = pos.r4(pos.num(m.qty) * base);
          const c = pos.consume(tx, mp, use, { branch, type: "produce_out", ref_collection: "produces", ref_id: pr.id, doc_no: docNo, user: e.auth.id, note: "ผลิต " + p.getString("name") }, true);
          cost += c;
          touched[mp.id] = 1;
          const pm = new Record(matCol);
          pm.load({ produce: pr.id, line: i + 1, product: p.id, material: mp.id, name: mp.getString("name"), per_unit: pos.num(m.qty), qty: use, cost: c });
          tx.save(pm);
        });
        const unitCost = base ? pos.r4(cost / base) : 0;
        pos.addLot(tx, p, base, unitCost, { branch, source: "produce", source_id: pr.id, doc_no: docNo, date: when, moveType: "produce_in", ref_collection: "produces", user: e.auth.id });
        touched[p.id] = 1;
        const it = new Record(itemsCol);
        it.load({ produce: pr.id, line: i + 1, product: p.id, name: p.getString("name"), unit: l.unit || p.getString("unit"), factor, qty, base_qty: base, unit_cost: unitCost, cost: pos.r2(cost) });
        tx.save(it);
        costTotal += cost;
        // keep the recipe for next time (Produce screen edits it like SabuySoft's Raw Material list)
        if (l.save_recipe !== false) {
          for (const r of tx.findRecordsByFilter("product_materials", "product = {:p}", "", 0, 0, { p: p.id })) tx.delete(r);
          mats.forEach((m, k) => {
            const r = new Record(recipeCol);
            r.load({ product: p.id, line: k + 1, material: m.product, qty: pos.num(m.qty) });
            tx.save(r);
          });
          if (mats.length && !p.getBool("is_produced")) { p.set("is_produced", true); tx.save(p); }
        }
      });
      pr.set("cost_total", pos.r2(costTotal));
      tx.save(pr);
      sd.checkNegative(tx, branch, Object.keys(touched), body.force);
      result = { id: pr.id, doc_no: docNo, cost_total: pos.r2(costTotal), edit_count: pr.getInt("edit_count") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/produce/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    pos.need(e.auth, "CancelProduce", "ไม่มีสิทธิ์ยกเลิกรายการผลิต");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const pr = tx.findRecordById("produces", e.request.pathValue("id"));
      if (pr.getString("status") !== "active") throw new BadRequestError("รายการผลิตนี้ถูกยกเลิกไปแล้ว");
      const touched = sd.undoMoves(tx, "produces", pr.id, { back: "produce_in", out: "produce_out" }, e.auth.id, "ยกเลิกรายการผลิต " + pr.getString("doc_no"));
      pr.set("status", "void");
      tx.save(pr);
      sd.checkNegative(tx, pr.getString("branch"), touched, body.force);
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);
