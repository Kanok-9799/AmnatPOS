/// <reference path="../pb_data/types.d.ts" />
// AmnatPOS server routes. All stock changes go through here inside one transaction.

// ---------- first run: create shop, branch and first admin ----------
routerAdd("GET", "/api/pos/setup", (e) => {
  return e.json(200, { needed: $app.countRecords("users") === 0 });
});

routerAdd("POST", "/api/pos/setup", (e) => {
  if ($app.countRecords("users") > 0) throw new ForbiddenError("ตั้งค่าเริ่มต้นไปแล้ว");
  const body = e.requestInfo().body || {};
  if (!body.email || !body.password || String(body.password).length < 8) {
    throw new BadRequestError("กรอกอีเมลและรหัสผ่านอย่างน้อย 8 ตัว");
  }
  $app.runInTransaction((tx) => {
    const branch = new Record(tx.findCollectionByNameOrId("branches"));
    branch.set("code", "01");
    branch.set("name", body.branch_name || "สำนักงานใหญ่");
    branch.set("active", true);
    branch.set("vat_registered", body.vat_registered !== false);
    tx.save(branch);

    const s = new Record(tx.findCollectionByNameOrId("settings"));
    s.set("company_name", body.company_name || "ชื่อร้าน");
    s.set("vat_rate", 7);
    s.set("default_vat_type", "include");
    s.set("allow_negative_stock", true);
    tx.save(s);

    const u = new Record(tx.findCollectionByNameOrId("users"));
    u.set("email", body.email);
    u.setPassword(body.password);
    u.set("name", body.name || "ผู้ดูแล");
    u.set("role", "admin");
    u.set("branch", branch.id);
    u.set("active", true);
    u.setVerified(true);
    tx.save(u);
  });
  return e.json(200, { ok: true });
});

// ---------- new staff register themselves; an admin approves them (Data > Officer) ----------
routerAdd("POST", "/api/pos/register", (e) => {
  const body = e.requestInfo().body || {};
  const name = String(body.name || "").trim();
  const username = String(body.username || "").trim();
  const email = String(body.email || "").trim();
  const password = String(body.password || "");
  if (!name) throw new BadRequestError("กรอกชื่อ-นามสกุล");
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) throw new BadRequestError("ชื่อผู้ใช้ใช้ตัวอังกฤษ ตัวเลข . _ - ได้ 3-40 ตัว");
  if (password.length < 8) throw new BadRequestError("รหัสผ่านอย่างน้อย 8 ตัว");
  // a public form: cap how many requests can wait, so it cannot be flooded
  if ($app.countRecords("users", $dbx.hashExp({ pending: true })) >= 20) throw new BadRequestError("มีผู้รออนุมัติมากเกินไป ติดต่อผู้ดูแล");
  if ($app.countRecords("users", $dbx.exp("lower(username) = lower({:u})", { u: username })) > 0) throw new BadRequestError("ชื่อผู้ใช้นี้มีคนใช้แล้ว");
  if (email && $app.countRecords("users", $dbx.exp("lower(email) = lower({:m})", { m: email })) > 0) throw new BadRequestError("อีเมลนี้มีในระบบแล้ว");
  const u = new Record($app.findCollectionByNameOrId("users"));
  u.set("name", name.slice(0, 100));
  u.set("username", username);
  if (email) u.set("email", email);
  u.setPassword(password);
  u.set("role", "cashier");
  u.set("active", false);
  u.set("pending", true);
  $app.save(u);
  return e.json(200, { ok: true });
});

// First password in the new system: staff imported from SabuySoft (random password) or signed in with Google
// don't know an old password, so while must_change_pw is set they set a new one without it.
routerAdd(
  "POST",
  "/api/pos/first-password",
  (e) => {
    const body = e.requestInfo().body || {};
    const password = String(body.password || "");
    if (password.length < 8) throw new BadRequestError("รหัสผ่านอย่างน้อย 8 ตัว");
    if (password !== String(body.passwordConfirm || "")) throw new BadRequestError("รหัสผ่านใหม่ไม่ตรงกัน");
    const u = $app.findRecordById("users", e.auth.id);
    if (!u.getBool("must_change_pw")) throw new ForbiddenError("ใช้ได้เฉพาะการตั้งรหัสผ่านครั้งแรก ให้เปลี่ยนรหัสผ่านโดยกรอกรหัสผ่านเดิม");
    u.setPassword(password);
    u.set("must_change_pw", false);
    $app.save(u);
    return e.json(200, { ok: true, username: u.getString("username"), email: u.getString("email") });
  },
  $apis.requireAuth("users")
);

