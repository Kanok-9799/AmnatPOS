/// <reference path="../pb_data/types.d.ts" />
// Product Add/Edit like SabuySoft: member discounts 1-3 (%), dimension W/L/H, net and gross weight, Use Extra Volume.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("products");
    for (const name of ["member_disc1", "member_disc2", "member_disc3", "width", "length", "height", "net_weight", "gross_weight"]) {
      if (!c.fields.getByName(name)) c.fields.add(new NumberField({ name, min: 0 }));
    }
    if (!c.fields.getByName("extra_volume")) c.fields.add(new TextField({ name: "extra_volume", max: 100 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("products");
    for (const name of ["member_disc1", "member_disc2", "member_disc3", "width", "length", "height", "net_weight", "gross_weight", "extra_volume"]) c.fields.removeByName(name);
    app.save(c);
  }
);
