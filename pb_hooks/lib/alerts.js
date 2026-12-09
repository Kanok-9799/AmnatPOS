// Copy a product_alerts row to the stock tables (see audit.pb.js).
function sync(app, alert) {
  const productId = alert.getString("product");
  const branchId = alert.getString("branch");
  const point = alert.getBool("cancelled") ? 0 : alert.getFloat("alert_qty");
  const found = app.findRecordsByFilter("branch_stock", "product = {:p} && branch = {:b}", "", 1, 0, { p: productId, b: branchId });
  let bs = found[0];
  if (!bs) {
    if (!point) return syncProduct(app, productId);
    bs = new Record(app.findCollectionByNameOrId("branch_stock"));
    bs.set("product", productId);
    bs.set("branch", branchId);
    bs.set("qty", 0);
  }
  bs.set("reorder_point", point);
  app.save(bs); // not unsafeWithoutHooks: a new record gets its id from the hooks
  syncProduct(app, productId);
}

function syncProduct(app, productId) {
  const rows = app.findRecordsByFilter("product_alerts", "product = {:p} && cancelled = false", "", 0, 0, { p: productId });
  let total = 0;
  for (const r of rows) total += r.getFloat("alert_qty");
  const p = app.findRecordById("products", productId);
  if (p.getFloat("reorder_point") !== total) {
    p.set("reorder_point", total);
    app.unsafeWithoutHooks().save(p);
  }
}

module.exports = { sync };
