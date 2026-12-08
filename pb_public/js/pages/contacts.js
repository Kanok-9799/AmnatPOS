// Customers (ลูกค้า) and Suppliers (ผู้จำหน่าย)
import { auth, col, q } from "../api.js";
import { $, esc, fm, table, pager, dialog, toast, field, checkbox, select, formData, debounce } from "../ui.js";

const CUSTOMER = {
  collection: "customers",
  title: "ลูกค้า",
  canEdit: () => auth.isManager,
  cols: (c) => [esc(c.code), esc(c.name), esc(c.tax_id), esc(c.tel || c.mobile), `<span class="n">${c.credit_days || 0}</span>`, `${c.price_level || 1}`],
  heads: ["รหัส", "ชื่อ", "เลขผู้เสียภาษี", "โทร", "#เครดิต (วัน)", "ระดับราคา"],
  form: (c) => `<div class="g3">${field("รหัส", "code", c.code)}${field("เลขประจำตัวผู้เสียภาษี", "tax_id", c.tax_id, 'maxlength="13"')}${field("สาขา (สำนักงานใหญ่/00001)", "rd_branch", c.rd_branch)}</div>
    ${field("ชื่อลูกค้า / บริษัท", "name", c.name, "required")}
    ${field("ที่อยู่", "address", c.address)}
    <div class="g3">${field("ตำบล/แขวง", "sub_district", c.sub_district)}${field("อำเภอ/เขต", "district", c.district)}${field("จังหวัด", "province", c.province)}</div>
    <div class="g3">${field("รหัสไปรษณีย์", "zipcode", c.zipcode)}${field("โทร", "tel", c.tel)}${field("มือถือ", "mobile", c.mobile)}</div>
    <div class="g3">${field("ผู้ติดต่อ", "contact", c.contact)}${field("อีเมล", "email", c.email, 'type="email"')}${select("ระดับราคา", "price_level", [1, 2, 3, 4, 5].map((n) => [n, "ราคาขาย " + n]), c.price_level || 1)}</div>
    <div class="g3">${field("เครดิต (วัน)", "credit_days", c.credit_days || 0, 'type="number" min="0"')}${field("วงเงินเครดิต", "credit_limit", c.credit_limit || 0, 'type="number" min="0" step="any"')}${field("ส่วนลด %", "discount_pct", c.discount_pct || 0, 'type="number" min="0" max="100" step="any"')}</div>
    ${field("หมายเหตุ", "comment", c.comment)}${checkbox("ใช้งาน", "active", c.active !== false)}`,
};

const SUPPLIER = {
  collection: "suppliers",
  title: "ผู้จำหน่าย",
  canEdit: () => auth.isManager,
  cols: (c) => [esc(c.code), esc(c.name), esc(c.tax_id), esc(c.tel || c.mobile), `${c.credit_days || 0}`],
  heads: ["รหัส", "ชื่อ", "เลขผู้เสียภาษี", "โทร", "#เครดิต (วัน)"],
  form: (c) => `<div class="g3">${field("รหัส", "code", c.code)}${field("เลขประจำตัวผู้เสียภาษี", "tax_id", c.tax_id, 'maxlength="13"')}${field("สาขา", "rd_branch", c.rd_branch)}</div>
    ${field("ชื่อผู้จำหน่าย", "name", c.name, "required")}${field("ที่อยู่", "address", c.address)}
    <div class="g3">${field("ผู้ติดต่อ", "contact", c.contact)}${field("โทร", "tel", c.tel)}${field("มือถือ", "mobile", c.mobile)}</div>
    <div class="g3">${field("แฟกซ์", "fax", c.fax)}${field("เครดิต (วัน)", "credit_days", c.credit_days || 0, 'type="number" min="0"')}${field("ส่วนลด %", "discount_pct", c.discount_pct || 0, 'type="number" min="0" max="100" step="any"')}</div>
    ${field("หมายเหตุ", "comment", c.comment)}${checkbox("ใช้งาน", "active", c.active !== false)}`,
};

export const renderCustomers = (app) => renderList(app, CUSTOMER);
export const renderSuppliers = (app) => renderList(app, SUPPLIER);

async function renderList(app, def) {
  const canEdit = def.canEdit();
  app.innerHTML = `<h2>${def.title}</h2><div class="toolbar"><label class="grow">ค้นหา<input id="qq" placeholder="ชื่อ รหัส หรือเบอร์โทร"></label>${canEdit ? '<button id="add" class="p">+ เพิ่ม</button>' : ""}</div><div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const t = $("#qq").value.trim();
    const filter = t ? `(name ~ ${q(t)} || code ~ ${q(t)} || tel ~ ${q(t)} || mobile ~ ${q(t)} || tax_id ~ ${q(t)})` : "";
    const r = await col(def.collection).list({ filter, sort: "name", page, perPage: 100 });
    $("#list").innerHTML = table(def.heads, r.items.map((c) => `<tr class="click ${c.active ? "" : "void"}" data-id="${c.id}">${def.cols(c).map((v, i) => `<td class="${def.heads[i].startsWith("#") ? "n" : ""}">${v}</td>`).join("")}</tr>`));
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; load(); }));
  };
  const open = async (c) => {
    const isNew = !c;
    c = c || { active: true };
    const ok = await dialog({
      title: isNew ? `เพิ่ม${def.title}` : c.name,
      wide: true,
      body: `<fieldset ${canEdit ? "" : "disabled"} style="border:0;padding:0;margin:0;display:grid;gap:10px">${def.form(c)}</fieldset>`,
      buttons: canEdit ? [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }] : [{ label: "ปิด", value: null }],
      async onSubmit(dlg) {
        const data = formData(dlg.querySelector("fieldset"));
        if (data.price_level !== undefined) data.price_level = Number(data.price_level);
        if (isNew) await col(def.collection).create(data);
        else await col(def.collection).update(c.id, data);
        toast("บันทึกแล้ว");
      },
    });
    if (ok) load();
  };
  $("#qq").addEventListener("input", debounce(() => { page = 1; load(); }));
  $("#add")?.addEventListener("click", () => open(null));
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) open(await col(def.collection).get(tr.dataset.id));
  });
  await load();
  $("#qq").focus();
}
