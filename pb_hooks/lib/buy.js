// Buy bills (ซื้อสินค้า) like SabuySoft: save a new bill, edit one (same doc no, Edit Count + 1), take its
// goods back out of stock (Delete / edit), Pay / Cancel Pay, Approve. Used by pb_hooks/buy.pb.js.
const pos = require(`${__hooks}/lib/pos.js`);

// body.lines -> priced lines with their product records
function buildLines(tx, lines) {
  return lines.map((l, i) => {
    const p = tx.findRecordById("products", l.product);
    let factor = 1;
    let unitName = p.getString("unit");
    if (l.unit && l.unit !== unitName) {
      const u = tx.findFirstRecordByFilter("product_units", "product = {:p} && name = {:n}", { p: p.id, n: l.unit });
      factor = u.getFloat("factor") || 1;
      unitName = u.getString("name");
    }
    const qty = pos.num(l.qty);
    if (qty <= 0) throw new BadRequestError("จำนวนต้องมากกว่า 0 (บรรทัด " + (i + 1) + ")");
    const pbd = pos.num(l.price);
    if (pbd < 0) throw new BadRequestError("ราคาติดลบไม่ได้ (บรรทัด " + (i + 1) + ")");
    const discPct = Math.min(100, Math.max(0, pos.num(l.disc_pct)));
    const price = pos.r4(pbd * (1 - discPct / 100));
    return { product: p, name: p.getString("name"), unit: unitName, factor, qty, base_qty: pos.r4(qty * factor), price_before_disc: pbd, disc_pct: discPct, price, amount: pos.r2(qty * price), vat: true };
  });
}

// Cost per smallest unit, ex VAT, after the bill discount, with the hidden cost / discount spread
// by price (default) or by quantity.
function unitCosts(built, totals, vatType, vatRate, hiddenCost, hiddenDisc, mode) {
  const discRatio = totals.subtotal ? (totals.subtotal - totals.discount_amt) / totals.subtotal : 1;
  const nets = built.map((l) => {
    let net = l.amount * discRatio;
    if (vatType === "include") net = net / (1 + vatRate / 100);
    return net;
  });
  const extra = pos.num(hiddenCost) - pos.num(hiddenDisc);
  const weights = built.map((l, i) => (mode === "qty" ? l.base_qty : nets[i]));
  const sumW = weights.reduce((a, w) => a + w, 0);
  return built.map((l, i) => {
    const share = sumW ? (extra * weights[i]) / sumW : built.length ? extra / built.length : 0;
    return l.base_qty ? Math.max(0, pos.r4((nets[i] + share) / l.base_qty)) : 0;
  });
}

// The bill's goods still in stock from its lots (source purchase, this bill). Imported SabuySoft bills have none.
function activeLots(tx, puId) {
  return tx.findRecordsByFilter("stock_lots", "source = 'purchase' && source_id = {:id}", "created", 0, 0, { id: puId });
}

// Take the bill's goods back out of stock. Refused when some were already sold, transferred or lent.
function removeStock(tx, pu, userId, note) {
  const lots = activeLots(tx, pu.id);
  for (const lot of lots) {
    const qtyIn = lot.getFloat("qty_in");
    const product = tx.findRecordById("products", lot.getString("product"));
    if (lot.getFloat("qty_left") < qtyIn - 0.00001) {
      throw new BadRequestError("ทำไม่ได้ เพราะสินค้า " + product.getString("name") + " จากบิลนี้ถูกขาย โอน หรือให้ยืมไปแล้วบางส่วน (แก้ได้เฉพาะราคา: ปุ่ม Edit Price)");
    }
    lot.set("qty_left", 0);
    lot.set("source_id", pu.id + "~" + (pu.getInt("edit_count") + 1)); // keeps the history, leaves the bill's active lots
    tx.save(lot);
    const branch = lot.getString("branch");
    const bal = pos.setStockQty(tx, product, -qtyIn, branch);
    pos.addMove(tx, {
      product: product.id, branch, lot: lot.id, type: "purchase_void", qty: -qtyIn, unit_cost: lot.getFloat("unit_cost"), balance_after: bal,
      ref_collection: "purchases", ref_id: pu.id, doc_no: pu.getString("doc_no"), user: userId, note,
    });
  }
  return lots.length;
}

