/// <reference path="../pb_data/types.d.ts" />
// Sell side like SabuySoft:
//  POST /api/pos/sales/{id}/approve                      ✔ on / off
//  POST /api/pos/sales/{id}/receive { paid, method, date, note, cn_uses: [{ cn, amount }] }   Receive (เก็บเงิน) / cancel it
//  POST /api/pos/cn-customer { replaces?, force?, customer?, customer_name?, sale?, bill_no, date, cn_type, return_type, vat_type, comment,
//                              lines: [{ product, unit, qty, price, sale_item? }] }   Credit Note Customer (ลดหนี้, รับคืน [ลูกค้า])
//  POST /api/pos/cn-customer/{id}/void      POST /api/pos/cn-customer/{id}/approve
//  POST /api/pos/billing-notes { replaces?, customer, company?, bill_no, date, comment, items: [{ kind: "sale"|"cn", id }] }   Sell Billing Note (วางบิล)
//  POST /api/pos/billing-notes/{id}/void
// Every document can be edited (saved again with replaces) or cancelled: a wrong document must always be fixable.

routerAdd(
  "POST",
  "/api/pos/sales/{id}/approve",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth) && !pos.can(e.auth, "CanApprove")) throw new ForbiddenError("ไม่มีสิทธิ์อนุมัติเอกสาร");
    const s = $app.findRecordById("sales", e.request.pathValue("id"));
    const on = !s.getBool("approved");
    s.set("approved", on);
    s.set("approved_by", on ? e.auth.getString("name") || e.auth.getString("username") : "");
    $app.save(s);
    return e.json(200, { approved: on });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/sales/{id}/receive",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const ss = require(`${__hooks}/lib/sellside.js`);
    pos.need(e.auth, "ReceiveMoneyFromSell", "ไม่มีสิทธิ์รับเงินจากรายการขาย");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const s = tx.findRecordById("sales", e.request.pathValue("id"));
      if (s.getString("status") !== "active") throw new BadRequestError("บิลนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      if (body.paid) {
        if (s.getBool("paid")) throw new BadRequestError("บิลนี้รับเงินแล้ว");
        let used = 0;
        for (const u of Array.isArray(body.cn_uses) ? body.cn_uses : []) {
          const amt = pos.r2(pos.num(u.amount));
          if (amt <= 0) continue;
          const cn = tx.findRecordById("customer_cns", u.cn);
          if (cn.getString("status") !== "active" || cn.getString("return_type") !== "deduct") throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " ใช้หักหนี้ไม่ได้");
          if (!cn.getString("customer") || cn.getString("customer") !== s.getString("customer")) throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " เป็นของลูกค้าอื่น");
          const left = pos.r2(cn.getFloat("total") - cn.getFloat("used_amt"));
          if (amt > left + 0.005) throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " เหลือให้หักได้ " + left + " บาท");
          cn.set("used_amt", pos.r2(cn.getFloat("used_amt") + amt));
          tx.save(cn);
          const r = new Record(tx.findCollectionByNameOrId("customer_cn_uses"));
          r.load({ cn: cn.id, sale: s.id, amount: amt, user: e.auth.id, void: false });
          tx.save(r);
          used += amt;
        }
        const total = s.getFloat("total");
        if (used > total + 0.005) throw new BadRequestError("ยอดหักจากใบลดหนี้เกินยอดบิล");
        const method = ["cash", "transfer", "cheque", "card"].includes(body.method) ? body.method : "cash";
        const d = body.date ? new Date(body.date) : new Date();
        s.set("paid", true);
        s.set("paid_amt", total);
        s.set("recv_method", method);
        s.set("recv_date", (isNaN(d.getTime()) ? new Date() : d).toISOString());
        s.set("recv_note", String(body.note || "").slice(0, 500));
        tx.save(s);
        if (method === "cash") ss.cashMove(tx, e.auth.id, "in", pos.r2(total - used), "รับเงินบิล " + s.getString("doc_no"), "receive");
      } else {
        if (!s.getBool("paid") || !s.getString("recv_method")) throw new BadRequestError("บิลนี้ไม่ได้รับเงินจากหน้า Receive (บิลเงินสดยกเลิกการรับเงินไม่ได้)");
        let used = 0;
        for (const u of tx.findRecordsByFilter("customer_cn_uses", "sale = {:s} && void = false", "", 0, 0, { s: s.id })) {
          const cn = tx.findRecordById("customer_cns", u.getString("cn"));
          cn.set("used_amt", Math.max(0, pos.r2(cn.getFloat("used_amt") - u.getFloat("amount"))));
          tx.save(cn);
          used += u.getFloat("amount");
          u.set("void", true);
          tx.save(u);
        }
        if (s.getString("recv_method") === "cash") ss.cashMove(tx, e.auth.id, "out", pos.r2(s.getFloat("total") - used), "ยกเลิกรับเงินบิล " + s.getString("doc_no"), "receive");
        s.set("paid", false);
        s.set("paid_amt", 0);
        s.set("recv_method", "");
        s.set("recv_date", "");
        s.set("recv_note", "");
        tx.save(s);
      }
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// ---------- Credit Note Customer ----------
routerAdd(
  "POST",
  "/api/pos/cn-customer",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    const ss = require(`${__hooks}/lib/sellside.js`);
    pos.need(e.auth, "CNCustomer", "ไม่มีสิทธิ์ลดหนี้ลูกค้า");
    const body = e.requestInfo().body || {};
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter((l) => l && l.product);
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      let old = null;
      if (body.replaces) {
        pos.need(e.auth, "EditCancelCNCustomer", "ไม่มีสิทธิ์แก้ไขใบลดหนี้ลูกค้า");
        old = tx.findRecordById("customer_cns", body.replaces);
        if (old.getString("status") !== "active") throw new BadRequestError("ใบลดหนี้นี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      }
      const sale = body.sale ? tx.findRecordById("sales", body.sale) : null;
      if (sale && sale.getString("status") !== "active") throw new BadRequestError("บิลขายนี้ถูกยกเลิกหรือแก้ไขแล้ว");
      const branch = old ? old.getString("branch") : sale ? sale.getString("branch") : pos.resolveBranch(tx, e.auth, body.branch);
      const customer = sale ? sale.getString("customer") : String(body.customer || "");
      const customerName = sale ? sale.getString("customer_name") : customer ? tx.findRecordById("customers", customer).getString("name") : String(body.customer_name || "");
      if (!customer && !customerName) throw new BadRequestError("เลือกลูกค้าก่อน");
      const vatType = sale ? sale.getString("vat_type") : ["exclude", "include", "none"].includes(body.vat_type) ? body.vat_type : "exclude";
      const rate = sale ? sale.getFloat("vat_rate") || cfg.vatRate : cfg.vatRate;
      const cnType = ["return", "discount", "other"].includes(body.cn_type) ? body.cn_type : "return";
      const returnType = ["deduct", "cash", "transfer"].includes(body.return_type) ? body.return_type : "deduct";
      if (returnType === "deduct" && !customer) throw new BadRequestError("เก็บไว้หักหนี้ได้เฉพาะลูกค้าที่มีชื่อในระบบ (เลือก Customer)");
      const when = body.date && !isNaN(new Date(body.date).getTime()) ? new Date(body.date).toISOString() : new Date().toISOString();
      const oldItems = old ? tx.findRecordsByFilter("customer_cn_items", "cn = {:id}", "line", 0, 0, { id: old.id }) : [];
      const touched = {};
      if (old) {
        sd.undoMoves(tx, "customer_cns", old.id, { back: "return_in", out: "return_out" }, e.auth.id, "แก้ไขใบลดหนี้ลูกค้า " + old.getString("doc_no")).forEach((id) => (touched[id] = 1));
        if (old.getString("return_type") === "cash") ss.cashMove(tx, e.auth.id, "in", old.getFloat("total"), "แก้ไขใบลดหนี้ " + old.getString("doc_no"), "refund");
        old.set("status", "replaced");
        tx.save(old);
      }
      const others = sale ? tx.findRecordsByFilter("customer_cns", "sale = {:s} && status = 'active'", "", 0, 0, { s: sale.id }) : [];
      const already = pos.r2(others.reduce((a, c) => a + c.getFloat("diff"), 0));
      const usedQty = {};
      for (const c of others) {
        if (c.getString("cn_type") !== "return") continue;
        for (const it of tx.findRecordsByFilter("customer_cn_items", "cn = {:c}", "", 0, 0, { c: c.id })) {
          const k = it.getString("sale_item");
          if (k) usedQty[k] = (usedQty[k] || 0) + it.getFloat("base_qty");
        }
      }
      const built = lines.map((l, i) => {
        const p = tx.findRecordById("products", l.product);
        const prev = oldItems.find((it) => it.getString("product") === p.id && it.getString("unit") === l.unit);
        let si = null;
        if (sale && l.sale_item) {
          si = tx.findRecordById("sale_items", l.sale_item);
          if (si.getString("sale") !== sale.id) throw new BadRequestError("รายการไม่ได้อยู่ในบิลขายนี้");
        }
        const factor = sd.unitFactor(tx, p, l.unit, si && si.getString("unit") === l.unit ? si.getFloat("factor") : prev ? prev.getFloat("factor") : 0);
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        const base = pos.r4(qty * factor);
        if (si && cnType === "return") {
          const can = pos.r4(si.getFloat("base_qty") - (usedQty[si.id] || 0));
          if (base > can + 0.0001) throw new BadRequestError("รับคืน " + p.getString("name") + " ได้อีกไม่เกิน " + pos.r4(can / factor) + " " + (l.unit || p.getString("unit")));
          usedQty[si.id] = (usedQty[si.id] || 0) + base;
        }
        const price = pos.num(l.price);
        return { p, si, unit: l.unit || p.getString("unit"), factor, qty, base, price, amount: pos.r2(qty * price) };
      });
      const sum = pos.r2(built.reduce((a, l) => a + l.amount, 0));
      let diff = sum, vat = 0, total = sum;
      if (vatType === "exclude") { vat = pos.r2((sum * rate) / 100); total = pos.r2(sum + vat); }
      else if (vatType === "include") { vat = pos.r2((sum * rate) / (100 + rate)); diff = pos.r2(sum - vat); }
      const orig = sale ? sale.getFloat("before_vat") : 0;
      if (sale && diff > pos.r2(orig - already) + 0.01) throw new BadRequestError("ลดหนี้ได้อีกไม่เกิน " + pos.r2(orig - already) + " บาท (บิลนี้ลดหนี้ไปแล้ว " + already + " บาท)");
      const usedAmt = old ? old.getFloat("used_amt") : 0;
      if (usedAmt > total + 0.01) throw new BadRequestError("ใบลดหนี้นี้ถูกใช้หักหนี้ไปแล้ว " + usedAmt + " บาท ยอดใหม่ต้องไม่น้อยกว่านี้");
      if (old && usedAmt > 0.005 && returnType !== "deduct") throw new BadRequestError("ใบลดหนี้นี้ถูกใช้หักหนี้แล้ว เปลี่ยนวิธีคืนเงินไม่ได้ ให้ยกเลิกการรับเงินที่บิลขายก่อน");

      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "cn_customer", branch, when);
      const cn = new Record(tx.findCollectionByNameOrId("customer_cns"));
      cn.load({
        legacy_id: old ? old.getInt("legacy_id") : 0, branch, doc_no: docNo, bill_no: String(body.bill_no || "").slice(0, 60), date: when, customer, customer_name: customerName,
        user: e.auth.id, created_by: old ? old.getString("created_by") || old.getString("user") : e.auth.id, first_at: old ? old.getString("first_at") || old.getString("created") : new Date().toISOString(),
        sale: sale ? sale.id : "", no_refer: !sale, cn_type: cnType, return_type: returnType, vat_type: vatType, vat_rate: rate,
        orig_value: orig, correct_value: sale ? pos.r2(orig - already - diff) : 0, diff, vat_amt: vat, total,
        refund_amt: returnType === "deduct" ? 0 : total, used_amt: usedAmt, approved: old ? old.getBool("approved") : false, approved_by: old ? old.getString("approved_by") : "",
        edit_count: old ? old.getInt("edit_count") + 1 : 0, status: "active", comment: String(body.comment || "").slice(0, 1000),
      });
      tx.save(cn);
      if (old) for (const u of tx.findRecordsByFilter("customer_cn_uses", "cn = {:c}", "", 0, 0, { c: old.id })) { u.set("cn", cn.id); tx.save(u); }
      const itemsCol = tx.findCollectionByNameOrId("customer_cn_items");
      built.forEach((l, i) => {
        let unitCost = 0;
        if (cnType === "return") {
          // the goods come back into stock at what they cost when sold (or the last buy price)
          unitCost = l.si && l.si.getFloat("base_qty") > 0 ? pos.r4(l.si.getFloat("cost") / l.si.getFloat("base_qty")) : l.p.getFloat("last_buy_cost") || l.p.getFloat("std_cost");
          pos.addLot(tx, l.p, l.base, unitCost, { branch, source: "return", source_id: cn.id, doc_no: docNo, date: when, moveType: "return_in", ref_collection: "customer_cns", user: e.auth.id, note: "รับคืนสินค้าจากลูกค้า" });
          touched[l.p.id] = 1;
        }
        const it = new Record(itemsCol);
        it.load({ cn: cn.id, line: i + 1, product: l.p.id, sale_item: l.si ? l.si.id : "", name: l.p.getString("name"), unit: l.unit, factor: l.factor, qty: l.qty, base_qty: l.base, price: l.price, amount: l.amount, unit_cost: unitCost });
        tx.save(it);
      });
      if (returnType === "cash") ss.cashMove(tx, e.auth.id, "out", total, "คืนเงินลดหนี้ " + docNo, "refund");
      sd.checkNegative(tx, branch, Object.keys(touched), body.force);
      result = { id: cn.id, doc_no: docNo, total, edit_count: cn.getInt("edit_count") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/cn-customer/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    const ss = require(`${__hooks}/lib/sellside.js`);
    pos.need(e.auth, "EditCancelCNCustomer", "ไม่มีสิทธิ์ยกเลิกใบลดหนี้ลูกค้า");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const cn = tx.findRecordById("customer_cns", e.request.pathValue("id"));
      if (cn.getString("status") !== "active") throw new BadRequestError("ใบลดหนี้นี้ถูกยกเลิกไปแล้ว");
      if (cn.getFloat("used_amt") > 0.005) throw new BadRequestError("ใบลดหนี้นี้ถูกใช้หักหนี้บิลขายแล้ว ให้ยกเลิกการรับเงิน (Receive) ที่บิลนั้นก่อน");
      const touched = sd.undoMoves(tx, "customer_cns", cn.id, { back: "return_in", out: "return_out" }, e.auth.id, "ยกเลิกใบลดหนี้ " + cn.getString("doc_no"));
      if (cn.getString("return_type") === "cash") ss.cashMove(tx, e.auth.id, "in", cn.getFloat("total"), "ยกเลิกใบลดหนี้ " + cn.getString("doc_no"), "refund");
      cn.set("status", "void");
      cn.set("user", e.auth.id);
      if (body.reason) cn.set("comment", (cn.getString("comment") ? cn.getString("comment") + " | " : "") + "ยกเลิก: " + String(body.reason).slice(0, 200));
      tx.save(cn);
      sd.checkNegative(tx, cn.getString("branch"), touched, body.force);
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/cn-customer/{id}/approve",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth) && !pos.can(e.auth, "CanApprove")) throw new ForbiddenError("ไม่มีสิทธิ์อนุมัติเอกสาร");
    const cn = $app.findRecordById("customer_cns", e.request.pathValue("id"));
    const on = !cn.getBool("approved");
    cn.set("approved", on);
    cn.set("approved_by", on ? e.auth.getString("name") || e.auth.getString("username") : "");
    $app.save(cn);
    return e.json(200, { approved: on });
  },
  $apis.requireAuth("users")
);

// ---------- Sell Billing Note ----------
routerAdd(
  "POST",
  "/api/pos/billing-notes",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "SellBillNote", "ไม่มีสิทธิ์วางบิล");
    const body = e.requestInfo().body || {};
    const items = (Array.isArray(body.items) ? body.items : []).filter((x) => x && x.id);
    if (!items.length) throw new BadRequestError("ยังไม่มีรายการบิลที่จะวาง");
    if (!body.customer) throw new BadRequestError("เลือกลูกค้า (ลูกหนี้) ก่อน");
    let result = null;
    $app.runInTransaction((tx) => {
      let old = null;
      if (body.replaces) {
        pos.need(e.auth, "EditSellBillNote", "ไม่มีสิทธิ์แก้ไขใบวางบิล");
        old = tx.findRecordById("billing_notes", body.replaces);
        if (old.getString("status") !== "active") throw new BadRequestError("ใบวางบิลนี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
        old.set("status", "replaced");
        tx.save(old);
      }
      const cust = tx.findRecordById("customers", body.customer);
      const branch = old ? old.getString("branch") : pos.resolveBranch(tx, e.auth, body.branch);
      const company = body.company ? tx.findRecordById("branches", body.company).id : "";
      const when = body.date && !isNaN(new Date(body.date).getTime()) ? new Date(body.date).toISOString() : new Date().toISOString();
      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "billing_note", branch, when);
      const note = new Record(tx.findCollectionByNameOrId("billing_notes"));
      note.load({
        legacy_id: old ? old.getInt("legacy_id") : 0, branch, company, doc_no: docNo, bill_no: String(body.bill_no || "").slice(0, 60), date: when, customer: cust.id, customer_name: cust.getString("name"),
        user: e.auth.id, created_by: old ? old.getString("created_by") || old.getString("user") : e.auth.id, first_at: old ? old.getString("first_at") || old.getString("created") : new Date().toISOString(),
        edit_count: old ? old.getInt("edit_count") + 1 : 0, status: "active", comment: String(body.comment || "").slice(0, 1000),
      });
      tx.save(note);
      const col = tx.findCollectionByNameOrId("billing_note_items");
      let totalAmt = 0, totalLeft = 0;
      const seen = {};
      items.forEach((x, i) => {
        if (seen[x.id]) return;
        seen[x.id] = 1;
        const it = new Record(col);
        if (x.kind === "cn") {
          const cn = tx.findRecordById("customer_cns", x.id);
          if (cn.getString("status") !== "active" || cn.getString("customer") !== cust.id) throw new BadRequestError("ใบลดหนี้ " + cn.getString("doc_no") + " ใช้ในใบวางบิลนี้ไม่ได้");
          const amount = -cn.getFloat("total"), paid = -cn.getFloat("used_amt");
          it.load({ note: note.id, line: i + 1, kind: "cn", cn: cn.id, company: cn.getString("branch"), doc_no: cn.getString("doc_no"), inv_no: cn.getString("bill_no"), date: cn.getString("date"), amount, paid, left: pos.r2(amount - paid) });
          totalAmt += amount; totalLeft += amount - paid;
        } else {
          const s = tx.findRecordById("sales", x.id);
          if (s.getString("status") !== "active" || s.getString("customer") !== cust.id) throw new BadRequestError("บิล " + s.getString("doc_no") + " ใช้ในใบวางบิลนี้ไม่ได้");
          const amount = s.getFloat("total"), paid = s.getFloat("paid_amt");
          it.load({ note: note.id, line: i + 1, kind: "sale", sale: s.id, company: s.getString("branch"), doc_no: s.getString("doc_no"), inv_no: s.getString("doc_type") === "sale_iv" ? s.getString("doc_no") : "", po_no: s.getString("po_no"),
            date: s.getString("date"), credit_days: s.getInt("credit_days"), due_date: s.getString("due_date"), amount, paid, left: pos.r2(amount - paid) });
          totalAmt += amount; totalLeft += amount - paid;
        }
        tx.save(it);
      });
      note.set("total_amt", pos.r2(totalAmt));
      note.set("total_left", pos.r2(totalLeft));
      tx.save(note);
      result = { id: note.id, doc_no: docNo, total_left: pos.r2(totalLeft), edit_count: note.getInt("edit_count") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/billing-notes/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "CancelSellBillNote", "ไม่มีสิทธิ์ยกเลิกใบวางบิล");
    const n = $app.findRecordById("billing_notes", e.request.pathValue("id"));
    if (n.getString("status") !== "active") throw new BadRequestError("ใบวางบิลนี้ถูกยกเลิกไปแล้ว");
    n.set("status", "void");
    n.set("user", e.auth.id);
    $app.save(n);
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);
