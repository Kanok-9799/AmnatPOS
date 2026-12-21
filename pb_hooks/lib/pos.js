// Shared POS logic. Loaded with require() inside each route handler,
// because PocketBase runs every handler in its own isolated JS VM.

const TH_OFFSET_MS = 7 * 3600 * 1000; // Asia/Bangkok, used for document numbers

function r2(x) {
  return Math.round((Number(x) + Number.EPSILON) * 100) / 100;
}
function r4(x) {
  return Math.round((Number(x) + Number.EPSILON) * 10000) / 10000;
}
function num(x, def) {
  const v = Number(x);
  return isFinite(v) ? v : def === undefined ? 0 : def;
}

function role(auth) {
  return auth ? auth.getString("role") : "";
}
function isManager(auth) {
  const r = role(auth);
  return r === "admin" || r === "manager";
}
// Is this date (stored UTC) today in Thailand?
function isTodayTH(iso) {
  const d = (t) => new Date(t + TH_OFFSET_MS).toISOString().slice(0, 10);
  const t = new Date(String(iso || "").replace(" ", "T")).getTime();
  return isFinite(t) && d(t) === d(Date.now());
}
// Access Level rights (Data > Officer > Access Level), see lib/perms.js
function can(auth, key) {
  return require(`${__hooks}/lib/perms.js`).can(auth, key);
}
function need(auth, key, msg) {
  return require(`${__hooks}/lib/perms.js`).need(auth, key, msg);
}

function getSettings(app) {
  const list = app.findRecordsByFilter("settings", "id != ''", "created", 1, 0);
  const s = list.length ? list[0] : null;
  return {
    vatRate: s ? s.getFloat("vat_rate") : 7,
    defaultVatType: (s && s.getString("default_vat_type")) || "include",
    allowNegative: s ? s.getBool("allow_negative_stock") : true,
  };
}

// ---------- document numbers: e.g. IV691207-001 (Thai year) ----------
const DEFAULT_PREFIX = { sale_abb: "ABB", sale_iv: "IV", sale_cash: "CS", sale_do: "DO", quote: "QT", purchase: "RC", produce: "PD", cn_supplier: "CNS", cn_customer: "CN", billing_note: "BN", adjust: "AJ", transfer: "TR", loan: "LN" };

