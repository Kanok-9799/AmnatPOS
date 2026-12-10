/// <reference path="../pb_data/types.d.ts" />
// Open / Close Working Time and Working Time View like the SabuySoft manual:
// เงินทอนเริ่มต้นที่ควรมี (what the last shift left in the drawer), ยอดส่งเงิน + เงินคงเหลือในลิ้นชัก at close,
// and the shift's sales split by how they were paid.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("shifts");
    for (const n of ["expected_open", "send_cash", "remain_cash", "sales_total", "card_total", "transfer_total", "cheque_total", "credit_total"]) c.fields.add(new NumberField({ name: n }));
    c.fields.add(new RelationField({ name: "closed_by", collectionId: app.findCollectionByNameOrId("users").id, maxSelect: 1 }));
    app.save(c);
    app.db().newQuery("UPDATE shifts SET remain_cash = counted_cash, closed_by = user WHERE status = 'closed'").execute();
  },
  (app) => {
    const c = app.findCollectionByNameOrId("shifts");
    for (const n of ["expected_open", "send_cash", "remain_cash", "sales_total", "card_total", "transfer_total", "cheque_total", "credit_total", "closed_by"]) c.fields.removeByName(n);
    app.save(c);
  }
);
