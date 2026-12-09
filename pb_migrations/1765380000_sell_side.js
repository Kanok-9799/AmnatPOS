/// <reference path="../pb_data/types.d.ts" />
// Sell side like SabuySoft: approve (✔) and receive money (Receive / เก็บเงิน) on sale bills, quotation fields
// (contact, price valid days), Credit Note Customer (ลดหนี้, รับคืน [ลูกค้า]) and Sell Billing Note (วางบิล).
// Documents are written only by the server routes (pb_hooks/sellside.pb.js).
const ADMIN = '@request.auth.role = "admin"';
const P = (...keys) => "(" + [ADMIN, ...keys.map((k) => `@request.auth.perms.${k} = true`)].join(" || ") + ")";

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
const NAMES = ["billing_note_items", "billing_notes", "customer_cn_uses", "customer_cn_items", "customer_cns"];
const SALE_FIELDS = ["approved", "approved_by", "recv_method", "recv_date", "recv_note", "quote_days", "contact_name"];

migrate(
  (app) => {
    const id = (name) => app.findCollectionByNameOrId(name).id;
    const make = (name, fields, list, indexes) => {
      try { return app.findCollectionByNameOrId(name); } catch (_) {}
      const c = new Collection({ type: "base", name, fields: fields.concat(stamps()), indexes: indexes || [], listRule: list, viewRule: list, createRule: null, updateRule: null, deleteRule: null });
      app.save(c);
      return c;
    };
    const products = id("products"), branches = id("branches"), users = id("users"), customers = id("customers"), sales = id("sales"), saleItems = id("sale_items");

    const s = app.findCollectionByNameOrId("sales");
    if (!s.fields.getByName("approved")) {
      s.fields.add(new BoolField({ name: "approved" }));
      s.fields.add(new TextField({ name: "approved_by", max: 100 }));
      s.fields.add(new TextField({ name: "recv_method", max: 20 }));
      s.fields.add(new DateField({ name: "recv_date" }));
      s.fields.add(new TextField({ name: "recv_note", max: 500 }));
      s.fields.add(new NumberField({ name: "quote_days", onlyInt: true }));
      s.fields.add(new TextField({ name: "contact_name", max: 200 }));
      app.save(s);
    }

    const view = P("CNCustomer", "CNCustomerDetail", "SellDetail");
    const cns = make("customer_cns", [
      int("legacy_id"), rel("branch", branches), t("doc_no", { max: 40 }), t("bill_no", { max: 60 }), d("date"), rel("customer", customers), t("customer_name", { max: 300 }),
      rel("user", users), rel("created_by", users), d("first_at"), rel("sale", sales), b("no_refer"),
      sel("cn_type", ["return", "discount", "other"]), sel("return_type", ["deduct", "cash", "transfer"]),
      sel("vat_type", ["exclude", "include", "none"]), n("vat_rate"),
      n("orig_value"), n("correct_value"), n("diff"), n("vat_amt"), n("total"),
      n("refund_amt"), n("used_amt"), b("approved"), t("approved_by", { max: 100 }), int("edit_count"),
      sel("status", ["active", "void", "replaced"]), t("comment", { max: 1000 }),
    ], view, ["CREATE INDEX idx_ccn_date ON customer_cns (date)", "CREATE INDEX idx_ccn_customer ON customer_cns (customer)", "CREATE INDEX idx_ccn_sale ON customer_cns (sale)"]);
    make("customer_cn_items", [rel("cn", cns.id, { required: true, cascadeDelete: true }), int("line"), rel("product", products, { required: true }), rel("sale_item", saleItems),
      t("name", { max: 300 }), t("unit", { max: 40 }), n("factor"), n("qty"), n("base_qty"), n("price"), n("amount"), n("unit_cost")],
      view, ["CREATE INDEX idx_ccn_items_cn ON customer_cn_items (cn)", "CREATE INDEX idx_ccn_items_si ON customer_cn_items (sale_item)"]);
    // a customer credit note's money used to pay a sale bill (Credit Use, at Receive)
    make("customer_cn_uses", [rel("cn", cns.id, { required: true }), rel("sale", sales, { required: true }), n("amount"), rel("user", users), b("void")],
      view, ["CREATE INDEX idx_ccn_uses_cn ON customer_cn_uses (cn)", "CREATE INDEX idx_ccn_uses_sale ON customer_cn_uses (sale)"]);

    const bview = P("SellBillNote", "SellBillNoteDetail");
    const notes = make("billing_notes", [
      int("legacy_id"), rel("branch", branches), rel("company", branches), t("doc_no", { max: 40 }), t("bill_no", { max: 60 }), d("date"),
      rel("customer", customers), t("customer_name", { max: 300 }), rel("user", users), rel("created_by", users), d("first_at"),
      n("total_amt"), n("total_left"), int("edit_count"), sel("status", ["active", "void", "replaced"]), t("comment", { max: 1000 }),
    ], bview, ["CREATE INDEX idx_bn_date ON billing_notes (date)", "CREATE INDEX idx_bn_customer ON billing_notes (customer)"]);
    make("billing_note_items", [
      rel("note", notes.id, { required: true, cascadeDelete: true }), int("line"), sel("kind", ["sale", "cn"]), rel("sale", sales), rel("cn", cns.id), rel("company", branches),
      t("doc_no", { max: 40 }), t("inv_no", { max: 60 }), t("po_no", { max: 60 }), d("date"), int("credit_days"), d("due_date"), n("amount"), n("paid"), n("left"),
    ], bview, ["CREATE INDEX idx_bni_note ON billing_note_items (note)", "CREATE INDEX idx_bni_sale ON billing_note_items (sale)"]);
  },
  (app) => {
    for (const name of NAMES) {
      try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
    }
    const s = app.findCollectionByNameOrId("sales");
    for (const f of SALE_FIELDS) s.fields.removeByName(f);
    app.save(s);
  }
);