function nextDocNo(app, docType, branchId, when) {
  const t = new Date((when ? new Date(when).getTime() : Date.now()) + TH_OFFSET_MS);
  const yy = String((t.getUTCFullYear() + 543) % 100).padStart(2, "0");
  const mm = String(t.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(t.getUTCDate()).padStart(2, "0");

  let seq = null;
  const found = app.findRecordsByFilter(
    "doc_sequences",
    "doc_type = {:t} && (branch = {:b} || branch = '')",
    "-branch",
    1,
    0,
    { t: docType, b: branchId || "" }
  );
  if (found.length) {
    seq = found[0];
  } else {
    seq = new Record(app.findCollectionByNameOrId("doc_sequences"));
    seq.set("doc_type", docType);
    seq.set("prefix", DEFAULT_PREFIX[docType] || docType.toUpperCase());
    seq.set("use_year", true);
    seq.set("use_month", true);
    seq.set("use_day", true);
    seq.set("digits", 3);
    seq.set("reset", "daily");
    seq.set("next_number", 1);
  }
  const reset = seq.getString("reset") || "daily";
  const key = reset === "daily" ? yy + mm + dd : reset === "monthly" ? yy + mm : reset === "yearly" ? yy : "";
  let datePart = "";
  if (seq.getBool("use_year")) datePart += yy;
  if (seq.getBool("use_month")) datePart += mm;
  if (seq.getBool("use_day")) datePart += dd;
  const digits = seq.getInt("digits") || 3;
  const head = seq.getString("prefix") + datePart + (datePart ? "-" : "");
  const stored = seq.getString("period_key");

  // a back-dated document (its period is before the counter's): take the next free number
  // of that period from the documents themselves, and leave the counter of today alone
  if (seq.id && stored && key && key < stored) {
    const table = DOC_TABLE[docType];
    let n = 0;
    if (table) {
      const rows = arrayOf(new DynamicModel({ doc_no: "" }));
      app.db().newQuery("SELECT doc_no FROM " + table + " WHERE doc_no LIKE {:p} ORDER BY doc_no DESC LIMIT 1").bind({ p: head + "%" }).all(rows);
      if (rows.length) n = parseInt(rows[0].doc_no.slice(head.length)) || 0;
    }
    return head + String(n + 1).padStart(digits, "0");
  }

  let next = seq.getInt("next_number") || 1;
  if (stored !== key) next = 1;
  // never hand out a number that is already used (typed by hand, or an old counter)
  const table = DOC_TABLE[docType];
  const used = (no) => {
    if (!table) return false;
    const rows = arrayOf(new DynamicModel({ c: 0 }));
    app.db().newQuery("SELECT COUNT(*) AS c FROM " + table + " WHERE doc_no = {:n}").bind({ n: no }).all(rows);
    return rows.length && rows[0].c > 0;
  };
  while (used(head + String(next).padStart(digits, "0"))) next++;
  const no = head + String(next).padStart(digits, "0");
  seq.set("period_key", key);
  seq.set("next_number", next + 1);
  app.save(seq);
  return no;
}
const DOC_TABLE = { sale_abb: "sales", sale_iv: "sales", sale_cash: "sales", sale_do: "sales", quote: "sales", purchase: "purchases", produce: "produces", cn_supplier: "supplier_cns", cn_customer: "customer_cns", billing_note: "billing_notes", adjust: "stock_moves", transfer: "stock_moves", loan: "loans" };

// ---------- branches ----------
// Which branch a request works in: the user's own branch, or another one they may log in to
// (Data > Officer > สาขาที่ login ได้). Admins may pick any active branch. Users without a branch fall back to the first one.
function resolveBranch(app, auth, requested) {
  let id = auth ? auth.getString("branch") : "";
  if (requested && requested !== id) {
    const allowed = require(`${__hooks}/lib/perms.js`).allowedBranches(auth);
    if (role(auth) !== "admin" && allowed.indexOf(requested) < 0) throw new ForbiddenError("ทำรายการได้เฉพาะสาขาที่มีสิทธิ์ (ตั้งที่ Data > Officer สาขาที่ login ได้)");
    id = requested;
  }
  if (!id) {
    const first = app.findRecordsByFilter("branches", "id != ''", "created", 1, 0);
    if (!first.length) throw new BadRequestError("ยังไม่มีสาขา");
    id = first[0].id;
  }
  const b = app.findRecordById("branches", id);
  if (b.getBool("active") === false) throw new BadRequestError("สาขา " + b.getString("name") + " ปิดใช้งานอยู่");
  return id;
}

// Branch a sale is made in. Besides resolveBranch's rules, any user may sell in the name of a
// VAT-registered shop (its customer wants a tax invoice), when given the right (CrossShopSell): the sale, stock and totals belong to that shop.
function resolveSaleBranch(app, auth, requested) {
  const own = resolveBranch(app, auth, "");
  const allowed = require(`${__hooks}/lib/perms.js`).allowedBranches(auth);
  if (!requested || requested === own || role(auth) === "admin" || allowed.indexOf(requested) >= 0) return resolveBranch(app, auth, requested);
  if (!can(auth, "CrossShopSell")) throw new ForbiddenError("ไม่มีสิทธิ์ส่งออเดอร์ข้ามร้าน (ให้ผู้ดูแลระบบเปิดสิทธิ์ที่หน้าพนักงาน)");
  const b = app.findRecordById("branches", requested);
  if (!b.getBool("vat_registered")) throw new ForbiddenError("ขายในนามร้านอื่นได้เฉพาะร้านที่จด VAT");
  if (b.getBool("active") === false) throw new BadRequestError("สาขา " + b.getString("name") + " ปิดใช้งานอยู่");
  return b.id;
}

// ---------- stock (FIFO lots per branch, quantities in the smallest unit) ----------
function addMove(app, p) {
  const m = new Record(app.findCollectionByNameOrId("stock_moves"));
  for (const k in p) if (p[k] !== undefined && p[k] !== null) m.set(k, p[k]);
  app.save(m);
  return m;
}

function branchStock(app, productId, branchId) {
  const found = app.findRecordsByFilter("branch_stock", "product = {:p} && branch = {:b}", "", 1, 0, { p: productId, b: branchId });
  if (found.length) return found[0];
  const r = new Record(app.findCollectionByNameOrId("branch_stock"));
  r.set("product", productId);
  r.set("branch", branchId);
  r.set("qty", 0);
  return r;
}

function branchQty(app, productId, branchId) {
  return branchStock(app, productId, branchId).getFloat("qty");
}

// Change the stock of one branch and the product's total. Returns the branch balance.
function setStockQty(app, product, delta, branchId) {
  if (!branchId) throw new BadRequestError("ไม่ระบุสาขาของสต็อก");
  const bs = branchStock(app, product.id, branchId);
  const q = r4(bs.getFloat("qty") + delta);
  bs.set("qty", q);
  app.save(bs);
  product.set("stock_qty", r4(product.getFloat("stock_qty") + delta));
  app.save(product);
  return q;
}

// Take qty out of the branch's oldest lots first.
// Returns total cost (ex VAT); pieces (if given) receives {qty, unit_cost, date, vat_pct}.
function consume(app, product, qty, ctx, allowNegative, pieces) {
  const branch = ctx.branch;
  if (!branch) throw new BadRequestError("ไม่ระบุสาขาของสต็อก");
  let left = r4(qty);
  let cost = 0;
  let balance = branchQty(app, product.id, branch);
  const lots = app.findRecordsByFilter(
    "stock_lots",
    "product = {:p} && branch = {:b} && qty_left > 0",
    "date,created",
    0,
    0,
    { p: product.id, b: branch }
  );
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(left, lot.getFloat("qty_left"));
    lot.set("qty_left", r4(lot.getFloat("qty_left") - take));
    app.save(lot);
    const uc = lot.getFloat("unit_cost");
    cost += take * uc;
    left = r4(left - take);
    balance = r4(balance - take);
    if (pieces) pieces.push({ qty: take, unit_cost: uc, date: lot.getString("date"), vat_pct: lot.getFloat("vat_pct") });
    addMove(app, Object.assign({}, ctx, { product: product.id, lot: lot.id, qty: -take, unit_cost: uc, balance_after: balance }));
  }
  if (left > 0) {
    if (!allowNegative) {
      throw new BadRequestError("สต็อกไม่พอ: " + product.getString("name") + " ขาดอีก " + left + " " + product.getString("unit"));
    }
    const uc = product.getFloat("last_buy_cost") || product.getFloat("std_cost");
    cost += left * uc;
    balance = r4(balance - left);
    if (pieces) pieces.push({ qty: left, unit_cost: uc, date: "", vat_pct: 0 });
    addMove(app, Object.assign({ note: "ขายเกินสต็อก" }, ctx, { product: product.id, qty: -left, unit_cost: uc, balance_after: balance }));
  }
  setStockQty(app, product, -r4(qty), branch);
  return r2(cost);
}

