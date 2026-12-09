/// <reference path="../pb_data/types.d.ts" />
// Officer (พนักงาน) like SabuySoft: the officer's details, the branches they may log in to, and the
// Access Level (เมนูที่ใช้งานได้, 290 rights) kept in users.perms as { key: true/false }.
// API rules below read the rights straight from the logged-in user: @request.auth.perms.<key> = true.
// Admins keep every right. Every user's perms is filled in by pb_hooks/officer.pb.js when the server starts.
const ADMIN = '@request.auth.role = "admin"';
const P = (...keys) => "(" + [ADMIN, ...keys.map((k) => `@request.auth.perms.${k} = true`)].join(" || ") + ")";

// collection: [create, update, delete] (undefined = keep the current rule)
const RULES = {
  product_groups: [P("AddProductGroup"), P("EditCancelProductGroup")],
  brands: [P("AddBrand"), P("EditCancelBrand")],
  units: [P("Unit"), P("Unit"), P("Unit")],
  suppliers: [P("AddSupplier"), P("EditSupplier", "CancelSupplier")],
  supplier_contacts: [P("AddSupplier", "EditSupplier"), P("AddSupplier", "EditSupplier")],
  products: [P("AddProduct"), P("EditProduct", "EditProductPrice", "CancelProduct")],
  product_units: [P("ManageProductUnit"), P("ManageProductUnit"), P("ManageProductUnit")],
  join_barcodes: [P("EditProduct", "CancelProduct"), P("EditProduct", "CancelProduct"), P("EditProduct", "CancelProduct")],
  product_alerts: [P("ProductAlert"), P("ProductAlert")],
  services: [P("AddService"), P("EditCancelService")],
  customers: [P("AddCustomer"), P("EditCustomer", "CancelCustomer")],
  customer_addresses: [P("AddCustomer", "EditCustomer"), P("AddCustomer", "EditCustomer")],
  customer_contacts: [P("AddCustomer", "EditCustomer"), P("AddCustomer", "EditCustomer")],
  branches: [P("EditBranch"), P("EditBranch", "EditBranchDefaultProperty")],
  settings: [undefined, P("EditCancelCompany")],
  doc_sequences: [P("EditAutorunBillNumber"), P("EditAutorunBillNumber"), P("EditAutorunBillNumber")],
};
// collection: list/view rule
const LIST = {
  purchases: P("BuyDetail", "BuyItemDetail", "ReportBuyProduct"),
  purchase_items: P("BuyDetail", "BuyItemDetail", "ReportBuyProduct"),
  stock_lots: P("CanViewCost", "ReportStockLeft"),
  stock_moves: P("StockAdjustmentDetail", "StockInOutDetail", "ReportStockCard"),
  pos_removed_lines: P("ReportSellDeleteItem"),
  login_logs: P("ReportLogInLogOutTime"),
};

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const branches = app.findCollectionByNameOrId("branches");
    const add = (f) => { if (!users.fields.getByName(f.name)) users.fields.add(f); };
    add(new TextField({ name: "barcode", max: 40 }));
    add(new SelectField({ name: "sex", values: ["male", "female"], maxSelect: 1 }));
    add(new TextField({ name: "address", max: 1000 }));
    add(new TextField({ name: "tel", max: 40 }));
    add(new TextField({ name: "mobile", max: 40 }));
    add(new TextField({ name: "people_id", max: 20 }));
    add(new TextField({ name: "position", max: 100 }));
    add(new NumberField({ name: "salary", min: 0 }));
    add(new FileField({ name: "picture", maxSelect: 1, maxSize: 3 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"], thumbs: ["0x300", "80x80"] }));
    // SabuySoft's "Branch (สาขาที่ login ได้)": extra branches this officer may log in to and work in
    add(new RelationField({ name: "branches", collectionId: branches.id, maxSelect: 99 }));
    add(new JSONField({ name: "perms", maxSize: 20000 }));
    // who created / last changed the officer (SabuySoft's Create Officer column)
    add(new TextField({ name: "created_by_name", max: 100 }));

    users.createRule = users.createRule.replace(ADMIN, P("AddOfficer"));
    // staff may still change their own name/password, never their rights, branches or pay
    users.updateRule = users.updateRule
      .replace(ADMIN, P("EditCancelOfficer", "ManageAccessLevel", "ManageUserNamePassword"))
      .replace("@request.body.role:isset = false", "@request.body.role:isset = false && @request.body.perms:isset = false && @request.body.branches:isset = false && @request.body.salary:isset = false && @request.body.position:isset = false");
    users.deleteRule = P("EditCancelOfficer");
    app.save(users);

    for (const [name, [c, u, d]] of Object.entries(RULES)) {
      const col = app.findCollectionByNameOrId(name);
      if (c !== undefined) col.createRule = c;
      if (u !== undefined) col.updateRule = u;
      if (d !== undefined) col.deleteRule = d;
      app.save(col);
    }
    for (const [name, rule] of Object.entries(LIST)) {
      const col = app.findCollectionByNameOrId(name);
      col.listRule = rule;
      col.viewRule = rule;
      app.save(col);
    }
  },
  (app) => {
    const MANAGER = '@request.auth.role = "admin" || @request.auth.role = "manager"';
    const users = app.findCollectionByNameOrId("users");
    users.createRule = users.createRule.replace(P("AddOfficer"), ADMIN);
    users.updateRule = users.updateRule
      .replace(P("EditCancelOfficer", "ManageAccessLevel", "ManageUserNamePassword"), ADMIN)
      .replace(" && @request.body.perms:isset = false && @request.body.branches:isset = false && @request.body.salary:isset = false && @request.body.position:isset = false", "");
    users.deleteRule = ADMIN;
    for (const f of ["barcode", "sex", "address", "tel", "mobile", "people_id", "position", "salary", "picture", "branches", "perms", "created_by_name"]) users.fields.removeByName(f);
    app.save(users);
    for (const name of Object.keys(RULES)) {
      const col = app.findCollectionByNameOrId(name);
      const adminOnly = ["branches", "settings", "doc_sequences"].includes(name);
      col.createRule = adminOnly ? ADMIN : MANAGER;
      col.updateRule = adminOnly ? ADMIN : MANAGER;
      app.save(col);
    }
    for (const name of Object.keys(LIST)) {
      const col = app.findCollectionByNameOrId(name);
      col.listRule = col.viewRule = name === "login_logs" ? ADMIN : MANAGER;
      app.save(col);
    }
  }
);
