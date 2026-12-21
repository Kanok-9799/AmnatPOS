/// <reference path="../pb_data/types.d.ts" />
// Service (บริการ), Supplier (เจ้าหนี้) and Customer (ลูกค้า) windows like SabuySoft:
// - services: SabuySoft's list of service lines (ค่าขนส่ง, ค่ารถ ...) with prices 1-5 and a product group
// - suppliers / customers: Create/Update Officer + Time, advance CN (เงินที่ชำระล่วงหน้า), supplier PO limit and currency
// - more contact names (ชื่อผู้ติดต่อเพิ่มเติม) for suppliers and customers
// - shipping addresses get "ใช้บ่อย" (default), a status and officer/time
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const MANAGER = '@request.auth.role = "admin" || @request.auth.role = "manager"';
    const users = app.findCollectionByNameOrId("users");
    const auditFields = () => [
      { type: "relation", name: "created_by", collectionId: users.id, maxSelect: 1 },
      { type: "relation", name: "updated_by", collectionId: users.id, maxSelect: 1 },
      { type: "date", name: "ctime" },
      { type: "date", name: "utime" },
      { type: "autodate", name: "created", onCreate: true, onUpdate: false },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ];
    const addAudit = (c) => {
      c.fields.add(new RelationField({ name: "created_by", collectionId: users.id, maxSelect: 1 }));
      c.fields.add(new RelationField({ name: "updated_by", collectionId: users.id, maxSelect: 1 }));
      c.fields.add(new DateField({ name: "ctime" }));
      c.fields.add(new DateField({ name: "utime" }));
    };

    app.save(new Collection({
      type: "base",
      name: "services",
      listRule: AUTH, viewRule: AUTH, createRule: MANAGER, updateRule: MANAGER, deleteRule: null,
      fields: [
        { type: "number", name: "legacy_id", onlyInt: true },
        { type: "text", name: "name", required: true, max: 300 },
        ...[1, 2, 3, 4, 5].map((n) => ({ type: "number", name: "price" + n })),
        { type: "relation", name: "group", collectionId: app.findCollectionByNameOrId("product_groups").id, maxSelect: 1 },
        { type: "bool", name: "hot" },
        { type: "bool", name: "active" },
        ...auditFields(),
      ],
      indexes: ["CREATE INDEX idx_services_name ON services (name)"],
    }));

    const suppliers = app.findCollectionByNameOrId("suppliers");
    suppliers.fields.add(new NumberField({ name: "po_limit", min: 0 })); // วงเงินสั่งซื้อ
    suppliers.fields.add(new NumberField({ name: "advance_cn" })); // เงินที่ชำระล่วงหน้า
    suppliers.fields.add(new TextField({ name: "currency", max: 40 })); // สกุลเงิน
    addAudit(suppliers);
    app.save(suppliers);

    const customers = app.findCollectionByNameOrId("customers");
    customers.fields.add(new NumberField({ name: "advance_cn" }));
    addAudit(customers);
    app.save(customers);

    const addr = app.findCollectionByNameOrId("customer_addresses");
    addr.fields.add(new NumberField({ name: "legacy_id", onlyInt: true }));
    addr.fields.add(new BoolField({ name: "use_default" }));
    addr.fields.add(new BoolField({ name: "active" }));
    addAudit(addr);
    app.save(addr);

    for (const [name, parent] of [["supplier_contacts", suppliers], ["customer_contacts", customers]]) {
      app.save(new Collection({
        type: "base",
        name,
        listRule: AUTH, viewRule: AUTH, createRule: MANAGER, updateRule: MANAGER, deleteRule: null,
        fields: [
          { type: "relation", name: parent.name === "suppliers" ? "supplier" : "customer", collectionId: parent.id, maxSelect: 1, required: true, cascadeDelete: true },
          { type: "number", name: "legacy_id", onlyInt: true },
          { type: "text", name: "name", required: true, max: 200 },
          { type: "bool", name: "active" },
          ...auditFields(),
        ],
        indexes: [`CREATE INDEX idx_${name}_parent ON ${name} (${parent.name === "suppliers" ? "supplier" : "customer"})`],
      }));
    }

    const q = (sql) => app.db().newQuery(sql).execute();
    q("UPDATE suppliers SET ctime = created, utime = updated, currency = 'บาท'");
    q("UPDATE customers SET ctime = created, utime = updated");
    q("UPDATE customer_addresses SET ctime = created, utime = updated, active = 1");
  },
  (app) => {
    for (const n of ["services", "supplier_contacts", "customer_contacts"]) {
      try { app.delete(app.findCollectionByNameOrId(n)); } catch (e) {}
    }
    const drop = (name, fields) => {
      const c = app.findCollectionByNameOrId(name);
      for (const f of fields) c.fields.removeByName(f);
      app.save(c);
    };
    const audit = ["created_by", "updated_by", "ctime", "utime"];
    drop("suppliers", ["po_limit", "advance_cn", "currency", ...audit]);
    drop("customers", ["advance_cn", ...audit]);
    drop("customer_addresses", ["legacy_id", "use_default", "active", ...audit]);
  }
);
