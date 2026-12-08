/// <reference path="../pb_data/types.d.ts" />
// New staff who register themselves (own password) or sign in with Google for the first time
// get an account that waits for an admin: pending = true, active = false, no rights until approved.
// Google sign-in may create such an account; nothing else but an admin can create users.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "pending" }));
    users.createRule =
      users.createRule +
      ' || (@request.context = "oauth2" && @request.body.pending = true && @request.body.active = false && @request.body.role = "cashier")';
    users.updateRule = users.updateRule.replace("@request.body.active:isset = false", "@request.body.active:isset = false && @request.body.pending:isset = false");
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.createRule = users.createRule.replace(/ \|\| \(@request\.context = "oauth2".*$/, "");
    users.updateRule = users.updateRule.replace(" && @request.body.pending:isset = false", "");
    users.fields.removeByName("pending");
    app.save(users);
  }
);
