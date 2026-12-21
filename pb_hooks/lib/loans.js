// Loan helpers, loaded with require() inside the loan routes.
function openQty(it) {
  return Math.round((it.getFloat("qty") - it.getFloat("qty_returned") - it.getFloat("qty_settled")) * 10000) / 10000;
}

// recompute the loan's open cost and close it when nothing is left out
function refresh(app, loan) {
  let open = 0;
  let left = 0;
  for (const it of app.findRecordsByFilter("loan_items", "loan = {:l}", "", 0, 0, { l: loan.id })) {
    const q = openQty(it);
    left += q;
    open += q * it.getFloat("unit_cost");
  }
  loan.set("cost_open", Math.round(open * 100) / 100);
  if (left <= 0.00001) loan.set("status", "closed");
  app.save(loan);
}

module.exports = { openQty, refresh };
