/// <reference path="../pb_data/types.d.ts" />
// Branch like the SabuySoft manual: FAX (เบอร์โทรสาร)
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("branches");
    c.fields.add(new TextField({ name: "fax", max: 100 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("branches");
    c.fields.removeByName("fax");
    app.save(c);
  }
);
