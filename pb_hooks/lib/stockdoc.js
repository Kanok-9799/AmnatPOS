// Helpers for documents that move stock (Produce, Credit Note Supplier): undo a document's moves without ever
// refusing (a wrong document must always be fixable; owner rule), and warn before the stock goes below zero.
const pos = require(`${__hooks}/lib/pos.js`);

// Undo every stock move of a document once (the document is then set void or replaced).
// Goods that went out come back into their lot; goods that came in leave again (stock may go below zero).
function undoMoves(tx, refCollection, refId, types, userId, note) {
  // types: { back: move type for goods coming back in, out: move type for goods leaving again }
  const moves = tx.findRecordsByFilter("stock_moves", "ref_collection = {:c} && ref_id = {:id}", "created", 0, 0, { c: refCollection, id: refId });
  const touched = {};
  for (const m of moves) {
    const product = tx.findRecordById("products", m.getString("product"));
    const qty = m.getFloat("qty");
    const lotId = m.getString("lot");
    const branch = m.getString("branch");
    touched[product.id] = 1;
    if (qty < 0) {
      if (lotId) {
        const lot = tx.findRecordById("stock_lots", lotId);
        lot.set("qty_left", pos.r4(lot.getFloat("qty_left") - qty));
        tx.save(lot);
        const bal = pos.setStockQty(tx, product, -qty, branch);
        pos.addMove(tx, { product: product.id, branch, lot: lotId, type: types.back, qty: -qty, unit_cost: m.getFloat("unit_cost"), balance_after: bal, ref_collection: refCollection, ref_id: refId, doc_no: m.getString("doc_no"), user: userId, note });
      } else {
        pos.addLot(tx, product, -qty, m.getFloat("unit_cost"), { branch, source: "return", source_id: refId + "~undo", doc_no: m.getString("doc_no"), moveType: types.back, ref_collection: refCollection, user: userId, note });
      }
    } else if (qty > 0) {
      if (lotId) {
        const lot = tx.findRecordById("stock_lots", lotId);
        lot.set("qty_left", Math.max(0, pos.r4(lot.getFloat("qty_left") - qty)));
        tx.save(lot);
      }
      const bal = pos.setStockQty(tx, product, -qty, branch);
      pos.addMove(tx, { product: product.id, branch, lot: lotId, type: types.out, qty: -qty, unit_cost: m.getFloat("unit_cost"), balance_after: bal, ref_collection: refCollection, ref_id: refId, doc_no: m.getString("doc_no"), user: userId, note });
    }
  }
  return Object.keys(touched);
}

// Throws "NEGSTOCK ..." (the screen asks, then sends force) when a product's branch stock is below zero.
function checkNegative(tx, branch, productIds, force) {
  if (force) return;
  const neg = [];
  for (const id of productIds) {
    const q = pos.branchQty(tx, id, branch);
    if (q < -0.00001) neg.push(tx.findRecordById("products", id).getString("name") + " (" + q + ")");
  }
  if (neg.length) throw new BadRequestError("NEGSTOCK สต็อกจะติดลบ: " + neg.slice(0, 5).join(", ") + (neg.length > 5 ? " และอีก " + (neg.length - 5) + " รายการ" : ""));
}

// "5 กล่อง" -> factor of that unit (a unit the product no longer has: the fallback, e.g. the old document's)
function unitFactor(tx, product, unit, fallback) {
  if (!unit || unit === product.getString("unit")) return 1;
  const us = tx.findRecordsByFilter("product_units", "product = {:p} && name = {:n}", "", 1, 0, { p: product.id, n: unit });
  if (us.length) return us[0].getFloat("factor") || 1;
  if (fallback) return fallback;
  throw new BadRequestError("ไม่พบหน่วย " + unit + " ของสินค้า " + product.getString("name"));
}

module.exports = { undoMoves, checkNegative, unitFactor };
