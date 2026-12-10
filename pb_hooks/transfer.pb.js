/// <reference path="../pb_data/types.d.ts" />
// Stock Out (โอนสินค้าออก) / Stock In (รับสินค้าเข้า) / Stock In Out View like the SabuySoft manual.
// POST /api/pos/transfer/out  { from_branch?, to_branch, note, replaces?, force?, lines: [{ product, unit, qty }] }
//   goods leave the sending branch now (FIFO lots, cost kept per piece); the doc waits for the other branch.
//   replaces = edit: the old transfer is undone (also when it was received already: a wrong document must always be fixable)
//   and the new one keeps its number; a received one stays received.
// POST /api/pos/transfer/{id}/in    the receiving branch takes the goods in (same cost and lot dates).
// POST /api/pos/transfer/{id}/void  { force? } goods go back to the sending branch (and leave the receiving one if received).

routerAdd(
  "POST",
  "/api/pos/transfer/out",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    const body = e.requestInfo().body || {};
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    if (!body.to_branch) throw new BadRequestError("เลือกสาขาปลายทาง (Branch To Name)");
    if (!(pos.can(e.auth, "StockOut") || pos.can(e.auth, "StockTransfer"))) throw new ForbiddenError("ไม่มีสิทธิ์โอนสินค้าออก (Stock Out)");
    let result = null;
    $app.runInTransaction((tx) => {
      let old = null;
      if (body.replaces) {
        if (!(pos.can(e.auth, "EditCancelStockOut") || pos.can(e.auth, "StockTransfer"))) throw new ForbiddenError("ไม่มีสิทธิ์แก้ไขใบโอนสินค้า");
        old = tx.findRecordById("transfers", body.replaces);
        if (["void", "replaced"].includes(old.getString("status"))) throw new BadRequestError("ใบโอนนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      }
      const from = old ? old.getString("from_branch") : pos.resolveBranch(tx, e.auth, body.from_branch);
      const toB = tx.findRecordById("branches", body.to_branch);
      if (toB.getBool("active") === false) throw new BadRequestError("สาขาปลายทางปิดใช้งานอยู่");
      if (toB.id === from) throw new BadRequestError("สาขาต้นทางและปลายทางต้องไม่ซ้ำกัน");
      const touched = {};
      const wasReceived = old && old.getString("status") === "received";
      if (old) {
        sd.undoMoves(tx, "transfers", old.id, { back: "transfer_in", out: "transfer_out" }, e.auth.id, "แก้ไขใบโอน " + old.getString("doc_no")).forEach((id) => (touched[id] = 1));
        old.set("status", "replaced");
        tx.save(old);
      }
      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "transfer", from);
      const note = String(body.note || "");
      const tr = new Record(tx.findCollectionByNameOrId("transfers"));
      tr.load({ doc_no: docNo, from_branch: from, to_branch: toB.id, note, status: "sent", user: old ? old.getString("user") : e.auth.id, updated_by: e.auth.id,
        edit_count: old ? old.getInt("edit_count") + 1 : 0, replaces: old ? old.id : "", first_at: old ? old.getString("first_at") || old.getString("created") : new Date().toISOString(),
        created_by: old ? old.getString("created_by") || old.getString("user") : e.auth.id });
      tx.save(tr);
      const oldItems = old ? JSON.parse(old.getString("items") || "[]") : [];
      const items = [];
      lines.forEach((l, i) => {
        const p = tx.findRecordById("products", l.product);
        const prev = (Array.isArray(oldItems) ? oldItems : []).find((it) => it.product === p.id && it.unit === l.unit);
        const unit = l.unit || p.getString("unit");
        const factor = sd.unitFactor(tx, p, unit, prev ? prev.factor : 0);
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        const base = pos.r4(qty * factor);
        const pieces = [];
        const cost = pos.consume(tx, p, base, { branch: from, type: "transfer_out", ref_collection: "transfers", ref_id: tr.id, doc_no: docNo, user: e.auth.id, note }, true, pieces);
        touched[p.id] = 1;
        items.push({ product: p.id, legacy_pn: p.getInt("legacy_pn"), code: p.getString("code"), barcode: p.getString("barcode"), name: p.getString("name"), qty, unit, factor, base, decimal: p.getBool("allow_decimal"), cost, pieces });
      });
      sd.checkNegative(tx, from, Object.keys(touched), body.force === true);
      tr.set("items", items);
      tr.set("item_count", items.length);
      if (wasReceived) receive(tx, pos, tr, items, old.getString("received_by") || e.auth.id, old.getString("received_at"));
      tx.save(tr);
      result = { id: tr.id, doc_no: docNo, status: tr.getString("status") };
    });
    return e.json(200, result);

    // goods arrive at the receiving branch with the cost and lot dates they left with
    function receive(tx, pos, tr, items, userId, when) {
      for (const it of items) {
        const p = tx.findRecordById("products", it.product);
        for (const pc of it.pieces || []) {
          pos.addLot(tx, p, pc.qty, pc.unit_cost, { branch: tr.getString("to_branch"), source: "transfer", source_id: tr.id, doc_no: tr.getString("doc_no"), date: pc.date || undefined, vat_pct: pc.vat_pct,
            moveType: "transfer_in", ref_collection: "transfers", user: userId, note: tr.getString("note") });
        }
      }
      tr.set("status", "received");
      tr.set("received_by", userId);
      tr.set("received_at", when || new Date().toISOString());
    }
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/transfer/{id}/in",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!(pos.can(e.auth, "StockIn") || pos.can(e.auth, "StockTransfer"))) throw new ForbiddenError("ไม่มีสิทธิ์รับสินค้าเข้า (Stock In)");
    let result = null;
    $app.runInTransaction((tx) => {
      const tr = tx.findRecordById("transfers", e.request.pathValue("id"));
      if (tr.getString("status") !== "sent") throw new BadRequestError("ใบโอนนี้รับเข้าแล้ว หรือถูกยกเลิกไปแล้ว");
      // only someone who may work in the receiving branch takes the goods in
      pos.resolveBranch(tx, e.auth, tr.getString("to_branch"));
      for (const it of JSON.parse(tr.getString("items") || "[]")) {
        const p = tx.findRecordById("products", it.product);
        for (const pc of it.pieces || []) {
          pos.addLot(tx, p, pc.qty, pc.unit_cost, { branch: tr.getString("to_branch"), source: "transfer", source_id: tr.id, doc_no: tr.getString("doc_no"), date: pc.date || undefined, vat_pct: pc.vat_pct,
            moveType: "transfer_in", ref_collection: "transfers", user: e.auth.id, note: tr.getString("note") });
        }
      }
      tr.set("status", "received");
      tr.set("received_by", e.auth.id);
      tr.set("received_at", new Date().toISOString());
      tx.save(tr);
      result = { id: tr.id, doc_no: tr.getString("doc_no") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/transfer/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    if (!(pos.can(e.auth, "EditCancelStockOut") || pos.can(e.auth, "StockTransfer"))) throw new ForbiddenError("ไม่มีสิทธิ์ยกเลิกใบโอนสินค้า");
    const body = e.requestInfo().body || {};
    let result = null;
    $app.runInTransaction((tx) => {
      const tr = tx.findRecordById("transfers", e.request.pathValue("id"));
      if (["void", "replaced"].includes(tr.getString("status"))) throw new BadRequestError("ใบโอนนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      const touched = sd.undoMoves(tx, "transfers", tr.id, { back: "transfer_in", out: "transfer_out" }, e.auth.id, "ยกเลิกใบโอน " + tr.getString("doc_no"));
      if (tr.getString("status") === "received") sd.checkNegative(tx, tr.getString("to_branch"), touched, body.force === true);
      tr.set("status", "void");
      tr.set("updated_by", e.auth.id);
      tx.save(tr);
      result = { id: tr.id, doc_no: tr.getString("doc_no") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);
