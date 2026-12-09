/// <reference path="../pb_data/types.d.ts" />
// Borrowing goods between shops / branches (ยืมสินค้า). See pb_migrations/1765200000_loans.js.

// POST /api/pos/loans  { from_branch?, to_branch, borrower_name, due_date, note, lines: [{ product, unit?, qty }] }
// Staff lend from their own branch, or another branch they may log in to (Data > Officer).
routerAdd(
  "POST",
  "/api/pos/loans",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    if (!body.to_branch) throw new BadRequestError("เลือกร้าน/สาขาที่ยืม");
    pos.need(e.auth, "StockLoan", "ไม่มีสิทธิ์ทำใบยืมสินค้า");
    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      const from = pos.resolveBranch(tx, e.auth, body.from_branch);
      const toB = tx.findRecordById("branches", body.to_branch);
      if (toB.id === from) throw new BadRequestError("ร้านที่ให้ยืมและร้านที่ยืมต้องไม่ซ้ำกัน");
      if (toB.getBool("active") === false) throw new BadRequestError("ร้าน/สาขาที่ยืมปิดใช้งานอยู่");
      const now = new Date().toISOString();
      const docNo = pos.nextDocNo(tx, "loan", from);
      const loan = new Record(tx.findCollectionByNameOrId("loans"));
      loan.load({
        doc_no: docNo, date: now, from_branch: from, to_branch: toB.id, user: e.auth.id, status: "open",
        borrower_name: String(body.borrower_name || "").slice(0, 200), due_date: body.due_date ? new Date(body.due_date).toISOString() : "",
        note: String(body.note || "").slice(0, 1000),
      });
      tx.save(loan);
      const itemsCol = tx.findCollectionByNameOrId("loan_items");
      let total = 0;
      lines.forEach((l, i) => {
        const p = tx.findRecordById("products", l.product);
        let factor = 1;
        if (l.unit) {
          const u = tx.findRecordById("product_units", l.unit);
          if (u.getString("product") !== p.id) throw new BadRequestError("หน่วยไม่ตรงกับสินค้า (บรรทัด " + (i + 1) + ")");
          factor = u.getFloat("factor") || 1;
        }
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        const base = pos.r4(qty * factor);
        const cost = pos.transfer(tx, p, base, from, toB.id, {
          doc_no: docNo, user: e.auth.id, note: "ยืม " + toB.getString("name"), allowNegative: cfg.allowNegative,
          outType: "loan_out", inType: "loan_in", source: "loan", ref_collection: "loans", ref_id: loan.id,
        });
        total += cost;
        const it = new Record(itemsCol);
        it.load({ loan: loan.id, product: p.id, name: p.getString("name"), unit: p.getString("unit"), qty: base, qty_returned: 0, qty_settled: 0, unit_cost: pos.r4(cost / base) });
        tx.save(it);
      });
      loan.set("cost_total", pos.r2(total));
      loan.set("cost_open", pos.r2(total));
      tx.save(loan);
      result = { id: loan.id, doc_no: docNo, cost: pos.r2(total) };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

// POST /api/pos/loans/{id}/return  { lines: [{ item, qty }], note }   qty in the smallest unit
// Done by the borrowing branch (or a manager): the goods go back to the lender.
routerAdd(
  "POST",
  "/api/pos/loans/{id}/return",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const lib = require(`${__hooks}/lib/loans.js`);
    const body = e.requestInfo().body || {};
    const lines = Array.isArray(body.lines) ? body.lines : [];
    pos.need(e.auth, "StockLoan", "ไม่มีสิทธิ์รับคืนสินค้ายืม");
    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      const loan = tx.findRecordById("loans", e.request.pathValue("id"));
      if (loan.getString("status") !== "open") throw new BadRequestError("ใบยืมนี้ปิดแล้ว");
      const from = loan.getString("from_branch");
      const to = pos.resolveBranch(tx, e.auth, loan.getString("to_branch")); // staff of the borrowing branch only
      const note = String(body.note || "");
      let n = 0;
      for (const l of lines) {
        const qty = pos.r4(pos.num(l.qty));
        if (qty <= 0) continue;
        const it = tx.findRecordById("loan_items", l.item);
        if (it.getString("loan") !== loan.id) throw new BadRequestError("รายการไม่ตรงกับใบยืม");
        const open = lib.openQty(it);
        if (qty > open + 0.00001) throw new BadRequestError(it.getString("name") + " คืนได้ไม่เกิน " + open);
        const p = tx.findRecordById("products", it.getString("product"));
        pos.transfer(tx, p, qty, to, from, {
          doc_no: loan.getString("doc_no"), user: e.auth.id, note: "คืนของยืม" + (note ? " " + note : ""), allowNegative: cfg.allowNegative,
          outType: "loan_back_out", inType: "loan_back_in", source: "loan", ref_collection: "loans", ref_id: loan.id,
        });
        it.set("qty_returned", pos.r4(it.getFloat("qty_returned") + qty));
        tx.save(it);
        n++;
      }
      if (!n) throw new BadRequestError("ใส่จำนวนที่คืน");
      lib.refresh(tx, loan);
      result = { status: loan.getString("status"), cost_open: loan.getFloat("cost_open") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

// POST /api/pos/loans/{id}/settle  { note }   managers: close what is still out (e.g. billed between the shops)
routerAdd(
  "POST",
  "/api/pos/loans/{id}/settle",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const lib = require(`${__hooks}/lib/loans.js`);
    pos.need(e.auth, "StockLoanSettle", "ไม่มีสิทธิ์ปิดยอดใบยืม");
    const body = e.requestInfo().body || {};
    const note = String(body.note || "").trim();
    if (!note) throw new BadRequestError("ใส่หมายเหตุว่าปิดยอดอย่างไร เช่น เลขที่บิลที่ออกให้");
    let result = null;
    $app.runInTransaction((tx) => {
      const loan = tx.findRecordById("loans", e.request.pathValue("id"));
      if (loan.getString("status") !== "open") throw new BadRequestError("ใบยืมนี้ปิดแล้ว");
      for (const it of tx.findRecordsByFilter("loan_items", "loan = {:l}", "", 0, 0, { l: loan.id })) {
        const open = lib.openQty(it);
        if (open > 0) {
          it.set("qty_settled", pos.r4(it.getFloat("qty_settled") + open));
          tx.save(it);
        }
      }
      loan.set("note", (loan.getString("note") ? loan.getString("note") + "\n" : "") + "ปิดยอด: " + note + " (" + e.auth.getString("name") + ")");
      lib.refresh(tx, loan);
      result = { status: loan.getString("status") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);
