/// <reference path="../pb_data/types.d.ts" />
// Product picture (AmnatPOS). One picture per product, made small in the browser before upload (about 800 px).
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("products");
    c.fields.add(
      new FileField({
        name: "image",
        maxSelect: 1,
        maxSize: 3 * 1024 * 1024,
        mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
        thumbs: ["0x300", "80x80"],
      })
    );
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("products");
    c.fields.removeByName("image");
    app.save(c);
  }
);
