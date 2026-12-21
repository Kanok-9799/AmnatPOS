/// <reference path="../pb_data/types.d.ts" />
// Fields of SabuySoft's Product screen that AmnatPOS did not have yet:
// - quantity from which price 2..5 apply (NumPrice2..5), on products and on each extra unit
// - storage location (Location ที่เก็บ)
// - extra unit: middle unit (หน่วยกลาง) and how many per big unit, "ใช้บ่อย" (default unit)
// - join barcodes (บาร์โค้ดร่วม): more barcodes that scan as the same product
migrate(
  (app) => {
    const products = app.findCollectionByNameOrId("products");
    for (const n of [2, 3, 4, 5]) products.fields.add(new NumberField({ name: "num_price" + n, min: 0 }));
    products.fields.add(new TextField({ name: "location", max: 100 }));
    app.save(products);

    const pu = app.findCollectionByNameOrId("product_units");
    for (const n of [2, 3, 4, 5]) pu.fields.add(new NumberField({ name: "num_price" + n, min: 0 }));
    pu.fields.add(new TextField({ name: "m_unit", max: 40 }));
    pu.fields.add(new NumberField({ name: "m_per_l", min: 0 }));
    pu.fields.add(new BoolField({ name: "use_default" }));
    app.save(pu);

    const jb = new Collection({
      type: "base",
      name: "join_barcodes",
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin' || @request.auth.role = 'manager'",
      updateRule: "@request.auth.role = 'admin' || @request.auth.role = 'manager'",
      deleteRule: "@request.auth.role = 'admin' || @request.auth.role = 'manager'",
      fields: [
        { name: "product", type: "relation", collectionId: products.id, required: true, cascadeDelete: true, maxSelect: 1 },
        { name: "barcode", type: "text", required: true, max: 100 },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_join_barcodes_barcode ON join_barcodes (barcode)", "CREATE INDEX idx_join_barcodes_product ON join_barcodes (product)"],
    });
    app.save(jb);
  },
  (app) => {
    try { app.delete(app.findCollectionByNameOrId("join_barcodes")); } catch (e) {}
    const products = app.findCollectionByNameOrId("products");
    for (const n of [2, 3, 4, 5]) products.fields.removeByName("num_price" + n);
    products.fields.removeByName("location");
    app.save(products);
    const pu = app.findCollectionByNameOrId("product_units");
    for (const n of [2, 3, 4, 5]) pu.fields.removeByName("num_price" + n);
    for (const f of ["m_unit", "m_per_l", "use_default"]) pu.fields.removeByName(f);
    app.save(pu);
  }
);
