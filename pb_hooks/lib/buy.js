// Buy bills (ซื้อสินค้า) like SabuySoft: save a new bill, edit one (same doc no, Edit Count + 1), take its
// goods back out of stock (Delete / edit), Pay / Cancel Pay, Approve. Used by pb_hooks/buy.pb.js.
const pos = require(`${__hooks}/lib/pos.js`);

// body.lines -> priced lines with their product records
function buildLines(tx, lines, oldItems) {
  return lines.map((l, i) => {
    const p = tx.findRecordById("products", l.product);
    let factor = 1;
    let unitName = p.getString("unit");
    if (l.unit && l.unit !== unitName) {
      const us = tx.findRecordsByFilter("product_units", "product = {:p} && name = {:n}", "", 1, 0, { p: p.id, n: l.unit });
      // an old bill may use a unit the product no longer has (imported from SabuySoft): keep that bill's unit size
      const old = (oldItems || []).find((it) => it.getString("product") === p.id && it.getString("unit") === l.unit);
      if (us.length) factor = us[0].getFloat("factor") || 1;
      else if (old) factor = old.getFloat("factor") || 1;
      else throw new BadRequestError("ไม่พบหน่วย " + l.unit + " ของสินค้า " + p.getString("name"));
      unitName = l.unit;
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

// A wrong bill must always be fixable, even after some of its goods were sold (owner: SabuySoft could not, and
// that was a problem). The branch stock moves by the difference; sold pieces keep their sale but get the
// corrected cost (and their bills' profit follows). Stock can end up below zero: the screen warns first.

// sold pieces from this lot take the new cost: their stock moves, sale lines, and the sales' cost / profit
function resetSoldCost(tx, lot, newCost) {
  const oldCost = lot.getFloat("unit_cost");
  if (Math.abs(oldCost - newCost) < 0.00005) return;
  const moves = tx.findRecordsByFilter("stock_moves", "lot = {:l} && qty < 0", "", 0, 0, { l: lot.id });
  for (const m of moves) {
    const q = -m.getFloat("qty");
    const diff = pos.r2((newCost - m.getFloat("unit_cost")) * q);
    m.set("unit_cost", newCost);
    tx.save(m);
    if (m.getString("type") !== "sale" || m.getString("ref_collection") !== "sales" || !diff) continue;
    const sale = tx.findRecordById("sales", m.getString("ref_id"));
    const items = tx.findRecordsByFilter("sale_items", "sale = {:s} && product = {:p}", "line", 1, 0, { s: sale.id, p: m.getString("product") });
    if (items.length) {
      items[0].set("cost", pos.r2(items[0].getFloat("cost") + diff));
      tx.save(items[0]);
    }
    sale.set("cost_total", pos.r2(sale.getFloat("cost_total") + diff));
    sale.set("profit", pos.r2(sale.getFloat("profit") - diff));
    tx.save(sale);
  }
}

// the lot now holds newBase pieces at newCost; the branch stock moves by the difference
function adjustLot(tx, pu, lot, product, newBase, newCost, userId, note) {
  resetSoldCost(tx, lot, newCost);
  const delta = pos.r4(newBase - lot.getFloat("qty_in"));
  lot.set("unit_cost", newCost);
  lot.set("doc_no", pu.getString("doc_no"));
  if (delta) {
    lot.set("qty_in", newBase);
    lot.set("qty_left", Math.max(0, pos.r4(lot.getFloat("qty_left") + delta)));
  }
  tx.save(lot);
  if (!delta) return;
  const branch = lot.getString("branch");
  const bal = pos.setStockQty(tx, product, delta, branch);
  pos.addMove(tx, {
    product: product.id, branch, lot: lot.id, type: delta > 0 ? "purchase" : "purchase_void", qty: delta, unit_cost: newCost, balance_after: bal,
    ref_collection: "purchases", ref_id: pu.id, doc_no: pu.getString("doc_no"), user: userId, note,
  });
}

// the bill no longer brings this lot: all of it leaves the branch stock (pieces already sold stay sold)
function dropLot(tx, pu, lot, userId, note) {
  const product = tx.findRecordById("products", lot.getString("product"));
  const qtyIn = lot.getFloat("qty_in");
  lot.set("qty_left", 0);
  lot.set("source_id", pu.id + "~" + (pu.getInt("edit_count") || 0)); // keeps the history, leaves the bill's active lots
  tx.save(lot);
  const branch = lot.getString("branch");
  const bal = pos.setStockQty(tx, product, -qtyIn, branch);
  pos.addMove(tx, {
    product: product.id, branch, lot: lot.id, type: "purchase_void", qty: -qtyIn, unit_cost: lot.getFloat("unit_cost"), balance_after: bal,
    ref_collection: "purchases", ref_id: pu.id, doc_no: pu.getString("doc_no"), user: userId, note,
  });
  return product.id;
}

// bills imported from SabuySoft have no lots of their own: move the stock by the difference per product
function legacyDelta(tx, pu, product, delta, cost, userId, note, when) {
  if (!delta) return;
  const branch = pu.getString("branch");
  if (delta > 0) {
    pos.addLot(tx, product, delta, cost, { branch, source: "adjust", source_id: pu.id + "~sabuysoft", doc_no: pu.getString("doc_no"), date: when, moveType: "purchase", ref_collection: "purchases", user: userId, note });
  } else {
    pos.consume(tx, product, -delta, { branch, type: "purchase_void", ref_collection: "purchases", ref_id: pu.id, doc_no: pu.getString("doc_no"), user: userId, note }, true);
  }
}

// products whose branch stock went below zero (names), to warn before saving
function negatives(tx, branch, productIds) {
  const out = [];
  for (const id of productIds) {
    const q = pos.branchQty(tx, id, branch);
    if (q < -0.00001) out.push(tx.findRecordById("products", id).getString("name") + " (" + q + ")");
  }
  return out;
}
function checkNegative(tx, branch, productIds, force) {
  const neg = negatives(tx, branch, productIds);
  if (neg.length && !force) throw new BadRequestError("NEGSTOCK สต็อกจะติดลบ: " + neg.slice(0, 5).join(", ") + (neg.length > 5 ? " และอีก " + (neg.length - 5) + " รายการ" : ""));
}

// Delete (cancel) a bill: its goods leave the stock
function removeStock(tx, pu, userId, note, force) {
  const lots = activeLots(tx, pu.id);
  const touched = {};
  if (lots.length) {
    for (const lot of lots) touched[dropLot(tx, pu, lot, userId, note)] = 1;
  } else {
    const when = new Date().toISOString();
    for (const it of tx.findRecordsByFilter("purchase_items", "purchase = {:id}", "line", 0, 0, { id: pu.id })) {
      const product = tx.findRecordById("products", it.getString("product"));
      legacyDelta(tx, pu, product, -it.getFloat("base_qty"), 0, userId, note, when);
      touched[product.id] = 1;
    }
  }
  checkNegative(tx, pu.getString("branch"), Object.keys(touched), force);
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
  const built = buildLines(tx, lines, pu ? tx.findRecordsByFilter("purchase_items", "purchase = {:id}", "line", 0, 0, { id: pu.id }) : []);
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
  if (!isNew && !sameGoods) pos.need(auth, "EditBuy", "ไม่มีสิทธิ์แก้ไขบิลซื้อ (Edit Buy)");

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

  const note = isNew ? "" : "แก้ไขบิลซื้อ " + docNo;
  const touched = {};
  if (!isNew) for (const it of oldItems) tx.delete(it);
  const lots = isNew ? [] : activeLots(tx, pu.id);
  if (!isNew && !lots.length && oldItems.length) {
    // imported from SabuySoft: no lots of its own, move the stock by the difference per product
    const per = {};
    for (const it of oldItems) per[it.getString("product")] = (per[it.getString("product")] || 0) - it.getFloat("base_qty");
    built.forEach((l, i) => {
      per[l.product.id] = (per[l.product.id] || 0) + l.base_qty;
      l.cost = costs[i];
    });
    for (const pid of Object.keys(per)) {
      const d = pos.r4(per[pid]);
      if (!d) continue;
      const line = built.find((l) => l.product.id === pid);
      legacyDelta(tx, pu, line ? line.product : tx.findRecordById("products", pid), d, line ? line.cost : 0, auth.id, note, when);
      touched[pid] = 1;
    }
  } else {
    // match each line to one of the bill's lots: same product and quantity first, then same product
    const used = {};
    const lotOf = built.map(() => null);
    built.forEach((l, i) => {
      const lot = lots.find((x) => !used[x.id] && x.getString("product") === l.product.id && Math.abs(x.getFloat("qty_in") - l.base_qty) < 0.0001);
      if (lot) { used[lot.id] = 1; lotOf[i] = lot; }
    });
    built.forEach((l, i) => {
      if (lotOf[i]) return;
      const lot = lots.find((x) => !used[x.id] && x.getString("product") === l.product.id);
      if (lot) { used[lot.id] = 1; lotOf[i] = lot; }
    });
    for (const lot of lots) if (!used[lot.id]) touched[dropLot(tx, pu, lot, auth.id, note)] = 1;
    built.forEach((l, i) => {
      if (lotOf[i]) {
        if (Math.abs(lotOf[i].getFloat("qty_in") - l.base_qty) > 0.00001) touched[l.product.id] = 1;
        adjustLot(tx, pu, lotOf[i], l.product, l.base_qty, costs[i], auth.id, note);
      } else {
        pos.addLot(tx, l.product, l.base_qty, costs[i], {
          branch, source: "purchase", source_id: pu.id, doc_no: docNo, date: when, vat_pct: vatType === "none" ? 0 : cfg.vatRate,
          moveType: "purchase", ref_collection: "purchases", user: auth.id, note,
        });
      }
    });
  }
  built.forEach((l, i) => {
    setLastCost(tx, l.product, costs[i], pu.id, when);
    const it = new Record(itemsCol);
    it.load(itemFields(l, i));
    tx.save(it);
  });
  if (!isNew) checkNegative(tx, branch, Object.keys(touched), body.force);
  return { id: pu.id, doc_no: docNo, total: totals.total, edit_count: pu.getInt("edit_count") };
}

module.exports = { save, removeStock };
