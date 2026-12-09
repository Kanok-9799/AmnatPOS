/// <reference path="../pb_data/types.d.ts" />
// Produce (ผลิตสินค้า) with each product's raw-material recipe, and Credit Note Supplier (ลดหนี้, คืนสินค้า [ผู้จำหน่าย]),
// like SabuySoft. Documents are written only by the server routes (pb_hooks/produce.pb.js, cn-supplier.pb.js).
const ADMIN = '@request.auth.role = "admin"';
const P = (...keys) => "(" + [ADMIN, ...keys.map((k) => `@request.auth.perms.${k} = true`)].join(" || ") + ")";
const AUTH = '@request.auth.id != ""';

const t = (name, extra) => Object.assign({ type: "text", name, max: 0 }, extra || {});
const n = (name) => ({ type: "number", name });
const int = (name) => ({ type: "number", name, onlyInt: true });
const b = (name) => ({ type: "bool", name });
const d = (name) => ({ type: "date", name });
const sel = (name, values) => ({ type: "select", name, values, maxSelect: 1 });
const rel = (name, collectionId, extra) => Object.assign({ type: "relation", name, collectionId, maxSelect: 1, cascadeDelete: false }, extra || {});
const stamps = () => [
  { type: "autodate", name: "created", onCreate: true, onUpdate: false },
  { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
];
const NAMES = ["product_materials", "produce_items", "produce_materials", "produces", "supplier_cn_uses", "supplier_cn_items", "supplier_cns"];

migrate(
  (app) => {
    const id = (name) => app.findCollectionByNameOrId(name).id;
    const make = (name, fields, list, indexes, write) => {
      try { return app.findCollectionByNameOrId(name); } catch (_) {}
      const c = new Collection({ type: "base", name, fields: fields.concat(stamps()), indexes: indexes || [], listRule: list, viewRule: list, createRule: write || null, updateRule: write || null, deleteRule: write || null });
      app.save(c);
      return c;
    };
    const products = id("products"), branches = id("branches"), users = id("users"), suppliers = id("suppliers"), purchases = id("purchases"), purchaseItems = id("purchase_items");

    // recipe: raw materials for 1 smallest unit of the finished product, qty in the material's smallest unit
    make("product_materials", [rel("product", products, { required: true }), int("line"), rel("material", products, { required: true }), n("qty")], AUTH,
      ["CREATE INDEX idx_pmat_product ON product_materials (product)"], P("Produce", "EditProduct"));

    const produces = make("produces", [int("legacy_id"), rel("branch", branches), t("doc_no", { max: 40 }), d("date"), rel("user", users), n("cost_total"), int("edit_count"), sel("status", ["active", "void", "replaced"]), t("comment", { max: 1000 })],
      P("Produce", "ProduceView"), ["CREATE INDEX idx_produces_date ON produces (date)"]);
    make("produce_items", [rel("produce", produces.id, { required: true, cascadeDelete: true }), int("line"), rel("product", products, { required: true }), t("name", { max: 300 }), t("unit", { max: 40 }), n("factor"), n("qty"), n("base_qty"), n("unit_cost"), n("cost")],
      P("Produce", "ProduceView"), ["CREATE INDEX idx_produce_items_produce ON produce_items (produce)"]);
    make("produce_materials", [rel("produce", produces.id, { required: true, cascadeDelete: true }), int("line"), rel("product", products, { required: true }), rel("material", products, { required: true }), t("name", { max: 300 }), n("per_unit"), n("qty"), n("cost")],
      P("Produce", "ProduceView"), ["CREATE INDEX idx_produce_mat_produce ON produce_materials (produce)"]);

    const cns = make("supplier_cns", [
      int("legacy_id"), rel("branch", branches), t("doc_no", { max: 40 }), t("supplier_doc_no", { max: 60 }), d("date"), rel("supplier", suppliers), rel("user", users),
      rel("purchase", purchases), b("no_refer"),
      sel("cn_type", ["return", "discount", "other"]), sel("return_type", ["deduct", "cash", "transfer"]),
      sel("vat_type", ["exclude", "include", "none"]), n("vat_rate"),
      n("orig_value"), n("correct_value"), n("diff"), n("vat_amt"), n("total"),
      n("received_amt"), n("used_amt"), b("approved"), t("approved_by", { max: 100 }), int("edit_count"),
      sel("status", ["active", "void", "replaced"]), t("comment", { max: 1000 }),
    ], P("CNSupplier", "CNSupplierNoRefer", "CNSupplierDetail"), ["CREATE INDEX idx_scn_date ON supplier_cns (date)", "CREATE INDEX idx_scn_supplier ON supplier_cns (supplier)"]);
    make("supplier_cn_items", [rel("cn", cns.id, { required: true, cascadeDelete: true }), int("line"), rel("product", products, { required: true }), rel("purchase_item", purchaseItems),
      t("name", { max: 300 }), t("unit", { max: 40 }), n("factor"), n("qty"), n("base_qty"), n("price"), n("amount"), n("unit_cost")],
      P("CNSupplier", "CNSupplierNoRefer", "CNSupplierDetail"), ["CREATE INDEX idx_scn_items_cn ON supplier_cn_items (cn)", "CREATE INDEX idx_scn_items_pi ON supplier_cn_items (purchase_item)"]);
    // a credit note's money used to pay a buy bill (Credit Use)
    make("supplier_cn_uses", [rel("cn", cns.id, { required: true, cascadeDelete: true }), rel("purchase", purchases, { required: true }), n("amount"), rel("user", users), b("void")],
      P("CNSupplier", "CNSupplierNoRefer", "CNSupplierDetail", "BuyDetail"), ["CREATE INDEX idx_scn_uses_cn ON supplier_cn_uses (cn)", "CREATE INDEX idx_scn_uses_pu ON supplier_cn_uses (purchase)"]);
  },
  (app) => {
    for (const name of NAMES) {
      try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
    }
  }
);
