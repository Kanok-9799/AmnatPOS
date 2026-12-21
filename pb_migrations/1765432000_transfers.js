/// <reference path="../pb_data/types.d.ts" />
// Stock Out / Stock In / Stock In Out View like the SabuySoft manual: a transfer is sent from one branch (goods leave
// at once), then the other branch receives it (goods arrive). Edit = the old one is replaced (same number), void puts goods back.
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""';
    const users = app.findCollectionByNameOrId("users");
    const branches = app.findCollectionByNameOrId("branches");
    app.save(new Collection({
      type: "base",
      name: "transfers",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: null, // only the server routes (pb_hooks/transfer.pb.js) write transfers
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: "text", name: "doc_no", max: 40 },
        { type: "relation", name: "from_branch", collectionId: branches.id, maxSelect: 1, required: true },
        { type: "relation", name: "to_branch", collectionId: branches.id, maxSelect: 1, required: true },
        { type: "text", name: "note", max: 1000 },
        { type: "select", name: "status", values: ["sent", "received", "void", "replaced"], maxSelect: 1 },
        { type: "json", name: "items", maxSize: 2000000 },
        { type: "number", name: "item_count" },
        { type: "relation", name: "user", collectionId: users.id, maxSelect: 1 },
        { type: "relation", name: "received_by", collectionId: users.id, maxSelect: 1 },
        { type: "date", name: "received_at" },
        { type: "relation", name: "updated_by", collectionId: users.id, maxSelect: 1 },
        { type: "number", name: "edit_count" },
        { type: "text", name: "replaces", max: 40 },
        { type: "date", name: "first_at" },
        { type: "relation", name: "created_by", collectionId: users.id, maxSelect: 1 },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_transfers_doc ON transfers (doc_no)", "CREATE INDEX idx_transfers_to ON transfers (to_branch, status)", "CREATE INDEX idx_transfers_from ON transfers (from_branch)"],
    }));
  },
  (app) => {
    try { app.delete(app.findCollectionByNameOrId("transfers")); } catch (e) {}
  }
);
