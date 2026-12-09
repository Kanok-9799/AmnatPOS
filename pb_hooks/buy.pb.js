/// <reference path="../pb_data/types.d.ts" />
// Buy (ซื้อสินค้า) and Buy View (รายการซื้อสินค้า) actions, like SabuySoft:
// save, Edit (same doc no, Edit Count + 1), Edit Price, Delete (cancel, goods leave the stock), Pay / Cancel Pay, Approve.

routerAdd(
  "POST",
  "/api/pos/purchases",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const buy = require(`${__hooks}/lib/buy.js`);
    pos.need(e.auth, "Buy", "ไม่มีสิทธิ์บันทึกซื้อ");
    const body = e.requestInfo().body || {};
    let result = null;
    $app.runInTransaction((tx) => {
      result = buy.save(tx, e.auth, null, body, {});
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

// body like a new bill, plus price_only: true for Edit Price
routerAdd(
  "POST",
  "/api/pos/purchases/{id}/edit",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const buy = require(`${__hooks}/lib/buy.js`);
    const body = e.requestInfo().body || {};
    if (!pos.can(e.auth, "EditBuy") && !pos.can(e.auth, "EditBuyPrice")) throw new ForbiddenError("ไม่มีสิทธิ์แก้ไขบิลซื้อ");
    if (!pos.can(e.auth, "EditBuy")) body.price_only = true;
    let result = null;
    $app.runInTransaction((tx) => {
      const pu = tx.findRecordById("purchases", e.request.pathValue("id"));
      result = buy.save(tx, e.auth, pu, body, { priceOnly: !!body.price_only });
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/purchases/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const buy = require(`${__hooks}/lib/buy.js`);
    pos.need(e.auth, "CancelBuy", "ไม่มีสิทธิ์ยกเลิกบิลซื้อ");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const pu = tx.findRecordById("purchases", e.request.pathValue("id"));
      if (pu.getString("status") !== "active") throw new BadRequestError("บิลนี้ถูกยกเลิกไปแล้ว");
      buy.removeStock(tx, pu, e.auth.id, "ยกเลิกบิลซื้อ " + pu.getString("doc_no"), !!body.force);
      pu.set("status", "void");
      if (body.reason) pu.set("comment", (pu.getString("comment") ? pu.getString("comment") + " | " : "") + "ยกเลิก: " + String(body.reason).slice(0, 200));
      tx.save(pu);
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// body: { paid: true, method, date, note } or { paid: false } (Cancel Pay)
routerAdd(
  "POST",
  "/api/pos/purchases/{id}/pay",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "PayMoneyForBuy", "ไม่มีสิทธิ์จ่ายเงินค่าสินค้า (Pay Money For Buy)");
    const body = e.requestInfo().body || {};
    const pu = $app.findRecordById("purchases", e.request.pathValue("id"));
    if (pu.getString("status") !== "active") throw new BadRequestError("บิลนี้ถูกยกเลิกแล้ว");
    if (body.paid) {
      const d = body.date ? new Date(body.date) : new Date();
      pu.set("paid", true);
      pu.set("paid_amt", pu.getFloat("total"));
      pu.set("pay_method", ["cash", "transfer", "cheque", "card"].includes(body.method) ? body.method : "cash");
      pu.set("pay_date", (isNaN(d.getTime()) ? new Date() : d).toISOString());
      pu.set("pay_note", String(body.note || "").slice(0, 500));
    } else {
      pu.set("paid", false);
      pu.set("paid_amt", 0);
      pu.set("pay_method", "");
      pu.set("pay_date", "");
      pu.set("pay_note", "");
    }
    $app.save(pu);
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// Approve (✓) on and off
routerAdd(
  "POST",
  "/api/pos/purchases/{id}/approve",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth) && !pos.can(e.auth, "EditBuy")) throw new ForbiddenError("ไม่มีสิทธิ์อนุมัติบิลซื้อ");
    const pu = $app.findRecordById("purchases", e.request.pathValue("id"));
    const on = !pu.getBool("approved");
    pu.set("approved", on);
    pu.set("approved_by", on ? e.auth.getString("name") || e.auth.getString("username") : "");
    $app.save(pu);
    return e.json(200, { approved: on });
  },
  $apis.requireAuth("users")
);
