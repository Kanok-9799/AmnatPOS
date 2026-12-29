// A customer's shipping addresses (customer_addresses), shared by the Sell page and its Select Customer window.
import { auth, col, q } from "./api.js";
import { $, esc, dialog, toast } from "./ui.js";

export const loadShip = (customerId) =>
  col("customer_addresses").all({ filter: `customer = ${q(customerId)} && active = true`, sort: "-use_default,legacy_id" });

const shipText = (a) => [a.label, a.address, a.contact && "ผู้ติดต่อ " + a.contact, a.tel && "โทร " + a.tel].filter(Boolean).join(" · ");
/** <option>s of an address picker: value "" = same as the customer's address, else the index in the list */
export const shipOptions = (list) =>
  `<option value="">- จัดส่งที่เดียวกับที่อยู่ลูกค้าที่ใช้เปิดบิล -</option>` + list.map((a, n) => `<option value="${n}">${a.use_default ? "★ " : ""}${esc(shipText(a))}</option>`).join("");

/** Add (a = null) or edit one address of customer c, saved to the customer. Returns the saved record or null. */
export async function shipDialog(c, a, list) {
  if (!auth.can("AddCustomer") && !auth.can("EditCustomer")) { toast("ไม่มีสิทธิ์เพิ่มหรือแก้ไขข้อมูลลูกค้า", "err"); return null; }
  return dialog({
    title: `${a ? "แก้ไข" : "เพิ่ม"}ที่อยู่จัดส่ง: ${c.name}`,
    body: `<label>ที่อยู่จัดส่ง<textarea name="address" rows="3" maxlength="1000" required autofocus>${esc(a?.address || "")}</textarea></label>
      <div class="g2"><label>ผู้ติดต่อ<input name="contact" maxlength="200" value="${esc(a?.contact || "")}"></label><label>โทร<input name="tel" maxlength="100" value="${esc(a?.tel || "")}"></label></div>
      <label class="chk"><input type="checkbox" name="def" ${(a ? a.use_default : !list.some((x) => x.use_default)) ? "checked" : ""}> ใช้บ่อย (เลือกให้เองทุกครั้งที่ขายลูกค้าคนนี้)</label>`,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
    async onSubmit(dlg) {
      const v = (n) => $(`[name=${n}]`, dlg).value.trim();
      const body = { address: v("address"), contact: v("contact"), tel: v("tel"), use_default: $("[name=def]", dlg).checked };
      if (!body.address) { toast("ใส่ที่อยู่จัดส่งก่อน", "err"); return false; }
      const addrs = col("customer_addresses");
      let rec;
      if (a) rec = await addrs.update(a.id, body);
      else {
        const last = await addrs.first(`customer = ${q(c.id)}`, { sort: "-legacy_id" }); // cancelled ones count too
        rec = await addrs.create({ customer: c.id, active: true, legacy_id: (last?.legacy_id || 0) + 1, ...body });
      }
      if (body.use_default) for (const x of list.filter((x) => x.use_default && x.id !== rec.id)) await addrs.update(x.id, { use_default: false });
      return rec;
    },
  });
}
