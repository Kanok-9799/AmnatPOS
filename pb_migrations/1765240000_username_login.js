/// <reference path="../pb_data/types.d.ts" />
// Staff log in with their old SabuySoft user name (Officer.UN) or an e-mail.
// Staff brought over from SabuySoft have no e-mail, and must set a new password on first log in
// (SabuySoft keeps passwords in a form that cannot be read back).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "username", max: 40, pattern: "^[A-Za-z0-9._-]*$" }));
    users.fields.add(new BoolField({ name: "must_change_pw" }));
    users.fields.getByName("email").required = false;
    users.addIndex("idx_users_username", true, "username", "username != ''");
    users.passwordAuth.identityFields = ["email", "username"];
    // a user may not rename their own log in name
    users.updateRule = users.updateRule.replace("@request.body.active:isset = false", "@request.body.active:isset = false && @request.body.username:isset = false");
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.passwordAuth.identityFields = ["email"];
    users.removeIndex("idx_users_username");
    users.fields.removeByName("username");
    users.fields.removeByName("must_change_pw");
    users.fields.getByName("email").required = true;
    users.updateRule = users.updateRule.replace(" && @request.body.username:isset = false", "");
    app.save(users);
  }
);
