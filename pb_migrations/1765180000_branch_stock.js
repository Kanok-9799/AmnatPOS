/// <reference path="../pb_data/types.d.ts" />
// Stock per branch + transfers between branches.
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const branches = app.findCollectionByNameOrId("branches");
    const products = app.findCollectionByNameOrId("products");

    const bs = new Collection({
      type: "base",
      name: "branch_stock",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: null,
      updateRule: '@request.auth.role = "admin" || @request.auth.role = "manager"', // reorder point only (see hook)
      deleteRule: null,
      fields: [
        { type: "relation", name: "product", collectionId: products.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "branch", collectionId: branches.id, maxSelect: 1, required: true, cascadeDelete: false },
        { type: "number", name: "qty" },
        { type: "number", name: "reorder_point", min: 0 },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_branch_stock ON branch_stock (product, branch)", "CREATE INDEX idx_branch_stock_branch ON branch_stock (branch, qty)"],
    });
    app.save(bs);

    const moves = app.findCollectionByNameOrId("stock_moves");
    const type = moves.fields.getByName("type");
    type.values = [...type.values, "transfer_in", "transfer_out"];
    app.save(moves);

    const lots = app.findCollectionByNameOrId("stock_lots");
    const src = lots.fields.getByName("source");
    src.values = [...src.values, "transfer"];
    app.save(lots);

    // backfill: rows without a branch belong to the first branch;
    // each product's stock goes to the branch of its latest stock move
    const first = app.findRecordsByFilter("branches", "id != ''", "created", 1, 0);
    if (first.length) {
      const b = first[0].id;
      for (const t of ["stock_lots", "stock_moves", "sales", "purchases"]) {
        app.db().newQuery(`UPDATE ${t} SET branch = {:b} WHERE branch = '' OR branch IS NULL`).bind({ b }).execute();
      }
      app.db().newQuery("UPDATE users SET branch = {:b} WHERE branch = '' OR branch IS NULL").bind({ b }).execute();
      app
        .db()
        .newQuery(
          // same ids as tools/import_sabuysoft.py so a re-import updates these rows
          "INSERT INTO branch_stock (id, product, branch, qty, reorder_point, created, updated) " +
            "SELECT CASE WHEN p.legacy_pn > 0 THEN 'bs' || printf('%013d', p.legacy_pn) ELSE lower(hex(randomblob(7))) || 'x' END, p.id, COALESCE((SELECT m.branch FROM stock_moves m WHERE m.product = p.id AND m.branch != '' ORDER BY m.created DESC LIMIT 1), {:b}), p.stock_qty, p.reorder_point, strftime('%Y-%m-%d %H:%M:%fZ'), strftime('%Y-%m-%d %H:%M:%fZ') FROM products p WHERE p.stock_qty != 0 OR p.reorder_point > 0"
        )
        .bind({ b })
        .execute();
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId("branch_stock"));
    } catch (e) {}
  }
);
