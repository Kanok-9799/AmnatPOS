/// <reference path="../pb_data/types.d.ts" />
// Staff right to edit bills and to set a bill's date/time (back-dated bills, delivery bills keyed in later).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "can_edit_bills" }));
    users.updateRule = users.updateRule.replace("@request.body.active:isset = false", "@request.body.active:isset = false && @request.body.can_edit_bills:isset = false");
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("can_edit_bills");
    users.updateRule = users.updateRule.replace(" && @request.body.can_edit_bills:isset = false", "");
    app.save(users);
  }
);
