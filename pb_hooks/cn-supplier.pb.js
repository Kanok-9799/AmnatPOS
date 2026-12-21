/// <reference path="../pb_data/types.d.ts" />
// Credit Note Supplier (ลดหนี้, คืนสินค้า [ผู้จำหน่าย]) like SabuySoft, with or without a buy bill to refer to.
// cn_type return: the goods leave the stock (from that buy bill's lot first); discount / other: money only.
// return_type deduct: kept to deduct from unpaid buy bills (Credit Use, from Buy View > Pay); cash / transfer: money received back.
// POST /api/pos/cn-supplier  { replaces?, force?, supplier, purchase?, supplier_doc_no, date, cn_type, return_type, vat_type, comment,
//                              lines: [{ product, unit, qty, price, purchase_item? }] }
// POST /api/pos/cn-supplier/{id}/void { force? }      POST /api/pos/cn-supplier/{id}/approve

routerAdd(
  "POST",
  "/api/pos/cn-supplier",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    const body = e.requestInfo().body || {};
    const refer = !!body.purchase;
    pos.need(e.auth, refer ? "CNSupplier" : "CNSupplierNoRefer", refer ? "ไม่มีสิทธิ์ลดหนี้ผู้จำหน่าย" : "ไม่มีสิทธิ์ลดหนี้ผู้จำหน่าย แบบไม่อ้างอิงใบซื้อ");
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter((l) => l && l.product);
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      let old = null;
      if (body.replaces) {
        pos.need(e.auth, "EditCancelCNSupplier", "ไม่มีสิทธิ์แก้ไขใบลดหนี้ผู้จำหน่าย");
        old = tx.findRecordById("supplier_cns", body.replaces);
        if (old.getString("status") !== "active") throw new BadRequestError("ใบลดหนี้นี้ถูกยกเลิกหรือแก้ไขไปแล้ว");
      }
      const pu = refer ? tx.findRecordById("purchases", body.purchase) : null;
      if (pu && pu.getString("status") !== "active") throw new BadRequestError("ใบซื้อนี้ถูกยกเลิกแล้ว");
      const branch = old ? old.getString("branch") : pu ? pu.getString("branch") : pos.resolveBranch(tx, e.auth, body.branch);
      const supplierId = pu ? pu.getString("supplier") : String(body.supplier || "");
      if (!supplierId) throw new BadRequestError("เลือกผู้จำหน่ายก่อน");
      const vatType = pu ? pu.getString("vat_type") : ["exclude", "include", "none"].includes(body.vat_type) ? body.vat_type : "exclude";
      const rate = pu ? pu.getFloat("vat_rate") || cfg.vatRate : cfg.vatRate;
      const cnType = ["return", "discount", "other"].includes(body.cn_type) ? body.cn_type : "return";
      const returnType = ["deduct", "cash", "transfer"].includes(body.return_type) ? body.return_type : "deduct";
      const when = body.date && !isNaN(new Date(body.date).getTime()) ? new Date(body.date).toISOString() : new Date().toISOString();
      const touched = {};
      const oldItems = old ? tx.findRecordsByFilter("supplier_cn_items", "cn = {:id}", "line", 0, 0, { id: old.id }) : [];
      if (old) {
        sd.undoMoves(tx, "supplier_cns", old.id, { back: "return_in", out: "return_out" }, e.auth.id, "แก้ไขใบลดหนี้ " + old.getString("doc_no")).forEach((id) => (touched[id] = 1));
        old.set("status", "replaced");
        tx.save(old);
      }
      // what other credit notes already took from this buy bill
      const others = pu ? tx.findRecordsByFilter("supplier_cns", "purchase = {:p} && status = 'active'", "", 0, 0, { p: pu.id }) : [];
      const already = pos.r2(others.reduce((a, c) => a + c.getFloat("diff"), 0));
      const usedQty = {};
      if (pu) {
        for (const c of others) for (const it of tx.findRecordsByFilter("supplier_cn_items", "cn = {:c}", "", 0, 0, { c: c.id })) {
          const k = it.getString("purchase_item");
          if (k && c.getString("cn_type") === "return") usedQty[k] = (usedQty[k] || 0) + it.getFloat("base_qty");
        }
      }
      const built = lines.map((l, i) => {
        const p = tx.findRecordById("products", l.product);
        const prev = oldItems.find((it) => it.getString("product") === p.id && it.getString("unit") === l.unit);
        let pi = null;
        if (pu && l.purchase_item) {
          pi = tx.findRecordById("purchase_items", l.purchase_item);
          if (pi.getString("purchase") !== pu.id) throw new BadRequestError("รายการไม่ได้อยู่ในใบซื้อนี้");
        }
        const factor = sd.unitFactor(tx, p, l.unit, pi && pi.getString("unit") === l.unit ? pi.getFloat("factor") : prev ? prev.getFloat("factor") : 0);
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        const base = pos.r4(qty * factor);
        if (pi && cnType === "return") {
          const can = pos.r4(pi.getFloat("base_qty") - (usedQty[pi.id] || 0));
          if (base > can + 0.0001) throw new BadRequestError("คืน " + p.getString("name") + " ได้อีกไม่เกิน " + pos.r4(can / factor) + " " + (l.unit || p.getString("unit")));
          usedQty[pi.id] = (usedQty[pi.id] || 0) + base;
        }
        const price = pos.num(l.price);
        return { p, pi, unit: l.unit || p.getString("unit"), factor, qty, base, price, amount: pos.r2(qty * price) };
      });
      const sum = pos.r2(built.reduce((a, l) => a + l.amount, 0));
      let diff = sum, vat = 0, total = sum;
      if (vatType === "exclude") { vat = pos.r2((sum * rate) / 100); total = pos.r2(sum + vat); }
      else if (vatType === "include") { vat = pos.r2((sum * rate) / (100 + rate)); diff = pos.r2(sum - vat); }
      const orig = pu ? pu.getFloat("before_vat") : 0;
      if (pu && diff > pos.r2(orig - already) + 0.01) throw new BadRequestError("ลดหนี้ได้อีกไม่เกิน " + pos.r2(orig - already) + " บาท (ใบซื้อนี้ลดหนี้ไปแล้ว " + already + " บาท)");
      const usedAmt = old ? old.getFloat("used_amt") : 0;
      if (usedAmt > total + 0.01) throw new BadRequestError("ใบลดหนี้นี้ถูกใช้หักหนี้ไปแล้ว " + usedAmt + " บาท ยอดใหม่ต้องไม่น้อยกว่านี้");

      const docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, "cn_supplier", branch, when);
      const cn = new Record(tx.findCollectionByNameOrId("supplier_cns"));
      cn.load({
        legacy_id: old ? old.getInt("legacy_id") : 0, branch, doc_no: docNo, supplier_doc_no: String(body.supplier_doc_no || ""), date: when, supplier: supplierId, user: e.auth.id,
        purchase: pu ? pu.id : "", no_refer: !pu, cn_type: cnType, return_type: returnType, vat_type: vatType, vat_rate: rate,
        orig_value: orig, correct_value: pu ? pos.r2(orig - already - diff) : 0, diff, vat_amt: vat, total,
        received_amt: returnType === "deduct" ? 0 : total, used_amt: usedAmt, approved: old ? old.getBool("approved") : false, approved_by: old ? old.getString("approved_by") : "",
        edit_count: old ? old.getInt("edit_count") + 1 : 0, status: "active", comment: String(body.comment || ""),
      });
      tx.save(cn);
      if (old) {
        for (const u of tx.findRecordsByFilter("supplier_cn_uses", "cn = {:c}", "", 0, 0, { c: old.id })) { u.set("cn", cn.id); tx.save(u); }
      }
      const itemsCol = tx.findCollectionByNameOrId("supplier_cn_items");
      built.forEach((l, i) => {
        let unitCost = 0;
        if (cnType === "return") {
          // the goods go back to the supplier: from this buy bill's lot first, then the oldest lots
          let left = l.base, cost = 0;
          if (pu) {
            for (const lot of tx.findRecordsByFilter("stock_lots", "source = 'purchase' && source_id = {:s} && product = {:p} && qty_left > 0", "created", 0, 0, { s: pu.id, p: l.p.id })) {
              if (left <= 0) break;
              const take = Math.min(left, lot.getFloat("qty_left"));
              lot.set("qty_left", pos.r4(lot.getFloat("qty_left") - take));
              tx.save(lot);
              const bal = pos.setStockQty(tx, l.p, -take, branch);
              pos.addMove(tx, { product: l.p.id, branch, lot: lot.id, type: "return_out", qty: -take, unit_cost: lot.getFloat("unit_cost"), balance_after: bal, ref_collection: "supplier_cns", ref_id: cn.id, doc_no: docNo, user: e.auth.id, note: "คืนสินค้าผู้จำหน่าย" });
              cost += take * lot.getFloat("unit_cost");
              left = pos.r4(left - take);
            }
          }
          if (left > 0) cost += pos.consume(tx, l.p, left, { branch, type: "return_out", ref_collection: "supplier_cns", ref_id: cn.id, doc_no: docNo, user: e.auth.id, note: "คืนสินค้าผู้จำหน่าย" }, true);
          unitCost = l.base ? pos.r4(cost / l.base) : 0;
          touched[l.p.id] = 1;
        }
        const it = new Record(itemsCol);
        it.load({ cn: cn.id, line: i + 1, product: l.p.id, purchase_item: l.pi ? l.pi.id : "", name: l.p.getString("name"), unit: l.unit, factor: l.factor, qty: l.qty, base_qty: l.base, price: l.price, amount: l.amount, unit_cost: unitCost });
        tx.save(it);
      });
      sd.checkNegative(tx, branch, Object.keys(touched), body.force);
      result = { id: cn.id, doc_no: docNo, total, edit_count: cn.getInt("edit_count") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/cn-supplier/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const sd = require(`${__hooks}/lib/stockdoc.js`);
    pos.need(e.auth, "EditCancelCNSupplier", "ไม่มีสิทธิ์ยกเลิกใบลดหนี้ผู้จำหน่าย");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const cn = tx.findRecordById("supplier_cns", e.request.pathValue("id"));
      if (cn.getString("status") !== "active") throw new BadRequestError("ใบลดหนี้นี้ถูกยกเลิกไปแล้ว");
      if (cn.getFloat("used_amt") > 0.005) throw new BadRequestError("ใบลดหนี้นี้ถูกใช้หักหนี้ใบซื้อแล้ว ให้ Cancel Pay ที่ใบซื้อนั้นก่อน");
      const touched = sd.undoMoves(tx, "supplier_cns", cn.id, { back: "return_in", out: "return_out" }, e.auth.id, "ยกเลิกใบลดหนี้ " + cn.getString("doc_no"));
      cn.set("status", "void");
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
  "/api/pos/cn-supplier/{id}/approve",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "EditCancelCNSupplier", "ไม่มีสิทธิ์อนุมัติใบลดหนี้ผู้จำหน่าย");
    const cn = $app.findRecordById("supplier_cns", e.request.pathValue("id"));
    const on = !cn.getBool("approved");
    cn.set("approved", on);
    cn.set("approved_by", on ? e.auth.getString("name") || e.auth.getString("username") : "");
    $app.save(cn);
    return e.json(200, { approved: on });
  },
  $apis.requireAuth("users")
);
