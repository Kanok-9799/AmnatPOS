/// <reference path="../pb_data/types.d.ts" />
// Create Officer / Create Time / Update Officer / Update Time like SabuySoft.
// Staff cannot set these themselves; the importer (superuser) may send SabuySoft's own values.
// The collections list is repeated in each handler because PocketBase hooks cannot see top-level consts.

onRecordCreateRequest((e) => {
  const uid = e.auth && e.auth.collection().name === "users" ? e.auth.id : "";
  const now = new DateTime();
  if (uid) {
    e.record.set("created_by", uid);
    e.record.set("updated_by", uid);
    e.record.set("ctime", now);
    e.record.set("utime", now);
  } else {
    if (!e.record.getString("ctime")) e.record.set("ctime", now);
    if (!e.record.getString("utime")) e.record.set("utime", e.record.getString("ctime"));
  }
  e.next();
}, "product_groups", "brands", "product_alerts", "services", "suppliers", "customers", "supplier_contacts", "customer_contacts", "customer_addresses", "deliveries", "bfis");

onRecordUpdateRequest((e) => {
  const uid = e.auth && e.auth.collection().name === "users" ? e.auth.id : "";
  if (uid) {
    const o = e.record.original();
    e.record.set("created_by", o.getString("created_by"));
    e.record.set("ctime", o.getString("ctime"));
    e.record.set("updated_by", uid);
    e.record.set("utime", new DateTime());
  }
  e.next();
}, "product_groups", "brands", "product_alerts", "services", "suppliers", "customers", "supplier_contacts", "customer_contacts", "customer_addresses", "deliveries", "bfis");

// Set Reorder Point -> branch_stock.reorder_point (per branch) and products.reorder_point (all branches),
// which the stock page, the product picker and the reorder report read.
onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/lib/alerts.js`).sync(e.app, e.record);
  e.next();
}, "product_alerts");
onRecordAfterUpdateSuccess((e) => {
  require(`${__hooks}/lib/alerts.js`).sync(e.app, e.record);
  e.next();
}, "product_alerts");