function addLot(app, product, qty, unitCost, p) {
  if (!p.branch) throw new BadRequestError("ไม่ระบุสาขาของสต็อก");
  const lot = new Record(app.findCollectionByNameOrId("stock_lots"));
  lot.set("product", product.id);
  lot.set("branch", p.branch);
  lot.set("source", p.source);
  lot.set("source_id", p.source_id || "");
  lot.set("doc_no", p.doc_no || "");
  lot.set("date", p.date || new Date().toISOString());
  lot.set("qty_in", r4(qty));
  lot.set("qty_left", r4(qty));
  lot.set("unit_cost", r4(unitCost));
  lot.set("vat_pct", p.vat_pct || 0);
  app.save(lot);
  const balance = setStockQty(app, product, qty, p.branch);
  addMove(app, {
    product: product.id,
    branch: p.branch,
    lot: lot.id,
    type: p.moveType,
    qty: r4(qty),
    unit_cost: r4(unitCost),
    balance_after: balance,
    ref_collection: p.ref_collection || "",
    ref_id: p.source_id || "",
    doc_no: p.doc_no || "",
    user: p.user || "",
    note: p.note || "",
  });
  return lot;
}

// Move stock from one branch to another, keeping each lot's cost and date (FIFO order).
// p: { doc_no, user, note, allowNegative, outType?, inType?, source?, ref_collection?, ref_id? }
function transfer(app, product, qty, fromBranch, toBranch, p) {
  if (fromBranch === toBranch) throw new BadRequestError("สาขาต้นทางและปลายทางต้องไม่ซ้ำกัน");
  const pieces = [];
  const ref = { ref_collection: p.ref_collection || "", ref_id: p.ref_id || "" };
  const ctx = Object.assign({ branch: fromBranch, type: p.outType || "transfer_out", doc_no: p.doc_no, user: p.user, note: p.note || "" }, ref);
  const cost = consume(app, product, qty, ctx, p.allowNegative, pieces);
  for (const pc of pieces) {
    addLot(app, product, pc.qty, pc.unit_cost, {
      branch: toBranch, source: p.source || "transfer", source_id: ref.ref_id, doc_no: p.doc_no, date: pc.date || undefined, vat_pct: pc.vat_pct,
      moveType: p.inType || "transfer_in", ref_collection: ref.ref_collection, user: p.user, note: p.note || "",
    });
  }
  return cost;
}

