/// <reference path="../pb_data/types.d.ts" />
// AmnatPOS phase 1 schema.
// Field names follow the old SabuySoft "NewStock" database where it helps the data import
// (see docs/db-mapping.md). Stock is kept in FIFO lots like the old program.

const AUTH = '@request.auth.id != ""';
const MANAGER = '@request.auth.role = "admin" || @request.auth.role = "manager"';
const ADMIN = '@request.auth.role = "admin"';

const t = (name, extra) => Object.assign({ type: "text", name, max: 0 }, extra || {});
const n = (name, extra) => Object.assign({ type: "number", name }, extra || {});
const int = (name, extra) => Object.assign({ type: "number", name, onlyInt: true }, extra || {});
const b = (name) => ({ type: "bool", name });
const d = (name, extra) => Object.assign({ type: "date", name }, extra || {});
const sel = (name, values, extra) => Object.assign({ type: "select", name, values, maxSelect: 1 }, extra || {});
const rel = (name, collectionId, extra) =>
  Object.assign({ type: "relation", name, collectionId, maxSelect: 1, cascadeDelete: false }, extra || {});
const stamps = () => [
  { type: "autodate", name: "created", onCreate: true, onUpdate: false },
  { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
];

migrate(
  (app) => {
    const make = (name, fields, rules, indexes) => {
      const c = new Collection({
        type: "base",
        name,
        fields: fields.concat(stamps()),
        indexes: indexes || [],
        listRule: rules.list,
        viewRule: rules.view === undefined ? rules.list : rules.view,
        createRule: rules.create,
        updateRule: rules.update === undefined ? rules.create : rules.update,
        deleteRule: rules.del === undefined ? null : rules.del,
      });
      app.save(c);
      return c;
    };
    // master data: everyone signed in reads, managers edit
    const master = { list: AUTH, create: MANAGER, del: ADMIN };
    // documents: only server routes write (null = superuser / hooks only)
    const docs = { list: AUTH, create: null, update: null, del: null };
    const managerRead = { list: MANAGER, create: null, update: null, del: null };

    // ---------- company & branches ----------
    const branches = make(
      "branches",
      [int("legacy_no"), t("code", { max: 20 }), t("name", { required: true }), t("rd_branch"), t("address", { max: 1000 }), t("tel"), t("tax_id", { max: 20 }), b("active")],
      { list: AUTH, create: ADMIN, del: ADMIN }
    );

    make(
      "settings",
      [
        t("company_name", { required: true }),
        t("company_address", { max: 1000 }),
        t("company_tax_id", { max: 20 }),
        t("company_rd_branch"),
        t("company_tel"),
        n("vat_rate", { min: 0, max: 100 }),
        sel("default_vat_type", ["exclude", "include", "none"]),
        b("allow_negative_stock"),
        t("receipt_footer", { max: 500 }),
      ],
      { list: AUTH, create: ADMIN, del: null }
    );

    // ---------- users (staff) ----------
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new Field(t("code", { max: 20 })));
    users.fields.add(new Field(sel("role", ["admin", "manager", "cashier"], { required: true })));
    users.fields.add(new Field(rel("branch", branches.id)));
    users.fields.add(new Field(b("active")));
    users.fields.add(new Field(int("legacy_no")));
    users.listRule = AUTH;
    users.viewRule = AUTH;
    users.createRule = ADMIN;
    // staff may change their own name/password, never their role or branch
    users.updateRule =
      ADMIN + ' || (id = @request.auth.id && @request.body.role:isset = false && @request.body.branch:isset = false && @request.body.active:isset = false)';
    users.deleteRule = ADMIN;
    users.authAlert.enabled = false; // shop PCs have no mail server
    app.save(users);

    // ---------- products ----------
    const groups = make("product_groups", [int("legacy_id"), t("name", { required: true })], master);
    const brands = make("brands", [int("legacy_id"), t("name", { required: true })], master);
    make("units", [t("name", { required: true, max: 40 })], master, ["CREATE UNIQUE INDEX idx_units_name ON units (name)"]);

    const suppliers = make(
      "suppliers",
      [
        int("legacy_no"), t("code", { max: 40 }), t("name", { required: true }), t("rd_branch"), t("contact"),
        t("address", { max: 1000 }), t("tel"), t("mobile"), t("fax"), t("tax_id", { max: 20 }),
        int("credit_days", { min: 0 }), n("discount_pct", { min: 0, max: 100 }), t("comment", { max: 1000 }), b("active"),
      ],
      master,
      ["CREATE INDEX idx_suppliers_name ON suppliers (name)"]
    );

    const products = make(
      "products",
      [
        int("legacy_pn"),
        t("code", { max: 100 }),
        t("barcode", { max: 100 }),
        t("name", { required: true, max: 300 }),
        t("unit", { max: 40 }), // smallest unit (SUnit)
        n("price1"), n("price2"), n("price3"), n("price4"), n("price5"),
        n("min_price"),
        n("std_cost"),
        n("last_buy_cost"), // ex VAT, per smallest unit
        n("stock_qty"), // cached sum of lots, per smallest unit
        n("reorder_point", { min: 0 }),
        b("allow_decimal"),
        b("vat"), // false = VAT exempt item
        b("is_produced"), // finished good made from a recipe
        b("hot"), // shown on the hot products panel (F7)
        b("active"),
        rel("group", groups.id),
        rel("brand", brands.id),
        rel("main_supplier", suppliers.id),
        t("comment", { max: 1000 }),
      ],
      master,
      [
        "CREATE INDEX idx_products_barcode ON products (barcode)",
        "CREATE INDEX idx_products_code ON products (code)",
        "CREATE INDEX idx_products_name ON products (name)",
      ]
    );

    // extra selling units: 1 <name> = factor x smallest unit, each with own barcode and prices
    make(
      "product_units",
      [
        rel("product", products.id, { required: true, cascadeDelete: true }),
        t("name", { required: true, max: 40 }),
        n("factor", { required: true, min: 0 }),
        t("barcode", { max: 100 }),
        n("price1"), n("price2"), n("price3"), n("price4"), n("price5"),
        n("min_price"),
      ],
      master,
      ["CREATE INDEX idx_product_units_product ON product_units (product)", "CREATE INDEX idx_product_units_barcode ON product_units (barcode)"]
    );

    // ---------- customers ----------
    const customers = make(
      "customers",
      [
        int("legacy_no"), t("code", { max: 40 }), t("barcode", { max: 100 }), t("name", { required: true, max: 300 }),
        t("tax_id", { max: 20 }), t("rd_branch"), t("contact"), t("email"),
        t("address", { max: 1000 }), t("sub_district"), t("district"), t("province"), t("zipcode", { max: 10 }),
        t("tel"), t("mobile"), t("fax"),
        int("credit_days", { min: 0 }), n("credit_limit", { min: 0 }),
        n("discount_pct", { min: 0, max: 100 }),
        int("price_level", { min: 1, max: 5 }),
        t("comment", { max: 1000 }), b("active"),
      ],
      master,
      ["CREATE INDEX idx_customers_name ON customers (name)", "CREATE INDEX idx_customers_code ON customers (code)"]
    );
    make(
      "customer_addresses",
      [rel("customer", customers.id, { required: true, cascadeDelete: true }), t("label"), t("address", { max: 1000 }), t("contact"), t("tel")],
      master
    );

    // ---------- document numbering ----------
    // e.g. prefix "IV", year+month+day, "-", 3 digits, reset daily -> IV691207-001 (Thai year)
    make(
      "doc_sequences",
      [
        t("doc_type", { required: true, max: 20 }), // sale_iv, sale_abb, purchase, ...
        rel("branch", branches.id),
        t("prefix", { max: 20 }),
        b("use_year"), b("use_month"), b("use_day"),
        int("digits", { min: 1, max: 10 }),
        sel("reset", ["never", "yearly", "monthly", "daily"]),
        t("period_key", { max: 20 }),
        int("next_number", { min: 1 }),
      ],
      { list: AUTH, create: ADMIN, del: ADMIN },
      ["CREATE UNIQUE INDEX idx_doc_seq ON doc_sequences (doc_type, branch)"]
    );

    // ---------- shifts / cash drawer ----------
    const shifts = make(
      "shifts",
      [
        rel("branch", branches.id), rel("user", users.id), t("terminal", { max: 40 }),
        d("opened_at"), d("closed_at"),
        n("opening_cash"), n("cash_sales"), n("cash_in"), n("cash_out"), n("expected_cash"), n("counted_cash"), n("difference"),
        sel("status", ["open", "closed"]), t("comment", { max: 500 }),
      ],
      docs
    );
    make(
      "cash_moves",
      [rel("shift", shifts.id, { required: true }), sel("type", ["in", "out"]), n("amount", { min: 0 }), t("note", { max: 300 }), rel("user", users.id)],
      docs
    );

    // ---------- sales ----------
    const sales = make(
      "sales",
      [
        int("legacy_id"),
        rel("branch", branches.id),
        t("doc_no", { max: 40 }),
        t("doc_type", { max: 20 }),
        d("date"),
        rel("customer", customers.id),
        t("customer_name", { max: 300 }),
        rel("user", users.id),
        rel("shift", shifts.id),
        sel("vat_type", ["exclude", "include", "none"]),
        n("vat_rate"),
        int("price_level", { min: 1, max: 5 }),
        int("credit_days", { min: 0 }),
        d("due_date"),
        t("po_no", { max: 60 }),
        t("comment", { max: 1000 }),
        n("subtotal"), // sum of line amounts
        n("discount_pct"), n("discount_amt"),
        n("charge_pct"), n("charge_amt"),
        n("before_vat"), n("vat_amt"), n("total"),
        n("cost_total"), n("profit"),
        sel("pay_method", ["cash", "transfer", "credit", "cheque", "card"]),
        n("cash_received"), n("change"),
        b("paid"), n("paid_amt"),
        sel("status", ["active", "void", "replaced"]),
        int("edit_count", { min: 0 }),
        t("void_reason", { max: 300 }),
      ],
      docs,
      [
        "CREATE INDEX idx_sales_date ON sales (date)",
        "CREATE INDEX idx_sales_doc_no ON sales (doc_no)",
        "CREATE INDEX idx_sales_customer ON sales (customer)",
      ]
    );
    make(
      "sale_items",
      [
        rel("sale", sales.id, { required: true, cascadeDelete: true }),
        int("line"),
        sel("kind", ["product", "text"]), // text = free line like "ค่ารถ"
        rel("product", products.id),
        t("name", { max: 300 }),
        t("unit", { max: 40 }),
        n("factor"), // smallest units per selling unit
        n("qty"),
        n("base_qty"), // qty x factor, in smallest unit
        n("price_before_disc"),
        n("disc_pct"), n("disc_amt"),
        n("price"), // per selling unit after discount
        n("amount"),
        b("vat"),
        n("cost"), // FIFO cost of the line, ex VAT
        t("note", { max: 300 }),
      ],
      docs,
      ["CREATE INDEX idx_sale_items_sale ON sale_items (sale)", "CREATE INDEX idx_sale_items_product ON sale_items (product)"]
    );
    // lines removed from the sell screen before saving (old "SellDeleteItem" report)
    make(
      "pos_removed_lines",
      [rel("user", users.id), rel("branch", branches.id), rel("product", products.id), t("name", { max: 300 }), t("unit"), n("qty"), n("price"), n("amount")],
      { list: MANAGER, view: MANAGER, create: AUTH, update: null, del: null }
    );

    // ---------- purchases ----------
    const purchases = make(
      "purchases",
      [
        int("legacy_id"),
        rel("branch", branches.id),
        t("doc_no", { max: 40 }), // our running number
        t("supplier_doc_no", { max: 60 }), // supplier invoice number
        d("date"),
        d("tax_date"),
        rel("supplier", suppliers.id),
        rel("user", users.id),
        sel("vat_type", ["exclude", "include", "none"]),
        n("vat_rate"),
        int("credit_days", { min: 0 }),
        d("due_date"),
        n("subtotal"), n("discount_pct"), n("discount_amt"), n("before_vat"), n("vat_amt"), n("total"),
        b("paid"), n("paid_amt"),
        sel("status", ["active", "void"]),
        t("comment", { max: 1000 }),
      ],
      managerRead,
      ["CREATE INDEX idx_purchases_date ON purchases (date)", "CREATE INDEX idx_purchases_supplier ON purchases (supplier)"]
    );
    make(
      "purchase_items",
      [
        rel("purchase", purchases.id, { required: true, cascadeDelete: true }),
        int("line"),
        rel("product", products.id, { required: true }),
        t("name", { max: 300 }), t("unit", { max: 40 }), n("factor"), n("qty"), n("base_qty"),
        n("price_before_disc"), n("disc_pct"), n("disc_amt"), n("price"), n("amount"),
        n("unit_cost"), // ex VAT per smallest unit after bill discount
      ],
      managerRead,
      ["CREATE INDEX idx_purchase_items_purchase ON purchase_items (purchase)", "CREATE INDEX idx_purchase_items_product ON purchase_items (product)"]
    );

    // ---------- stock ----------
    const lots = make(
      "stock_lots",
      [
        rel("product", products.id, { required: true }),
        rel("branch", branches.id),
        sel("source", ["opening", "purchase", "produce", "return", "adjust", "import"]),
        t("source_id", { max: 40 }),
        t("doc_no", { max: 60 }),
        d("date"),
        n("qty_in"),
        n("qty_left"),
        n("unit_cost"), // ex VAT per smallest unit
        n("vat_pct"),
      ],
      managerRead,
      ["CREATE INDEX idx_lots_product_left ON stock_lots (product, qty_left)"]
    );
    make(
      "stock_moves",
      [
        rel("product", products.id, { required: true }),
        rel("branch", branches.id),
        rel("lot", lots.id),
        sel("type", ["opening", "sale", "sale_void", "purchase", "purchase_void", "adjust", "count", "produce_in", "produce_out", "return_in", "return_out"]),
        n("qty"), // + in, - out, smallest unit
        n("unit_cost"),
        n("balance_after"),
        t("ref_collection", { max: 40 }),
        t("ref_id", { max: 40 }),
        t("doc_no", { max: 60 }),
        rel("user", users.id),
        t("note", { max: 300 }),
      ],
      managerRead,
      ["CREATE INDEX idx_moves_product ON stock_moves (product, created)", "CREATE INDEX idx_moves_ref ON stock_moves (ref_collection, ref_id)"]
    );

    // ---------- audit ----------
    make(
      "login_logs",
      [rel("user", users.id), t("user_name"), sel("action", ["login", "logout"]), t("ip", { max: 60 }), t("agent", { max: 300 })],
      { list: ADMIN, view: ADMIN, create: null, update: null, del: null }
    );
  },
  (app) => {
    const names = [
      "login_logs", "stock_moves", "stock_lots", "purchase_items", "purchases", "pos_removed_lines", "sale_items", "sales",
      "cash_moves", "shifts", "doc_sequences", "customer_addresses", "customers", "product_units", "products",
      "suppliers", "units", "brands", "product_groups", "settings",
    ];
    for (const name of names) {
      try {
        app.delete(app.findCollectionByNameOrId(name));
      } catch (e) {}
    }
    const users = app.findCollectionByNameOrId("users");
    for (const f of ["code", "role", "branch", "active", "legacy_no"]) users.fields.removeByName(f);
    app.save(users);
    try {
      app.delete(app.findCollectionByNameOrId("branches"));
    } catch (e) {}
  }
);
