/// <reference path="../pb_data/types.d.ts" />
// Add new Customer like SabuySoft: Delivery, Birthday, Level (ระดับสมาชิก) + Member Expire, Limit Credit Money on/off, Employee.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("customers");
    const add = (f) => { if (!c.fields.getByName(f.name)) c.fields.add(f); };
    add(new TextField({ name: "delivery", max: 200 }));
    add(new DateField({ name: "birthday" }));
    add(new TextField({ name: "member_level", max: 100 }));
    add(new DateField({ name: "member_expire" }));
    add(new BoolField({ name: "limit_credit" }));
    add(new BoolField({ name: "employee" }));
    app.save(c);
    // customers that already have a credit limit keep it switched on
    app.db().newQuery("UPDATE customers SET limit_credit = 1 WHERE credit_limit > 0").execute();
  },
  (app) => {
    const c = app.findCollectionByNameOrId("customers");
    for (const n of ["delivery", "birthday", "member_level", "member_expire", "limit_credit", "employee"]) c.fields.removeByName(n);
    app.save(c);
  }
);
