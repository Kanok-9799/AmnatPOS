// SabuySoft rules (manual: Product, Customer, Supplier): Product Code and Barcode, Customer Code and
// Customer Barcode, and Supplier Code may not be used twice. Checked only when the value is new or changed,
// so old imported records that already share a code can still be edited.
function checkUnique(e) {
  const rec = e.record;
  const name = rec.collection().name;
  const orig = rec.isNew() ? null : rec.original();
  const fields = name === "suppliers" ? ["code"] : ["code", "barcode"];
  const label = {
    products: { code: "รหัสสินค้า (Product Code)", barcode: "บาร์โค้ดสินค้า (Barcode)" },
    customers: { code: "รหัสลูกค้า (Customer Code)", barcode: "บาร์โค้ดลูกค้า (Customer Barcode)" },
    suppliers: { code: "รหัสเจ้าหนี้ (Supplier Code)" },
  }[name];
  for (const f of fields) {
    const v = String(rec.getString(f) || "").trim();
    if (!v || (orig && orig.getString(f).trim() === v)) continue;
    const params = { v: v, id: rec.id || "" };
    let hit = e.app.findRecordsByFilter(name, f + " = {:v} && id != {:id}", "", 1, 0, params);
    // a product barcode must not clash with a unit barcode or a join barcode either
    if (!hit.length && name === "products" && f === "barcode") {
      hit = e.app.findRecordsByFilter("product_units", "barcode = {:v} && product != {:id}", "", 1, 0, params);
      if (!hit.length) hit = e.app.findRecordsByFilter("join_barcodes", "barcode = {:v} && product != {:id}", "", 1, 0, params);
    }
    if (hit.length) {
      const other = hit[0].collection().name === name ? hit[0].getString("name") : "";
      throw new BadRequestError(label[f] + " " + v + " ซ้ำกับ" + (other ? " \"" + other + "\"" : "รายการอื่น") + " ห้ามซ้ำกัน");
    }
  }
}

module.exports = { checkUnique };
