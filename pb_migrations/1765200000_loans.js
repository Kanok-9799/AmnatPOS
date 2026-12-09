/// <reference path="../pb_data/types.d.ts" />
// Borrowing goods between shops / branches (ยืมสินค้า).
// Lending moves stock from the lender to the borrower at lot cost; returns move it back.
// What is not returned can be closed (settled) with a note, e.g. billed between the shops.
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const branches = app.findCollectionByNameOrId("branches");
    const products = app.findCollectionByNameOrId("products");
    const users = app.findCollectionByNameOrId("users");
    const stamps = [
      { type: "autodate", name: "created", onCreate: true, onUpdate: false },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ];
    const loans = new Collection({
      type: "base",
      name: "loans",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: "text", name: "doc_no", required: true, max: 40 },
        { type: "date", name: "date" },
        { type: "relation", name: "from_branch", collectionId: branches.id, maxSelect: 1, required: true },
        { type: "relation", name: "to_branch", collectionId: branches.id, maxSelect: 1, required: true },
        { type: "relation", name: "user", collectionId: users.id, maxSelect: 1 },
        { type: "text", name: "borrower_name", max: 200 },
        { type: "date", name: "due_date" },
        { type: "select", name: "status", values: ["open", "closed", "void"], maxSelect: 1 },
        { type: "number", name: "cost_total" },
        { type: "number", name: "cost_open" },
        { type: "text", name: "note", max: 1000 },
        ...stamps,
      ],
      indexes: ["CREATE INDEX idx_loans_status ON loans (status, date)", "CREATE INDEX idx_loans_doc ON loans (doc_no)"],
    });
    app.save(loans);
    const items = new Collection({
      type: "base",
      name: "loan_items",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: "relation", name: "loan", collectionId: loans.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "product", collectionId: products.id, maxSelect: 1, required: true },
        { type: "text", name: "name", max: 300 },
        { type: "text", name: "unit", max: 40 },
        { type: "number", name: "qty" }, // smallest unit
        { type: "number", name: "qty_returned" },
        { type: "number", name: "qty_settled" },
        { type: "number", name: "unit_cost" }, // average lot cost of the lent qty
        ...stamps,
      ],
      indexes: ["CREATE INDEX idx_loan_items_loan ON loan_items (loan)", "CREATE INDEX idx_loan_items_product ON loan_items (product)"],
    });
    app.save(items);

    const moves = app.findCollectionByNameOrId("stock_moves");
    const type = moves.fields.getByName("type");
    type.values = [...type.values, "loan_out", "loan_in", "loan_back_out", "loan_back_in"];
    app.save(moves);
    const lots = app.findCollectionByNameOrId("stock_lots");
    const src = lots.fields.getByName("source");
    src.values = [...src.values, "loan"];
    app.save(lots);
  },
  (app) => {
    for (const n of ["loan_items", "loans"]) {
      try {
        app.delete(app.findCollectionByNameOrId(n));
      } catch (e) {}
    }
  }
);
