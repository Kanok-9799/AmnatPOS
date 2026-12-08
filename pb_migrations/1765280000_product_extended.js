/// <reference path="../pb_data/types.d.ts" />
// Data > Product Extended like SabuySoft: Product Group, Brand, Unit, Set Reorder Point.
// - groups and brands get a status (ยกเลิก) and Create/Update Officer + Time like SabuySoft
//   (ctime/utime are plain dates so imported SabuySoft times are kept; pb_hooks/audit.pb.js fills them)
// - product_alerts: reorder point per product per branch (Alert = จำนวนที่เตือน, Must Have = จำนวนที่ต้องมี);
//   the hook copies it to branch_stock.reorder_point and products.reorder_point, which reports already use
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const MANAGER = '@request.auth.role = "admin" || @request.auth.role = "manager"';
    const users = app.findCollectionByNameOrId("users");
    const audit = (c) => {
      c.fields.add(new RelationField({ name: "created_by", collectionId: users.id, maxSelect: 1 }));
      c.fields.add(new RelationField({ name: "updated_by", collectionId: users.id, maxSelect: 1 }));
      c.fields.add(new DateField({ name: "ctime" }));
      c.fields.add(new DateField({ name: "utime" }));
    };
    for (const name of ["product_groups", "brands"]) {
      const c = app.findCollectionByNameOrId(name);
      c.fields.add(new BoolField({ name: "active" }));
      audit(c);
      app.save(c);
      app.db().newQuery(`UPDATE ${name} SET active = 1, ctime = created, utime = updated`).execute();
    }

    // SabuySoft lets the unit page delete a unit name (products keep their unit text)
    const units = app.findCollectionByNameOrId("units");
    units.deleteRule = MANAGER;
    app.save(units);

    const pa = new Collection({
      type: "base",
      name: "product_alerts",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: MANAGER,
      updateRule: MANAGER,
      deleteRule: null, // SabuySoft marks cancel instead of deleting
      fields: [
        { type: "relation", name: "product", collectionId: app.findCollectionByNameOrId("products").id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "branch", collectionId: app.findCollectionByNameOrId("branches").id, maxSelect: 1, required: true },
        { type: "number", name: "alert_qty", min: 0 },
        { type: "number", name: "must_have_qty", min: 0 },
        { type: "bool", name: "cancelled" },
        { type: "relation", name: "created_by", collectionId: users.id, maxSelect: 1 },
        { type: "relation", name: "updated_by", collectionId: users.id, maxSelect: 1 },
        { type: "date", name: "ctime" },
        { type: "date", name: "utime" },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_product_alerts ON product_alerts (product, branch)", "CREATE INDEX idx_product_alerts_branch ON product_alerts (branch)"],
    });
    app.save(pa);

    // existing reorder points become alerts so nothing is lost
    app.db().newQuery(
      "INSERT INTO product_alerts (id, product, branch, alert_qty, must_have_qty, cancelled, created_by, updated_by, ctime, utime, created, updated) " +
        "SELECT 'pa' || substr(id, 3), product, branch, reorder_point, 0, 0, '', '', created, updated, created, updated FROM branch_stock WHERE reorder_point > 0"
    ).execute();
  },
  (app) => {
    try { app.delete(app.findCollectionByNameOrId("product_alerts")); } catch (e) {}
    const units = app.findCollectionByNameOrId("units");
    units.deleteRule = '@request.auth.role = "admin"';
    app.save(units);
    for (const name of ["product_groups", "brands"]) {
      const c = app.findCollectionByNameOrId(name);
      for (const f of ["active", "created_by", "updated_by", "ctime", "utime"]) c.fields.removeByName(f);
      app.save(c);
    }
  }
);
