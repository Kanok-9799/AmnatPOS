/// <reference path="../pb_data/types.d.ts" />
// Data > Domestic Delivery (การขนส่ง) and Data > Money System > BFI (สถาบันการเงิน) like the SabuySoft manual:
// ID, name, comment (หมายเหตุ), status, Create/Update Officer + Time. Deliveries start from the customers' own Delivery text.
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const MANAGER = '@request.auth.role = "admin" || @request.auth.role = "manager"';
    const users = app.findCollectionByNameOrId("users");
    for (const name of ["deliveries", "bfis"]) {
      app.save(new Collection({
        type: "base",
        name,
        listRule: AUTH,
        viewRule: AUTH,
        createRule: MANAGER,
        updateRule: MANAGER,
        deleteRule: null, // SabuySoft marks cancel instead of deleting
        fields: [
          { type: "number", name: "legacy_id" },
          { type: "text", name: "name", required: true, max: 200 },
          { type: "text", name: "comment", max: 1000 },
          { type: "bool", name: "active" },
          { type: "relation", name: "created_by", collectionId: users.id, maxSelect: 1 },
          { type: "relation", name: "updated_by", collectionId: users.id, maxSelect: 1 },
          { type: "date", name: "ctime" },
          { type: "date", name: "utime" },
          { type: "autodate", name: "created", onCreate: true, onUpdate: false },
          { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
        ],
      }));
    }
    const rows = arrayOf(new DynamicModel({ d: "" }));
    app.db().newQuery("SELECT DISTINCT TRIM(delivery) AS d FROM customers WHERE TRIM(IFNULL(delivery,'')) != '' ORDER BY d").all(rows);
    const c = app.findCollectionByNameOrId("deliveries");
    rows.forEach((r, i) => {
      const rec = new Record(c);
      rec.set("legacy_id", i + 1);
      rec.set("name", r.d);
      rec.set("active", true);
      rec.set("ctime", new DateTime());
      rec.set("utime", new DateTime());
      app.save(rec);
    });
  },
  (app) => {
    for (const name of ["deliveries", "bfis"]) {
      try { app.delete(app.findCollectionByNameOrId(name)); } catch (e) {}
    }
  }
);