// Undo the stock moves of a document (sale void, purchase void).
function reverseMoves(app, refCollection, refId, moveType, user) {
  const moves = app.findRecordsByFilter(
    "stock_moves",
    "ref_collection = {:c} && ref_id = {:id} && type != {:t}",
    "created",
    0,
    0,
    { c: refCollection, id: refId, t: moveType }
  );
  for (const m of moves) {
    const product = app.findRecordById("products", m.getString("product"));
    const qty = m.getFloat("qty"); // negative for a sale, positive for a purchase
    const lotId = m.getString("lot");
    const branch = m.getString("branch");
    if (qty < 0) {
      // goods come back: refill the same lot when we have it
      if (lotId) {
        const lot = app.findRecordById("stock_lots", lotId);
        lot.set("qty_left", r4(lot.getFloat("qty_left") - qty));
        app.save(lot);
        const bal = setStockQty(app, product, -qty, branch);
        addMove(app, { product: product.id, branch, lot: lotId, type: moveType, qty: -qty, unit_cost: m.getFloat("unit_cost"), balance_after: bal, ref_collection: refCollection, ref_id: refId, doc_no: m.getString("doc_no"), user });
      } else {
        addLot(app, product, -qty, m.getFloat("unit_cost"), { source: "return", source_id: refId, doc_no: m.getString("doc_no"), moveType, ref_collection: refCollection, user, branch });
      }
    } else if (qty > 0) {
      // goods leave again: only the part of the lot that is still unsold can be removed
      const lot = lotId ? app.findRecordById("stock_lots", lotId) : null;
      if (lot && lot.getFloat("qty_left") < qty - 0.00001) {
        throw new BadRequestError("ยกเลิกไม่ได้ เพราะสินค้า " + product.getString("name") + " จากบิลนี้ถูกขายหรือโอนไปแล้วบางส่วน");
      }
      if (lot) {
        lot.set("qty_left", r4(lot.getFloat("qty_left") - qty));
        app.save(lot);
      }
      const bal = setStockQty(app, product, -qty, branch);
      addMove(app, { product: product.id, branch, lot: lotId, type: moveType, qty: -qty, unit_cost: m.getFloat("unit_cost"), balance_after: bal, ref_collection: refCollection, ref_id: refId, doc_no: m.getString("doc_no"), user });
    }
  }
}

// ---------- money ----------
// lines: [{amount, vat}], returns bill totals the same way SabuySoft shows them
function billTotals(lines, opt) {
  const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0));
  const vatableLines = r2(lines.filter((l) => l.vat).reduce((s, l) => s + l.amount, 0));
  const discount = r2(subtotal * num(opt.discount_pct) / 100 + num(opt.discount_cash));
  const afterDisc = r2(subtotal - discount);
  const charge = r2(afterDisc * num(opt.charge_pct) / 100);
  const gross = r2(afterDisc + charge);
  const vatable = subtotal ? r2(vatableLines * gross / subtotal) : 0;
  const rate = num(opt.vat_rate, 7);
  let vat = 0;
  let beforeVat = gross;
  let total = gross;
  if (opt.vat_type === "exclude") {
    vat = r2(vatable * rate / 100);
    total = r2(gross + vat);
  } else if (opt.vat_type === "include") {
    vat = r2(vatable * rate / (100 + rate));
    beforeVat = r2(gross - vat);
  }
  return { subtotal, discount_amt: discount, charge_amt: charge, before_vat: beforeVat, vat_amt: vat, total };
}

module.exports = { r2, r4, num, role, isManager, can, need, isTodayTH, getSettings, nextDocNo, resolveBranch, resolveSaleBranch, branchQty, setStockQty, consume, addLot, addMove, transfer, reverseMoves, billTotals, TH_OFFSET_MS };
