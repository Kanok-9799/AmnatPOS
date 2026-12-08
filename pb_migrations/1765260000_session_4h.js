/// <reference path="../pb_data/types.d.ts" />
// A log in lasts 4 hours (until log out, at most 4 hours): the token lives 4 hours and refreshing it
// does not extend the session past 4 hours from the real log in (users.login_at, set by the server).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new DateField({ name: "login_at" }));
    users.authToken.duration = 4 * 3600;
    users.updateRule = users.updateRule.replace("@request.body.active:isset = false", "@request.body.active:isset = false && @request.body.login_at:isset = false");
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("login_at");
    users.authToken.duration = 604800;
    users.updateRule = users.updateRule.replace(" && @request.body.login_at:isset = false", "");
    app.save(users);
  }
);