// Data > Officer > Set User Name Password: an admin (or ManageUserNamePassword) sets another person's
// password. PocketBase's record update asks for oldPassword unless the manage rule matches, so it goes here.
routerAdd(
  "POST",
  "/api/pos/officers/{id}/password",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const password = String(body.password || "");
    const u = $app.findRecordById("users", e.request.pathValue("id"));
    const isAdmin = e.auth.getString("role") === "admin";
    if (u.id === e.auth.id) throw new BadRequestError("เปลี่ยนรหัสผ่านของตัวเองที่เมนู File > เปลี่ยนรหัสผ่าน");
    if (!isAdmin) {
      pos.need(e.auth, "ManageUserNamePassword", "ไม่มีสิทธิ์ตั้งรหัสผ่านพนักงาน");
      if (u.getString("role") === "admin") throw new ForbiddenError("ตั้งรหัสผ่านผู้ดูแลระบบได้เฉพาะผู้ดูแลระบบ");
    }
    if (password.length < 4) throw new BadRequestError("รหัสผ่านอย่างน้อย 4 ตัว");
    if (password !== String(body.passwordConfirm || "")) throw new BadRequestError("รหัสผ่านใหม่ไม่ตรงกัน");
    u.setPassword(password);
    u.set("must_change_pw", !!body.must_change_pw);
    $app.save(u);
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// One-time, run by an admin from Data > Officer (owner's choice): staff imported from SabuySoft who still
// have the random password (must_change_pw on, never set their own) get password = user name, as in the
// old program. Admin accounts and anyone who already set a password are left alone.
routerAdd(
  "POST",
  "/api/pos/officers/username-passwords",
  (e) => {
    if (e.auth.getString("role") !== "admin") throw new ForbiddenError("ใช้ได้เฉพาะผู้ดูแลระบบ (admin)");
    const body = e.requestInfo().body || {};
    const list = $app.findRecordsByFilter("users", "must_change_pw = true && role != 'admin' && username != ''", "username", 0, 0).filter((u) => u.getString("username").length >= 4);
    const names = list.map((u) => u.getString("username"));
    if (body.apply) {
      $app.runInTransaction((tx) => {
        for (const u0 of list) {
          const u = tx.findRecordById("users", u0.id);
          u.setPassword(u.getString("username"));
          u.set("must_change_pw", false);
          tx.save(u);
        }
      });
    }
    return e.json(200, { count: names.length, names });
  },
  $apis.requireAuth("users")
);

// ---------- sell ----------
routerAdd(
  "POST",
  "/api/pos/sales",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const auth = e.auth;
    if (!auth.getBool("active")) throw new ForbiddenError("ผู้ใช้นี้ถูกปิดการใช้งาน");
    pos.need(auth, body.mode === "quote" ? "Quotation" : "Sell");
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    // what the sell screen makes: a sale bill, a delivery note (both cut stock) or a quotation (no stock)
    const mode = ["sale", "delivery", "quote"].includes(body.mode) ? body.mode : "sale";
    const isQuote = mode === "quote";
    // Access Level: edit a bill (EditSell / EditQuotation), set the bill's date/time (ChangeSellDate / ChangeQuotationDate)
    if (body.replaces) pos.need(auth, isQuote ? "EditQuotation" : "EditSell", isQuote ? "ไม่มีสิทธิ์แก้ไขใบเสนอราคา" : "ไม่มีสิทธิ์แก้ไขบิล");
    if (body.date) pos.need(auth, isQuote ? "ChangeQuotationDate" : "ChangeSellDate", "ไม่มีสิทธิ์ลงวันที่บิล");
    if (mode === "delivery") pos.need(auth, "DeliveryNote");

    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      let vatType = ["exclude", "include", "none"].includes(body.vat_type) ? body.vat_type : cfg.defaultVatType;
      let customer = null;
      if (body.customer) customer = tx.findRecordById("customers", body.customer);
      const level = Math.min(5, Math.max(1, parseInt(body.price_level || (customer && customer.getInt("price_level")) || 1)));
      let branch = "";
      if (body.date && isNaN(new Date(body.date).getTime())) throw new BadRequestError("วันที่บิลไม่ถูกต้อง");
      const when = body.date ? new Date(body.date).toISOString() : new Date().toISOString();

      // replaced bill keeps its number, edit_count + 1 (like the old program)
      let old = null;
      if (body.replaces) {
        old = tx.findRecordById("sales", body.replaces);
        if (old.getString("status") !== (isQuote ? "quote" : "active")) throw new BadRequestError("เอกสารนี้ถูกยกเลิก แก้ไข หรือใช้ไปแล้ว");
        if (!isQuote && !pos.isTodayTH(old.getString("date"))) pos.need(auth, "EditCancelSellWhenNotCurrentDay", "ไม่มีสิทธิ์แก้ไขบิลขายย้อนหลัง (ไม่ใช่บิลของวันนี้)");
      {
        const cnRef = tx.findRecordsByFilter("customer_cns", "sale = {:s} && status = 'active'", "", 1, 0, { s: old.id });
        if (cnRef.length) throw new BadRequestError("บิลนี้มีใบลดหนี้ " + cnRef[0].getString("doc_no") + " อ้างอยู่ ให้ยกเลิกใบลดหนี้ก่อน แล้วค่อยแก้บิล");
        if (old.getString("recv_method")) throw new BadRequestError("บิลนี้เก็บเงินแล้ว (Receive) ให้กด Cancel Receive ที่หน้ารายการขายก่อน แล้วค่อยแก้บิล");
      }
        pos.reverseMoves(tx, "sales", old.id, "sale_void", auth.id);
        old.set("status", "replaced");
        tx.save(old);
      }
      // an edited bill stays in its own branch
      branch = old && old.getString("branch") ? old.getString("branch") : pos.resolveSaleBranch(tx, auth, body.branch);
      const shop = tx.findRecordById("branches", branch);
      const vatShop = shop.getBool("vat_registered");
      if (!vatShop) vatType = "none"; // a shop without VAT registration cannot charge VAT
      const ownBranch = pos.resolveBranch(tx, auth, "");
      const orderedFrom = old ? old.getString("ordered_from") : ownBranch !== branch ? ownBranch : "";

      // build lines
      const built = [];
      lines.forEach((l, i) => {
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        if (l.kind === "text") {
          const price = pos.num(l.price);
          built.push({ kind: "text", name: String(l.name || "").slice(0, 300), unit: String(l.unit || ""), factor: 1, qty, base_qty: 0, price_before_disc: price, disc_pct: 0, price, amount: pos.r2(qty * price), vat: l.vat !== false, note: l.note || "" });
          return;
        }
        const p = tx.findRecordById("products", l.product);
        let factor = 1;
        let unitName = p.getString("unit");
        let priceSrc = p;
        if (l.unit && l.unit !== unitName) {
          const u = tx.findFirstRecordByFilter("product_units", "product = {:p} && name = {:n}", { p: p.id, n: l.unit });
          factor = u.getFloat("factor");
          unitName = u.getString("name");
          priceSrc = u;
        }
        if (!p.getBool("allow_decimal") && Math.abs(qty * factor - Math.round(qty * factor)) > 1e-9) {
          throw new BadRequestError(p.getString("name") + " ขายเป็นทศนิยมไม่ได้");
        }
        const listPrice = priceSrc.getFloat("price" + level) || priceSrc.getFloat("price1");
        const pbd = l.price === undefined || l.price === null || l.price === "" ? listPrice : pos.num(l.price);
        const discPct = Math.min(100, Math.max(0, pos.num(l.disc_pct)));
        const price = pos.r4(pbd * (1 - discPct / 100));
        const minPrice = priceSrc.getFloat("min_price");
        if (minPrice > 0 && price < minPrice && !pos.can(auth, "SellLowerThanMinPrice")) {
          throw new BadRequestError(p.getString("name") + " ราคาต่ำกว่าราคาขั้นต่ำ " + minPrice);
        }
        built.push({ kind: "product", product: p, name: p.getString("name"), unit: unitName, factor, qty, base_qty: pos.r4(qty * factor), price_before_disc: pbd, disc_pct: discPct, price, amount: pos.r2(qty * price), vat: p.getBool("vat"), note: l.note || "" });
      });

      const totals = pos.billTotals(built, { discount_pct: body.discount_pct, discount_cash: body.discount_cash, charge_pct: body.charge_pct, vat_type: vatType, vat_rate: cfg.vatRate });

      const docType = isQuote ? "quote" : mode === "delivery" ? "sale_do" : !vatShop ? "sale_cash" : body.doc_type === "iv" ? "sale_iv" : "sale_abb";
      if (mode === "delivery" && !customer && !String(body.customer_name || "").trim()) throw new BadRequestError("ใบส่งของต้องมีชื่อลูกค้า");
      // a quotation turned into a bill
      let quote = null;
      if (body.from_quote && !isQuote) {
        quote = tx.findRecordById("sales", body.from_quote);
        if (quote.getString("status") !== "quote") throw new BadRequestError("ใบเสนอราคานี้ถูกใช้หรือยกเลิกไปแล้ว");
      }
      // bill number: automatic, or typed by the user (like the "Auto" box in SabuySoft)
      const manualNo = String(body.doc_no || "").trim().slice(0, 40);
      let docNo;
      if (manualNo && (!old || manualNo !== old.getString("doc_no"))) {
        const dup = tx.findRecordsByFilter("sales", "doc_no = {:n} && (status = 'active' || status = 'quote')", "", 1, 0, { n: manualNo });
        if (dup.length) throw new BadRequestError("เลขที่บิล " + manualNo + " มีอยู่แล้ว");
        docNo = manualNo;
      } else {
        docNo = old ? old.getString("doc_no") : pos.nextDocNo(tx, docType, branch, when);
      }

      // open shift of this cashier, if any
      const shifts = isQuote ? [] : tx.findRecordsByFilter("shifts", "user = {:u} && status = 'open'", "-opened_at", 1, 0, { u: auth.id });

      const sale = new Record(tx.findCollectionByNameOrId("sales"));
      const payMethod = ["cash", "transfer", "credit", "cheque", "card"].includes(body.pay_method) ? body.pay_method : "cash";
      const creditDays = parseInt(body.credit_days || (customer && customer.getInt("credit_days")) || 0);
      const cashReceived = pos.num(body.cash_received, totals.total);
      if (!isQuote && payMethod === "cash" && cashReceived < totals.total) throw new BadRequestError("รับเงินน้อยกว่ายอดรวม");
      // Limit Credit Money (จำกัดวงเงินเครดิต) of Data > Customer: past the limit the customer pays cash (SabuySoft)
      if (!isQuote && payMethod === "credit" && customer && customer.getBool("limit_credit") && customer.getFloat("credit_limit") > 0) {
        const lim = customer.getFloat("credit_limit");
        const owe = new DynamicModel({ v: 0 });
        tx.db().newQuery("SELECT COALESCE(SUM(total - paid_amt), 0) AS v FROM sales WHERE customer = {:c} AND status = 'active' AND paid = 0 AND id != {:o}")
          .bind({ c: customer.id, o: old ? old.id : "" }).one(owe);
        const after = pos.r2(owe.v + totals.total);
        if (after > lim + 0.005) throw new BadRequestError("เกินวงเงินเครดิตของลูกค้า: วงเงิน " + lim.toFixed(2) + " ค้างชำระอยู่ " + pos.r2(owe.v).toFixed(2) + " บิลนี้ " + totals.total.toFixed(2) + " บาท ต้องชำระเป็นเงินสด (หรือแก้วงเงินที่ Data > Customer)");
      }
      sale.load({
        branch,
        ordered_from: orderedFrom,
        doc_no: docNo,
        doc_type: docType,
        date: old && !body.date ? old.getString("date") : when,
        customer: customer ? customer.id : "",
        customer_name: customer ? customer.getString("name") : String(body.customer_name || "เงินสด"),
        user: auth.id,
        shift: shifts.length ? shifts[0].id : "",
        vat_type: vatType,
        vat_rate: cfg.vatRate,
        price_level: level,
        credit_days: creditDays,
        // a quotation's due_date is the date it is valid until
        due_date: isQuote
          ? new Date(new Date(when).getTime() + (parseInt(body.valid_days) || 30) * 86400000).toISOString()
          : creditDays ? new Date(new Date(when).getTime() + creditDays * 86400000).toISOString() : "",
        from_quote: quote ? quote.id : old ? old.getString("from_quote") : "",
        po_no: String(body.po_no || ""),
        contact_name: String(body.contact_name || "").slice(0, 200),
        quote_days: isQuote ? parseInt(body.valid_days) || 30 : old ? old.getInt("quote_days") : quote ? quote.getInt("quote_days") : 0,
        comment: String(body.comment || ""),
        bill_tax_id: String(body.bill_tax_id || "").slice(0, 20),
        bill_rd_branch: String(body.bill_rd_branch || "").slice(0, 100),
        bill_address: String(body.bill_address || "").slice(0, 1000),
        bill_tel: String(body.bill_tel || "").slice(0, 100),
        ship_address: String(body.ship_address || "").slice(0, 1000),
        ship_contact: String(body.ship_contact || "").slice(0, 200),
        ship_tel: String(body.ship_tel || "").slice(0, 100),
        ship_note: String(body.ship_note || "").slice(0, 1000),
        ship_date: body.ship_date ? String(body.ship_date) : "",
        delivery: String(body.delivery || "").slice(0, 200),
        salesperson: String(body.salesperson || auth.id),
        term_payment: String(body.term_payment || "").slice(0, 300),
        incoterms: String(body.incoterms || "").slice(0, 300),
        ship_mode: String(body.ship_mode || "").slice(0, 300),
        port_loading: String(body.port_loading || "").slice(0, 300),
        port_discharge: String(body.port_discharge || "").slice(0, 300),
        origin_country: String(body.origin_country || "").slice(0, 300),
        subtotal: totals.subtotal,
        discount_pct: pos.num(body.discount_pct),
        discount_amt: totals.discount_amt,
        charge_pct: pos.num(body.charge_pct),
        charge_amt: totals.charge_amt,
        before_vat: totals.before_vat,
        vat_amt: totals.vat_amt,
        total: totals.total,
        pay_method: payMethod,
        cash_received: !isQuote && payMethod === "cash" ? cashReceived : 0,
        change: !isQuote && payMethod === "cash" ? pos.r2(cashReceived - totals.total) : 0,
        paid: !isQuote && payMethod !== "credit",
        paid_amt: !isQuote && payMethod !== "credit" ? totals.total : 0,
        status: isQuote ? "quote" : "active",
        edit_count: old ? old.getInt("edit_count") + 1 : 0,
      });
      tx.save(sale);

      let costTotal = 0;
      const itemsCol = tx.findCollectionByNameOrId("sale_items");
      built.forEach((l, i) => {
        let cost = 0;
        if (l.kind === "product" && isQuote) {
          cost = pos.r2(l.base_qty * (l.product.getFloat("last_buy_cost") || l.product.getFloat("std_cost"))); // estimate only
        } else if (l.kind === "product") {
          cost = pos.consume(tx, l.product, l.base_qty, { branch, type: "sale", ref_collection: "sales", ref_id: sale.id, doc_no: docNo, user: auth.id }, cfg.allowNegative);
        }
        costTotal += cost;
        const it = new Record(itemsCol);
        it.load({
          sale: sale.id, line: i + 1, kind: l.kind, product: l.kind === "product" ? l.product.id : "", name: l.name, unit: l.unit, factor: l.factor,
          qty: l.qty, base_qty: l.base_qty, price_before_disc: l.price_before_disc, disc_pct: l.disc_pct, disc_amt: pos.r2((l.price_before_disc - l.price) * l.qty),
          price: l.price, amount: l.amount, vat: l.vat, cost, note: l.note,
        });
        tx.save(it);
      });
      sale.set("cost_total", pos.r2(costTotal));
      sale.set("profit", pos.r2(totals.before_vat - costTotal));
      tx.save(sale);
      if (quote) {
        quote.set("status", "quote_used");
        quote.set("comment", (quote.getString("comment") ? quote.getString("comment") + " · " : "") + "เปิดบิล " + docNo);
        tx.save(quote);
      }
      result = { id: sale.id, doc_no: docNo, total: totals.total, change: sale.getFloat("change") };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/sales/{id}/void",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const id = e.request.pathValue("id");
    const body = e.requestInfo().body || {};
    $app.runInTransaction((tx) => {
      const sale = tx.findRecordById("sales", id);
      if (!["active", "quote"].includes(sale.getString("status"))) throw new BadRequestError("บิลนี้ถูกยกเลิกไปแล้ว");
      if (sale.getString("status") === "quote") pos.need(e.auth, "CancelQuotation", "ไม่มีสิทธิ์ยกเลิกใบเสนอราคา");
      else {
        pos.need(e.auth, "CancelSell", "ไม่มีสิทธิ์ยกเลิกบิลขาย");
        if (!pos.isTodayTH(sale.getString("date"))) pos.need(e.auth, "EditCancelSellWhenNotCurrentDay", "ไม่มีสิทธิ์ยกเลิกบิลขายย้อนหลัง (ไม่ใช่บิลของวันนี้)");
      }
      {
        const cnRef = tx.findRecordsByFilter("customer_cns", "sale = {:s} && status = 'active'", "", 1, 0, { s: sale.id });
        if (cnRef.length) throw new BadRequestError("บิลนี้มีใบลดหนี้ " + cnRef[0].getString("doc_no") + " อ้างอยู่ ให้ยกเลิกใบลดหนี้ก่อน แล้วค่อยยกเลิกบิล");
        if (sale.getString("recv_method")) throw new BadRequestError("บิลนี้เก็บเงินแล้ว (Receive) ให้กด Cancel Receive ที่หน้ารายการขายก่อน แล้วค่อยยกเลิกบิล");
      }
      pos.reverseMoves(tx, "sales", sale.id, "sale_void", e.auth.id);
      sale.set("status", "void");
      sale.set("void_reason", String(body.reason || ""));
      tx.save(sale);
    });
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

// ---------- buy: see buy.pb.js ----------

// ---------- stock adjust / count ----------
// body: { product, mode: "set" | "delta", qty, note, branch? }   qty in the smallest unit, per branch
routerAdd(
  "POST",
  "/api/pos/stock/adjust",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "StockAdjustment", "ไม่มีสิทธิ์ปรับปรุงสต็อก");
    const body = e.requestInfo().body || {};
    let result = null;
    $app.runInTransaction((tx) => {
      const p = tx.findRecordById("products", body.product);
      const branch = pos.resolveBranch(tx, e.auth, body.branch);
      const current = pos.branchQty(tx, p.id, branch);
      const delta = pos.r4(body.mode === "set" ? pos.num(body.qty) - current : pos.num(body.qty));
      const type = body.mode === "set" ? "count" : "adjust";
      const docNo = pos.nextDocNo(tx, "adjust", branch);
      if (delta > 0) {
        pos.addLot(tx, p, delta, p.getFloat("last_buy_cost") || p.getFloat("std_cost"), {
          branch, source: "adjust", source_id: "", doc_no: docNo, moveType: type, ref_collection: "", user: e.auth.id, note: String(body.note || ""),
        });
      } else if (delta < 0) {
        pos.consume(tx, p, -delta, { branch, type, doc_no: docNo, user: e.auth.id, note: String(body.note || "") }, true);
      }
      result = { doc_no: docNo, branch, before: current, after: pos.r4(current + delta), delta };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

// ---------- transfer between branches ----------
// body: { from_branch?, to_branch, note, lines: [{ product, unit?, qty }] }
// Staff send from their own branch; managers may send from any branch.
routerAdd(
  "POST",
  "/api/pos/stock/transfer",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
    if (!body.to_branch) throw new BadRequestError("เลือกสาขาปลายทาง");
    pos.need(e.auth, "StockTransfer", "ไม่มีสิทธิ์โอนสินค้าระหว่างสาขา");
    let result = null;
    $app.runInTransaction((tx) => {
      const cfg = pos.getSettings(tx);
      const from = pos.resolveBranch(tx, e.auth, body.from_branch);
      const toB = tx.findRecordById("branches", body.to_branch);
      if (toB.getBool("active") === false) throw new BadRequestError("สาขาปลายทางปิดใช้งานอยู่");
      if (toB.id === from) throw new BadRequestError("สาขาต้นทางและปลายทางต้องไม่ซ้ำกัน");
      const docNo = pos.nextDocNo(tx, "transfer", from);
      const note = String(body.note || "");
      let cost = 0;
      const items = [];
      lines.forEach((l, i) => {
        const p = tx.findRecordById("products", l.product);
        let factor = 1;
        let unitName = p.getString("unit");
        if (l.unit) {
          const u = tx.findRecordById("product_units", l.unit);
          if (u.getString("product") !== p.id) throw new BadRequestError("หน่วยไม่ตรงกับสินค้า (บรรทัด " + (i + 1) + ")");
          factor = u.getFloat("factor") || 1;
          unitName = u.getString("name");
        }
        const qty = pos.num(l.qty);
        if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
        const base = pos.r4(qty * factor);
        const c = pos.transfer(tx, p, base, from, toB.id, { doc_no: docNo, user: e.auth.id, note, allowNegative: cfg.allowNegative });
        cost += c;
        items.push({ product: p.id, name: p.getString("name"), qty, unit: unitName, base_qty: base, cost: c });
      });
      result = { doc_no: docNo, from_branch: from, to_branch: toB.id, cost: pos.r2(cost), items };
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users")
);

// ---------- shifts / cash drawer ----------
routerAdd(
  "POST",
  "/api/pos/shifts/open",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const open = $app.findRecordsByFilter("shifts", "user = {:u} && status = 'open'", "", 1, 0, { u: e.auth.id });
    if (open.length) throw new BadRequestError("มีกะที่เปิดอยู่แล้ว");
    const s = new Record($app.findCollectionByNameOrId("shifts"));
    const branch = pos.resolveBranch($app, e.auth, body.branch);
    // เงินทอนเริ่มต้นที่ควรมี: what the last closed shift of this branch left in the drawer (SabuySoft)
    const last = $app.findRecordsByFilter("shifts", "branch = {:b} && status = 'closed'", "-closed_at", 1, 0, { b: branch });
    const expectedOpen = last.length ? last[0].getFloat("remain_cash") : 0;
    s.load({ branch, user: e.auth.id, terminal: String(body.terminal || ""), opened_at: new Date().toISOString(), opening_cash: pos.num(body.opening_cash), expected_open: expectedOpen, status: "open" });
    $app.save(s);
    return e.json(200, { id: s.id });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/shifts/cash",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const open = $app.findRecordsByFilter("shifts", "user = {:u} && status = 'open'", "", 1, 0, { u: e.auth.id });
    if (!open.length) throw new BadRequestError("ยังไม่ได้เปิดกะ");
    // SabuySoft Drawer: Open 1 nobill (money without a bill), Open 2 in, Open 3 out, Open 4 exchange
    const kind = ["in", "out", "nobill", "exchange"].includes(body.kind) ? body.kind : body.type === "out" ? "out" : "in";
    const note = String(body.note || "").trim().slice(0, 300);
    const m = new Record($app.findCollectionByNameOrId("cash_moves"));
    if (kind === "nobill") {
      pos.need(e.auth, "OpenDrawerForReceiveMoney", "ไม่มีสิทธิ์เปิดลิ้นชักเพื่อเก็บเงินแบบไม่มีใบขาย");
      const received = pos.r2(pos.num(body.received));
      const price = pos.r2(pos.num(body.price));
      if (price <= 0) throw new BadRequestError("ใส่ราคาสินค้าหรือบริการ");
      if (received < price) throw new BadRequestError("เงินที่ได้รับน้อยกว่าราคาสินค้า");
      m.load({ shift: open[0].id, type: "in", kind, amount: price, received, price, change: pos.r2(received - price), note, user: e.auth.id });
    } else if (kind === "exchange") {
      pos.need(e.auth, "OpenDrawerForExchangeMoney", "ไม่มีสิทธิ์เปิดลิ้นชักเพื่อแลกเงิน");
      m.load({ shift: open[0].id, type: "in", kind, amount: 0, note, user: e.auth.id });
    } else {
      pos.need(e.auth, "OpenDrawer", "ไม่มีสิทธิ์เปิดลิ้นชักเพื่อเอาเงินเข้า/ออก");
      const amount = pos.num(body.amount);
      if (amount <= 0) throw new BadRequestError("จำนวนเงินต้องมากกว่า 0");
      if (!note) throw new BadRequestError("ใส่เหตุผล (Comment) ก่อน");
      m.load({ shift: open[0].id, type: kind, kind, amount, note, user: e.auth.id });
    }
    $app.save(m);
    return e.json(200, { ok: true, change: m.getFloat("change") });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/shifts/close",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const body = e.requestInfo().body || {};
    const open = $app.findRecordsByFilter("shifts", "user = {:u} && status = 'open'", "", 1, 0, { u: e.auth.id });
    if (!open.length) throw new BadRequestError("ยังไม่ได้เปิดกะ");
    const s = open[0];
    const sum = (col, filter) => {
      const rows = arrayOf(new DynamicModel({ total: -0 }));
      $app.db().newQuery("SELECT COALESCE(SUM(" + col + "),0) AS total FROM " + filter).bind({ s: s.id }).all(rows);
      return rows.length ? rows[0].total : 0;
    };
    const cashSales = sum("total", "sales WHERE shift = {:s} AND status = 'active' AND pay_method = 'cash'");
    const cashIn = sum("amount", "cash_moves WHERE shift = {:s} AND type = 'in'");
    const cashOut = sum("amount", "cash_moves WHERE shift = {:s} AND type = 'out'");
    const expected = pos.r2(s.getFloat("opening_cash") + cashSales + cashIn - cashOut);
    // SabuySoft: ยอดส่งเงิน (handed to the owner) + เงินคงเหลือในลิ้นชัก (left for the next shift) = what was counted
    const send = pos.num(body.send_cash);
    const remain = body.remain_cash !== undefined ? pos.num(body.remain_cash) : pos.num(body.counted_cash) - send;
    const counted = pos.r2(send + remain);
    const by = (m) => sum("total", "sales WHERE shift = {:s} AND status = 'active' AND pay_method = '" + m + "'");
    s.load({ closed_at: new Date().toISOString(), cash_sales: pos.r2(cashSales), cash_in: cashIn, cash_out: cashOut, expected_cash: expected, counted_cash: counted, send_cash: send, remain_cash: pos.r2(remain),
      sales_total: pos.r2(sum("total", "sales WHERE shift = {:s} AND status = 'active'")), card_total: pos.r2(by("card")), transfer_total: pos.r2(by("transfer")), cheque_total: pos.r2(by("cheque")), credit_total: pos.r2(by("credit")),
      difference: pos.r2(counted - expected), status: "closed", closed_by: e.auth.id, comment: String(body.comment || "") });
    $app.save(s);
    return e.json(200, { expected_cash: expected, counted_cash: counted, send_cash: send, remain_cash: pos.r2(remain), difference: s.getFloat("difference"), cash_sales: pos.r2(cashSales) });
  },
  $apis.requireAuth("users")
);

// GET /api/pos/drawer?from=&to=&branch=&user=&type=&status=all|active|void
// Drawer (ลิ้นชักเก็บเงิน) like SabuySoft: every cash event of the shifts opened in the range, with the
// running balance of the drawer. Built from shifts, cash sales and cash_moves (no table of its own).
routerAdd(
  "GET",
  "/api/pos/drawer",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "Drawer", "ไม่มีสิทธิ์ใช้เมนูลิ้นชักเก็บเงิน");
    const qy = e.requestInfo().query || {};
    const day = (v, plus) => new Date(new Date((v || "2000-01-01") + "T00:00:00Z").getTime() + (plus || 0) - pos.TH_OFFSET_MS).toISOString().replace("T", " ");
    const from = day(qy.from), to = day(qy.to || "2999-12-30", 86400000);
    const b = String(qy.branch || "");
    if (b !== e.auth.getString("branch") && !pos.can(e.auth, "ViewOtherBranchReport")) throw new ForbiddenError("ไม่มีสิทธิ์ดูข้อมูลของสาขาอื่น / ทุกสาขา");
    const shifts = $app.findRecordsByFilter("shifts", "opened_at >= {:f} && opened_at < {:t}" + (b ? " && branch = {:b}" : ""), "opened_at", 0, 0, { f: from, t: to, b });
    const names = {};
    const uname = (id) => {
      if (!id) return "";
      if (names[id] === undefined) { try { names[id] = $app.findRecordById("users", id).getString("name"); } catch (_) { names[id] = ""; } }
      return names[id];
    };
    const LABEL = { sale: "เก็บเงินจากใบขาย", salevoid: "ยกเลิกใบขาย", nobill: "เก็บเงินแบบไม่มีใบขาย", in: "เอาเงินเข้า", out: "เอาเงินออก", exchange: "แลกเงิน", open: "เปิดกะ", close: "ปิดกะ", send: "ส่งเงินก่อนปิดกะ", lost: "เงินหาย", over: "เงินเกิน", receive: "รับชำระเงิน", receivevoid: "ยกเลิกรับชำระ", refund: "คืนเงินลดหนี้", refundback: "ยกเลิกคืนเงินลดหนี้" };
    const rows = [];
    for (const s of shifts) {
      const ev = [];
      const base = { branch: s.getString("branch"), terminal: s.getString("terminal") || "1", shift: s.id };
      ev.push({ t: s.getString("opened_at"), type: "open", set: s.getFloat("opening_cash"), user: s.getString("user"), note: "เงินทอนตั้งต้น " + s.getFloat("opening_cash").toFixed(2) });
      for (const x of $app.findRecordsByFilter("sales", "shift = {:s} && pay_method = 'cash' && (status = 'active' || status = 'void')", "created", 0, 0, { s: s.id })) {
        const sale = { id: x.id, legacy_id: x.getString("legacy_id"), doc_no: x.getString("doc_no"), doc_type: x.getString("doc_type"), date: x.getString("date"), total: x.getFloat("total") };
        const one = { customer: x.getString("customer_name"), user: x.getString("user"), sale };
        ev.push(Object.assign({ t: x.getString("created"), type: "sale", in: x.getFloat("total"), received: x.getFloat("cash_received"), price: x.getFloat("total"), change: x.getFloat("change"), void: x.getString("status") === "void" }, one));
        if (x.getString("status") === "void") ev.push(Object.assign({ t: x.getString("updated"), type: "salevoid", out: x.getFloat("total"), void: true, note: x.getString("void_reason") }, one));
      }
      for (const m of $app.findRecordsByFilter("cash_moves", "shift = {:s}", "created", 0, 0, { s: s.id })) {
        const k = m.getString("kind") || m.getString("type");
        const isOut = m.getString("type") === "out";
        const type = k === "receive" ? (isOut ? "receivevoid" : "receive") : k === "refund" ? (isOut ? "refund" : "refundback") : k;
        ev.push({ t: m.getString("created"), type, in: isOut ? 0 : m.getFloat("amount"), out: isOut ? m.getFloat("amount") : 0, received: m.getFloat("received"), price: m.getFloat("price"), change: m.getFloat("change"), note: m.getString("note"), user: m.getString("user") });
      }
      ev.sort((a, c) => (a.type === "open" ? -1 : c.type === "open" ? 1 : a.t < c.t ? -1 : a.t > c.t ? 1 : 0));
      if (s.getString("status") === "closed") {
        const ct = s.getString("closed_at"), by = s.getString("closed_by") || s.getString("user");
        if (s.getFloat("send_cash") > 0) ev.push({ t: ct, type: "send", out: s.getFloat("send_cash"), user: by });
        const d = s.getFloat("difference");
        if (d < 0) ev.push({ t: ct, type: "lost", out: -d, user: by });
        if (d > 0) ev.push({ t: ct, type: "over", in: d, user: by });
        ev.push({ t: ct, type: "close", user: by, note: s.getString("comment") });
      }
      let bal = 0;
      for (const x of ev) {
        if (x.set !== undefined) bal = x.set;
        bal = pos.r2(bal + (x.in || 0) - (x.out || 0));
        rows.push(Object.assign({}, base, x, { label: LABEL[x.type] || x.type, in: x.in || 0, out: x.out || 0, balance: bal, officer: uname(x.user), void: !!x.void }));
      }
    }
    const st = String(qy.status || "active");
    const out = rows.filter((r) => (!qy.type || r.type === qy.type) && (!qy.user || r.user === qy.user) && (st === "all" || (st === "void" ? r.void : !r.void)));
    let tin = 0, tout = 0;
    for (const r of out) { tin += r.in; tout += r.out; }
    return e.json(200, { rows: out, total_in: pos.r2(tin), total_out: pos.r2(tout), types: LABEL });
  },
  $apis.requireAuth("users")
);

// ---------- reports ----------
// GET /api/pos/reports/sales?from=2026-12-01&to=2026-12-31&branch=<id>   (dates in Thai local time, branch empty = all)
routerAdd(
  "GET",
  "/api/pos/reports/sales",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!["ReportProfitDayMonthYear", "ReportProfit", "ReportSellProduct"].some((k) => pos.can(e.auth, k))) throw new ForbiddenError("ไม่มีสิทธิ์ดูรายงานยอดขายและกำไร");
    const q = e.requestInfo().query || {};
    const from = new Date(new Date((q.from || "2000-01-01") + "T00:00:00Z").getTime() - pos.TH_OFFSET_MS).toISOString().replace("T", " ");
    const to = new Date(new Date((q.to || "2999-12-31") + "T00:00:00Z").getTime() + 86400000 - pos.TH_OFFSET_MS).toISOString().replace("T", " ");
    const b = String(q.branch || "");
    if (b !== e.auth.getString("branch") && !pos.can(e.auth, "ViewOtherBranchReport")) throw new ForbiddenError("ไม่มีสิทธิ์ดูรายงานของสาขาอื่น / ทุกสาขา");
    const byDay = arrayOf(new DynamicModel({ day: "", bills: 0, total: -0, before_vat: -0, vat: -0, cost: -0, profit: -0 }));
    $app
      .db()
      .newQuery(
        "SELECT strftime('%Y-%m-%d', datetime(date, '+7 hours')) AS day, COUNT(*) AS bills, SUM(total) AS total, SUM(before_vat) AS before_vat, SUM(vat_amt) AS vat, SUM(cost_total) AS cost, SUM(profit) AS profit " +
          "FROM sales WHERE status = 'active' AND date >= {:from} AND date < {:to} AND ({:b} = '' OR branch = {:b}) GROUP BY day ORDER BY day"
      )
      .bind({ from, to, b })
      .all(byDay);
    const top = arrayOf(new DynamicModel({ product: "", name: "", qty: -0, amount: -0, cost: -0 }));
    $app
      .db()
      .newQuery(
        "SELECT i.product AS product, MAX(i.name) AS name, SUM(i.base_qty) AS qty, SUM(i.amount) AS amount, SUM(i.cost) AS cost " +
          "FROM sale_items i JOIN sales s ON s.id = i.sale WHERE s.status = 'active' AND s.date >= {:from} AND s.date < {:to} AND i.kind = 'product' AND ({:b} = '' OR s.branch = {:b}) " +
          "GROUP BY i.product ORDER BY amount DESC LIMIT 50"
      )
      .bind({ from, to, b })
      .all(top);
    return e.json(200, { by_day: byDay, top_products: top });
  },
  $apis.requireAuth("users")
);

// ---------- login log ----------
// LOG OFF: write the log out time on this person's last open log in (Report LogIn LogOut Time)
routerAdd(
  "POST",
  "/api/pos/logout",
  (e) => {
    const rows = $app.findRecordsByFilter("login_logs", "user = {:u} && action = 'login' && logout_at = ''", "-created", 1, 0, { u: e.auth.id });
    if (rows.length) {
      rows[0].set("logout_at", new Date().toISOString());
      $app.save(rows[0]);
    }
    return e.json(200, { ok: true });
  },
  $apis.requireAuth("users")
);

onRecordAuthRequest((e) => {
  const SESSION_MS = 4 * 3600 * 1000; // a log in lasts at most 4 hours (handlers cannot see top-level consts)
  // a token refresh (authMethod "") keeps the session but never past 4 hours from the real log in
  if (!e.authMethod) {
    const at = e.record.getDateTime("login_at");
    if (at.isZero() || Date.now() - at.unix() * 1000 >= SESSION_MS) throw new UnauthorizedError("ครบ 4 ชั่วโมงแล้ว กรุณาเข้าสู่ระบบใหม่");
    return e.next();
  }
  try {
    const log = new Record($app.findCollectionByNameOrId("login_logs"));
    log.set("user", e.record.id);
    log.set("user_name", e.record.getString("name"));
    log.set("action", "login");
    log.set("branch", e.record.getString("branch"));
    log.set("ip", e.realIP());
    log.set("agent", String((e.requestInfo().headers || {})["user_agent"] || "").slice(0, 300));
    $app.save(log);
  } catch (err) {
    console.log("login log failed", err);
  }
  if (e.record.getBool("pending")) {
    throw new ForbiddenError("บัญชีนี้รอผู้ดูแลระบบอนุมัติ เมื่ออนุมัติแล้วจึงเข้าใช้งานได้");
  }
  if (e.record.getBool("active") === false && e.record.getString("role") !== "") {
    throw new ForbiddenError("ผู้ใช้นี้ถูกปิดการใช้งาน");
  }
  e.record.set("login_at", new Date().toISOString());
  $app.unsafeWithoutHooks().save(e.record);
  return e.next();
}, "users");
