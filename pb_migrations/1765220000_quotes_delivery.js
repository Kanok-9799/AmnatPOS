/// <reference path="../pb_data/types.d.ts" />
// Delivery notes (sale_do, DO...) and quotations (quote, QT...) are made on the sell screen.
// Quotations live in sales with status "quote" (no stock, not in sales totals) and become
// "quote_used" when turned into a bill (from_quote on that bill).
migrate(
  (app) => {
    const sales = app.findCollectionByNameOrId("sales");
    const st = sales.fields.getByName("status");
    st.values = [...st.values, "quote", "quote_used"];
    sales.fields.add(new TextField({ name: "from_quote", max: 20 }));
    app.save(sales);
  },
  (app) => {
    const sales = app.findCollectionByNameOrId("sales");
    const st = sales.fields.getByName("status");
    st.values = st.values.filter((v) => v !== "quote" && v !== "quote_used");
    sales.fields.removeByName("from_quote");
    app.save(sales);
  }
);
