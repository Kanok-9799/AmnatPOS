/// <reference path="../pb_data/types.d.ts" />
// Owner's choice: staff from SabuySoft log in with password = their user name (e.g. "a0038", 5 letters), so allow 4+.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.getByName("password").min = 4;
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.getByName("password").min = 8;
    app.save(users);
  }
);
