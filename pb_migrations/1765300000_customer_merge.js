/// <reference path="../pb_data/types.d.ts" />
// Merge duplicate customers (AmnatPOS): the merged records stay, cancelled, pointing at the one kept.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("customers");
    c.fields.add(new RelationField({ name: "merged_into", collectionId: c.id, maxSelect: 1 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("customers");
    c.fields.removeByName("merged_into");
    app.save(c);
  }
);
