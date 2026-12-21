/// <reference path="../pb_data/types.d.ts" />
// Sell screen tabs Detail 2 (customer details printed on this bill) and Detail 3 (delivery).
// Stored on the bill so a walk-in customer can get a full tax invoice without a customer record.
const FIELDS = [
  ["bill_tax_id", 20], ["bill_rd_branch", 100], ["bill_address", 1000], ["bill_tel", 100],
  ["ship_address", 1000], ["ship_contact", 200], ["ship_tel", 100], ["ship_note", 1000],
];
migrate(
  (app) => {
    const sales = app.findCollectionByNameOrId("sales");
    for (const [name, max] of FIELDS) sales.fields.add(new TextField({ name, max }));
    sales.fields.add(new DateField({ name: "ship_date" }));
    app.save(sales);
  },
  (app) => {
    const sales = app.findCollectionByNameOrId("sales");
    for (const [name] of FIELDS) sales.fields.removeByName(name);
    sales.fields.removeByName("ship_date");
    app.save(sales);
  }
);
