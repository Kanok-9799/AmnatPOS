/// <reference path="../pb_data/types.d.ts" />
// New products get the next Product ID (legacy_pn, the ID column SabuySoft shows), and with
// "Auto Generate Code (Same as ID)" ticked the Product Code becomes that number.
onRecordCreateRequest((e) => {
  if (!e.record.getInt("legacy_pn")) {
    const row = new DynamicModel({ n: 0 });
    e.app.db().newQuery("SELECT IFNULL(MAX(legacy_pn),0) AS n FROM products").one(row);
    e.record.set("legacy_pn", row.n + 1);
  }
  const body = e.requestInfo().body || {};
  if (body.auto_code === true || body.auto_code === "true") e.record.set("code", String(e.record.getInt("legacy_pn")));
  e.next();
}, "products");
