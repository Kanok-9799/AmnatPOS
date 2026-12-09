// Edit Sell Price (แก้ราคาขาย): sell prices 1-5 of one product, used by Buy and Stock View like SabuySoft.
import { auth, col } from "./api.js";
import { $, esc, fm, dialog, toast } from "./ui.js";

// Returns the new prices { price1..price5 } or null.
export async function editSellPrice(productId, { costWithVat } = {}) {
  if (!auth.can("EditProductPrice") && !auth.can("EditProduct")) {
    toast("ไม่มีสิทธิ์แก้ราคาขาย (Edit Product Price)", "err");
    return null;
  }
  const p = await col("products").get(productId);
  const cost = costWithVat ?? (p.last_buy_cost || 0) * 1.07;
  const r = await dialog({
    title: `Edit Sell Price (แก้ราคาขาย): ${p.name}`,
    body: `<p class="mut">ราคาต่อ ${esc(p.unit)} · ทุนล่าสุดรวม VAT ประมาณ ${fm(cost)} บาท</p>${[1, 2, 3, 4, 5]
      .map((n) => `<label>ราคาขาย ${n}<input type="number" step="any" min="0" name="price${n}" value="${p["price" + n] || 0}" ${n === 1 ? "autofocus" : ""}></label>`)
      .join("")}`,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึกราคาขาย", cls: "p", submit: true }],
    async onSubmit(dlg) {
      const body = {};
      for (let n = 1; n <= 5; n++) body["price" + n] = Number($(`[name=price${n}]`, dlg).value) || 0;
      await col("products").update(p.id, body);
      return body;
    },
  });
  if (r) toast("บันทึกราคาขายแล้ว", "ok");
  return r;
}
