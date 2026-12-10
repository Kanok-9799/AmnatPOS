// Helpers for the sell-side documents (pb_hooks/sellside.pb.js).
const pos = require(`${__hooks}/lib/pos.js`);

// Cash in or out of the drawer of the person's open shift (Receive, cash refund of a credit note).
// Nothing happens when the person has no open shift: the money is then outside the drawer count.
function cashMove(tx, userId, type, amount, note, kind) {
  const amt = pos.r2(amount);
  if (amt <= 0) return;
  const open = tx.findRecordsByFilter("shifts", "user = {:u} && status = 'open'", "", 1, 0, { u: userId });
  if (!open.length) return;
  const m = new Record(tx.findCollectionByNameOrId("cash_moves"));
  m.load({ shift: open[0].id, type: type === "out" ? "out" : "in", amount: amt, note: String(note || "").slice(0, 300), user: userId, kind: kind || (type === "out" ? "out" : "in") });
  tx.save(m);
}

module.exports = { cashMove };
