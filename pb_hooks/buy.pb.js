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
    $app.runInTransaction((tx) => {
    const pu = tx.findRecordById("purchases", e.request.pathValue("id"));
    if (pu.getString("status") !== "active") throw new BadRequestError("บิลนี้ถูกยกเลิกแล้ว");
    // Credit Use: credit notes of this supplier (kept to deduct) pay part of the bill
    const usesCol = tx.findCollectionByNameOrId("supplier_cn_uses");
    if (body.paid) {
      let used = 0;
      for (const u of Array.isArray(body.cn_uses) ? body.cn_uses : []) {
        const amt = pos.r2(pos.num(u.amount));
        if (amt <= 0) continue;
        const cn = tx.findRecordById("supplier_cns", u.cn);
        if (cn.getString("status") !== "active" || cn.getString("return_type") !== "deduct") throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " ใช้หักหนี้ไม่ได้");
        if (cn.getString("supplier") !== pu.getString("supplier")) throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " เป็นของผู้จำหน่ายอื่น");
        const left = pos.r2(cn.getFloat("total") - cn.getFloat("used_amt"));
        if (amt > left + 0.005) throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " เหลือให้หักได้ " + left + " บาท");
        cn.set("used_amt", pos.r2(cn.getFloat("used_amt") + amt));
        tx.save(cn);
        const r = new Record(usesCol);
        r.load({ cn: cn.id, purchase: pu.id, amount: amt, user: e.auth.id, void: false });
        tx.save(r);
        used += amt;
      }
      if (used > pu.getFloat("total") + 0.005) throw new BadRequestError("ยอดหักจากใบลดหนี้เกินยอดบิล");
      const d = body.date ? new Date(body.date) : new Date();
      pu.set("paid", true);
      pu.set("paid_amt", pu.getFloat("total"));
      pu.set("pay_method", ["cash", "transfer", "cheque", "card"].includes(body.method) ? body.method : "cash");
      pu.set("pay_date", (isNaN(d.getTime()) ? new Date() : d).toISOString());
      pu.set("pay_note", String(body.note || "").slice(0, 500));
    } else {
      for (const u of tx.findRecordsByFilter("supplier_cn_uses", "purchase = {:p} && void = false", "", 0, 0, { p: pu.id })) {
        const cn = tx.findRecordById("supplier_cns", u.getString("cn"));
        cn.set("used_amt", Math.max(0, pos.r2(cn.getFloat("used_amt") - u.getFloat("amount"))));
        tx.save(cn);
        u.set("void", true);
        tx.save(u);
      }
      pu.set("paid", false);
      pu.set("paid_amt", 0);
      pu.set("pay_method", "");
      pu.set("pay_date", "");
      pu.set("pay_note", "");
    }
    tx.save(pu);
    });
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
