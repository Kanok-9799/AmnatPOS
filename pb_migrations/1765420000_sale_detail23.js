/// <reference path="../pb_data/types.d.ts" />
// Sell Detail 2 / Detail 3 like SabuySoft: Delivery, Officer (พนักงานขาย), and the export fields
// (Term Of Payment, Incoterms, Mode of Shipment, Port of Loading, Port of Discharge, Country Of Origin).
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("sales");
    const users = app.findCollectionByNameOrId("users");
    const add = (f) => { if (!c.fields.getByName(f.name)) c.fields.add(f); };
    add(new TextField({ name: "delivery", max: 200 }));
    add(new RelationField({ name: "salesperson", collectionId: users.id, maxSelect: 1 }));
    for (const n of ["term_payment", "incoterms", "ship_mode", "port_loading", "port_discharge", "origin_country"]) add(new TextField({ name: n, max: 300 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("sales");
    for (const n of ["delivery", "salesperson", "term_payment", "incoterms", "ship_mode", "port_loading", "port_discharge", "origin_country"]) c.fields.removeByName(n);
    app.save(c);
  }
);