// last_buy_cost follows the newest bill only: editing an old bill must not overwrite it
function setLastCost(tx, product, cost, puId, when) {
  const newer = tx.findRecordsByFilter(
    "purchase_items",
    "product = {:p} && purchase != {:id} && purchase.status = 'active' && purchase.date > {:d}",
    "", 1, 0, { p: product.id, id: puId, d: when.replace("T", " ") }
  );
  if (newer.length) return;
  product.set("last_buy_cost", cost);
  tx.save(product);
}

// Save a bill. pu = null for a new bill. opts.priceOnly: keep the goods and quantities, change prices and the header.
function save(tx, auth, pu, body, opts) {
  const cfg = pos.getSettings(tx);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length) throw new BadRequestError("ยังไม่มีรายการสินค้า");
  const vatType = ["exclude", "include", "none"].includes(body.vat_type) ? body.vat_type : "exclude";
  const supplier = body.supplier ? tx.findRecordById("suppliers", body.supplier) : null;
  const isNew = !pu;
  const branch = isNew ? pos.resolveBranch(tx, auth, body.branch) : pu.getString("branch");
  const canDate = pos.can(auth, "ChangeBuyDate");
  let when = new Date().toISOString();
  if (!isNew) when = new Date(pu.getString("date").replace(" ", "T")).toISOString();
  if (body.date && (canDate || isNew)) {
    const d = new Date(body.date);
    if (!isNaN(d.getTime())) {
      // without ChangeBuyDate a new bill may only be dated today (the screen sends the clock time)
      if (!canDate && Math.abs(d.getTime() - Date.now()) > 36 * 3600000) throw new ForbiddenError("ไม่มีสิทธิ์เปลี่ยนวันที่บิลซื้อ (Change Buy Date)");
      when = d.toISOString();
    }
  }
  const built = buildLines(tx, lines);
  const hiddenMode = body.hidden_mode === "qty" ? "qty" : "price";
  const totals = pos.billTotals(built, { discount_pct: body.discount_pct, discount_cash: body.discount_cash, vat_type: vatType, vat_rate: cfg.vatRate });
  const costs = unitCosts(built, totals, vatType, cfg.vatRate, body.hidden_cost, body.hidden_disc, hiddenMode);
  const creditDays = parseInt(body.credit_days || 0) || 0;

  let oldItems = [];
  let docNo;
  if (isNew) {
    docNo = pos.nextDocNo(tx, "purchase", branch, when);
    pu = new Record(tx.findCollectionByNameOrId("purchases"));
    pu.set("branch", branch);
    pu.set("doc_no", docNo);
    pu.set("user", auth.id);
    pu.set("status", "active");
    pu.set("edit_count", 0);
    pu.set("paid", false);
    pu.set("paid_amt", 0);
  } else {
    if (pu.getString("status") !== "active") throw new BadRequestError("บิลนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้");
    docNo = pu.getString("doc_no");
    oldItems = tx.findRecordsByFilter("purchase_items", "purchase = {:id}", "line", 0, 0, { id: pu.id });
    pu.set("edit_count", pu.getInt("edit_count") + 1);
  }

  // same goods and quantities as before? then the stock stays and only the costs change
  const key = (p, u, qd) => p + "|" + u + "|" + pos.r4(qd);
  const sameGoods =
    !isNew &&
    oldItems.length === built.length &&
    oldItems.map((it) => key(it.getString("product"), it.getString("unit"), it.getFloat("qty"))).sort().join("\n") ===
      built.map((l) => key(l.product.id, l.unit, l.qty)).sort().join("\n");
  if (!isNew && opts && opts.priceOnly && !sameGoods) throw new BadRequestError("Edit Price แก้ได้เฉพาะราคาและส่วนลด เปลี่ยนสินค้าหรือจำนวนให้ใช้ปุ่ม Edit");
  if (!isNew && !sameGoods) {
    pos.need(auth, "EditBuy", "ไม่มีสิทธิ์แก้ไขบิลซื้อ (Edit Buy)");
    const lots = activeLots(tx, pu.id);
    if (!lots.length && oldItems.length) {
      throw new BadRequestError("บิลนี้นำเข้ามาจาก SabuySoft สต็อกของบิลไม่ได้ผูกไว้ เปลี่ยนสินค้าหรือจำนวนไม่ได้ (แก้ราคาได้ด้วยปุ่ม Edit Price)");
    }
  }

  pu.set("supplier", supplier ? supplier.id : "");
  pu.set("supplier_doc_no", String(body.supplier_doc_no || ""));
  pu.set("comment", String(body.comment || ""));
  pu.set("date", when);
  pu.set("tax_date", body.tax_date ? new Date(body.tax_date).toISOString() : when);
  pu.set("vat_type", vatType);
  pu.set("vat_rate", cfg.vatRate);
  pu.set("credit_days", creditDays);
  pu.set("due_date", creditDays ? new Date(new Date(when).getTime() + creditDays * 86400000).toISOString() : "");
  pu.set("subtotal", totals.subtotal);
  pu.set("discount_pct", pos.num(body.discount_pct));
  pu.set("discount_amt", totals.discount_amt);
  pu.set("before_vat", totals.before_vat);
  pu.set("vat_amt", totals.vat_amt);
  pu.set("total", totals.total);
  pu.set("hidden_cost", pos.num(body.hidden_cost));
  pu.set("hidden_disc", pos.num(body.hidden_disc));
  pu.set("hidden_mode", hiddenMode);
  if (pu.getBool("paid")) pu.set("paid_amt", totals.total);
  tx.save(pu);

  const itemsCol = tx.findCollectionByNameOrId("purchase_items");
  const itemFields = (l, i) => ({
    purchase: pu.id, line: i + 1, product: l.product.id, name: l.name, unit: l.unit, factor: l.factor, qty: l.qty, base_qty: l.base_qty,
    price_before_disc: l.price_before_disc, disc_pct: l.disc_pct, disc_amt: pos.r2((l.price_before_disc - l.price) * l.qty), price: l.price, amount: l.amount, unit_cost: costs[i],
  });

  if (sameGoods) {
    // keep the lots; give them the new cost (what was already sold keeps the cost it went out with)
    const lots = activeLots(tx, pu.id);
    const used = {};
    for (const it of oldItems) tx.delete(it);
    built.forEach((l, i) => {
      const lot = lots.find((x) => !used[x.id] && x.getString("product") === l.product.id && Math.abs(x.getFloat("qty_in") - l.base_qty) < 0.0001);
      if (lot) {
        used[lot.id] = true;
        lot.set("unit_cost", costs[i]);
        lot.set("doc_no", docNo);
        tx.save(lot);
      }
      setLastCost(tx, l.product, costs[i], pu.id, when);
      const it = new Record(itemsCol);
      it.load(itemFields(l, i));
      tx.save(it);
    });
  } else {
    if (!isNew) {
      removeStock(tx, pu, auth.id, "แก้ไขบิลซื้อ " + docNo);
      for (const it of oldItems) tx.delete(it);
    }
    built.forEach((l, i) => {
      pos.addLot(tx, l.product, l.base_qty, costs[i], {
        branch, source: "purchase", source_id: pu.id, doc_no: docNo, date: when, vat_pct: vatType === "none" ? 0 : cfg.vatRate,
        moveType: "purchase", ref_collection: "purchases", user: auth.id,
      });
      setLastCost(tx, l.product, costs[i], pu.id, when);
      const it = new Record(itemsCol);
      it.load(itemFields(l, i));
      tx.save(it);
    });
  }
  return { id: pu.id, doc_no: docNo, total: totals.total, edit_count: pu.getInt("edit_count") };
}

module.exports = { save, removeStock };
