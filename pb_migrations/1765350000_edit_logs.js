/// <reference path="../pb_data/types.d.ts" />
// Help > Edit History (ประวัติการแก้ไขข้อมูล): who added, changed or deleted what, when, with the old and new value.
// Rows are written only by pb_hooks/history.pb.js; nobody can change or delete them through the API.
// private = done by an admin or about an admin user: only admins see those rows.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const branches = app.findCollectionByNameOrId("branches");
    const RULE = '(@request.auth.role = "admin" || (@request.auth.perms.ViewEditHistory = true && private = false))';
    const c = new Collection({
      type: "base",
      name: "edit_logs",
      listRule: RULE,
      viewRule: RULE,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: "relation", name: "user", collectionId: users.id, maxSelect: 1 },
        { type: "text", name: "user_name", max: 200 },
        { type: "relation", name: "branch", collectionId: branches.id, maxSelect: 1 },
        { type: "select", name: "action", values: ["create", "update", "delete", "op"], maxSelect: 1 },
        { type: "text", name: "coll", max: 60 },
        { type: "text", name: "rec", max: 40 },
        { type: "text", name: "title", max: 300 },
        { type: "text", name: "op", max: 120 },
        { type: "text", name: "note", max: 2000 },
        { type: "json", name: "changes", maxSize: 200000 },
        { type: "text", name: "ip", max: 60 },
        { type: "bool", name: "private" },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
      ],
      indexes: [
        "CREATE INDEX idx_edit_logs_created ON edit_logs (created)",
        "CREATE INDEX idx_edit_logs_rec ON edit_logs (coll, rec)",
        "CREATE INDEX idx_edit_logs_user ON edit_logs (user, created)",
      ],
    });
    app.save(c);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("edit_logs"));
  }
);
