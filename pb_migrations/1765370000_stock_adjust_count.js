/// <reference path="../pb_data/types.d.ts" />
// Stock Adjustment (ปรับปรุงจำนวนสินค้าในคลังสินค้า) as a document with lines, and Inventory Count (ตรวจนับสินค้า)
// kept per branch until cleared, like SabuySoft. Also who first made a Produce document (Create Officer / Create Time).
// Written only by the server routes in pb_hooks/stockadjust.pb.js.
const ADMIN = '@request.auth.role = "admin"';
const P = (...keys) => "(" + [ADMIN, ...keys.map((k) => `@request.auth.perms.${k} = true`)].join(" || ") + ")";

const t = (name, extra) => Object.assign({ type: "text", name, max: 0 }, extra || {});
const n = (name) => ({ type: "number", name });
const int = (name) => ({ type: "number", name, onlyInt: true });
const d = (name) => ({ type: "date", name });
const sel = (name, values) => ({ type: "select", name, values, maxSelect: 1 });
const rel = (name, collectionId, extra) => Object.assign({ type: "relation", name, collectionId, maxSelect: 1, cascadeDelete: false }, extra || {});
const stamps = () => [
  { type: "autodate", name: "created", onCreate: true, onUpdate: false },
  { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
];
const NAMES = ["stock_adjust_items", "stock_adjusts", "stock_counts"];

migrate(
  (app) => {
    const id = (name) => app.findCollectionByNameOrId(name).id;
    const make = (name, fields, list, indexes) => {
      try { return app.findCollectionByNameOrId(name); } catch (_) {}
      const c = new Collection({ type: "base", name, fields: fields.concat(stamps()), indexes: indexes || [], listRule: list, viewRule: list, createRule: null, updateRule: null, deleteRule: null });
      app.save(c);
      return c;
    };
    const products = id("products"), branches = id("branches"), users = id("users");
    const view = P("StockAdjustment", "StockAdjustmentDetail");
    const adj = make("stock_adjusts", [
      int("legacy_id"), rel("branch", branches), t("doc_no", { max: 40 }), d("date"), rel("user", users), rel("created_by", users), d("first_at"),
      n("qty_up"), n("value_up"), n("qty_down"), n("value_down"), int("edit_count"), sel("status", ["active", "void", "replaced"]), t("comment", { max: 1000 }),
    ], view, ["CREATE INDEX idx_stock_adjusts_date ON stock_adjusts (date)"]);
    make("stock_adjust_items", [
      rel("adjust", adj.id, { required: true, cascadeDelete: true }), int("line"), rel("product", products, { required: true }), t("name", { max: 300 }),
      t("unit", { max: 40 }), n("factor"), n("stock_qty"), n("counted"), n("delta"), n("base_delta"), n("unit_cost"), n("value"), t("comment", { max: 500 }),
    ], view, ["CREATE INDEX idx_stock_adjust_items_adj ON stock_adjust_items (adjust)"]);
    make("stock_counts", [rel("branch", branches, { required: true }), rel("product", products, { required: true }), n("qty"), rel("user", users)],
      P("InventoryCount", "StockAdjustment"), ["CREATE UNIQUE INDEX idx_stock_counts_bp ON stock_counts (branch, product)"]);

    const pr = app.findCollectionByNameOrId("produces");
    if (!pr.fields.getByName("created_by")) {
      pr.fields.add(new RelationField({ name: "created_by", collectionId: users, maxSelect: 1 }));
      pr.fields.add(new DateField({ name: "first_at" }));
      app.save(pr);
    }
  },
  (app) => {
    for (const name of NAMES) {
      try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
    }
  }
);
