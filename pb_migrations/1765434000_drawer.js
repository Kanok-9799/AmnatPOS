/// <reference path="../pb_data/types.d.ts" />
// Drawer (ลิ้นชักเก็บเงิน) like the SabuySoft manual: each cash move says what kind it is
// (Open 1 money without a bill with received/price/change, Open 2 in, Open 3 out, Open 4 exchange,
// money received on bills, cash refunds of credit notes).
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("cash_moves");
    c.fields.add(new SelectField({ name: "kind", values: ["in", "out", "nobill", "exchange", "receive", "refund"], maxSelect: 1 }));
    for (const n of ["received", "price", "change"]) c.fields.add(new NumberField({ name: n }));
    app.save(c);
    const db = app.db();
    db.newQuery("UPDATE cash_moves SET kind = type WHERE kind = '' OR kind IS NULL").execute();
    db.newQuery("UPDATE cash_moves SET kind = 'receive' WHERE note LIKE 'รับเงินบิล%' OR note LIKE 'ยกเลิกรับเงินบิล%'").execute();
    db.newQuery("UPDATE cash_moves SET kind = 'refund' WHERE note LIKE 'คืนเงินลดหนี้%' OR note LIKE 'แก้ไขใบลดหนี้%' OR note LIKE 'ยกเลิกใบลดหนี้%'").execute();
  },
  (app) => {
    const c = app.findCollectionByNameOrId("cash_moves");
    for (const n of ["kind", "received", "price", "change"]) c.fields.removeByName(n);
    app.save(c);
  }
);
