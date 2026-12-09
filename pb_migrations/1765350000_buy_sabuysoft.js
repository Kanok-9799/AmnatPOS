/// <reference path="../pb_data/types.d.ts" />
// Buy screens like SabuySoft: edit count, Approve (✓), Pay / Cancel Pay details, and the hidden cost / hidden
// discount ([F11] ต้นทุนแฝง, [F10] ส่วนลดแฝง) that are spread over the items' cost but are not on the supplier's bill.
const FIELDS = [
  () => new NumberField({ name: "edit_count", onlyInt: true, min: 0 }),
  () => new BoolField({ name: "approved" }),
  () => new TextField({ name: "approved_by", max: 100 }),
  () => new TextField({ name: "pay_method", max: 20 }),
  () => new DateField({ name: "pay_date" }),
  () => new TextField({ name: "pay_note", max: 500 }),
  () => new NumberField({ name: "hidden_cost" }),
  () => new NumberField({ name: "hidden_disc" }),
  () => new TextField({ name: "hidden_mode", max: 10 }), // "price" (เฉลี่ยตามราคา) or "qty" (เฉลี่ยตามจำนวน)
];
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("purchases");
    for (const f of FIELDS) {
      const field = f();
      if (!c.fields.getByName(field.name)) c.fields.add(field);
    }
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("purchases");
    for (const f of FIELDS) c.fields.removeByName(f().name);
    app.save(c);
  }
);
