/// <reference path="../pb_data/types.d.ts" />
// Report LogIn LogOut Time like SabuySoft: each log in row keeps the branch and the log out time.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("login_logs");
    c.fields.add(new RelationField({ name: "branch", collectionId: app.findCollectionByNameOrId("branches").id, maxSelect: 1 }));
    c.fields.add(new DateField({ name: "logout_at" }));
    app.save(c);
    app.db().newQuery("UPDATE login_logs SET branch = COALESCE((SELECT u.branch FROM users u WHERE u.id = login_logs.user), '') WHERE branch = '' OR branch IS NULL").execute();
  },
  (app) => {
    const c = app.findCollectionByNameOrId("login_logs");
    for (const n of ["branch", "logout_at"]) c.fields.removeByName(n);
    app.save(c);
  }
);
