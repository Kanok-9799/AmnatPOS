/// <reference path="../pb_data/types.d.ts" />
// Each branch can be its own business (same owner): own name, tax id and VAT registration.
// A shop that is not VAT registered issues cash bills (CS) without VAT. When its customer
// needs a tax invoice, the VAT-registered shop makes the sale (its stock, its numbers, its sales)
// and the bill remembers which shop took the order (ordered_from).
// Only managers and users with can_cross_shop may do that.
migrate(
  (app) => {
    const branches = app.findCollectionByNameOrId("branches");
    branches.fields.add(new TextField({ name: "company_name", max: 300 }));
    branches.fields.add(new BoolField({ name: "vat_registered" }));
    app.save(branches);
    // existing shops keep working as before (the current company is VAT registered)
    app.db().newQuery("UPDATE branches SET vat_registered = 1").execute();

    // only staff given this right may send an order to another shop
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "can_cross_shop" }));
    users.updateRule = users.updateRule.replace("@request.body.active:isset = false", "@request.body.active:isset = false && @request.body.can_cross_shop:isset = false");
    app.save(users);

    const sales = app.findCollectionByNameOrId("sales");
    sales.fields.add(new RelationField({ name: "ordered_from", collectionId: branches.id, maxSelect: 1 }));
    app.save(sales);
  },
  (app) => {
    const branches = app.findCollectionByNameOrId("branches");
    branches.fields.removeByName("company_name");
    branches.fields.removeByName("vat_registered");
    app.save(branches);
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("can_cross_shop");
    users.updateRule = users.updateRule.replace(" && @request.body.can_cross_shop:isset = false", "");
    app.save(users);
    const sales = app.findCollectionByNameOrId("sales");
    sales.fields.removeByName("ordered_from");
    app.save(sales);
  }
);
