// Supplier (เจ้าหนี้) and Customer (ลูกหนี้, ลูกค้า), laid out like SabuySoft's windows:
// search fields on top, the Detail grid, buttons, then the picture box + Close on the left and
// the tabs on the right: More Contact Name (both) and Shipping Address (customers).
// Keys like SabuySoft: 1-3 (customers 1-4) work the buttons of the open tab when not typing in a field.
import { auth, col, q } from "../api.js";
import { $, $$, esc, fm, thDate, dialog, toast, field, select, formData, confirmBox } from "../ui.js";

const STATUS = [["1", "ดูเฉพาะที่ใช้อยู่"], ["0", "ดูเฉพาะที่ยกเลิก"], ["", "ดูทั้งหมด"]];
const when = (iso) => (iso ? thDate(iso) : "");
const who = (r, k) => esc(r.expand?.[k]?.name || "");
const count = (n) => `${n.toLocaleString("th-TH")} รายการ`;
const head = (h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
const ADD = '<i class="g">✚</i>';
const EDIT = "<i>✎</i>";
const DEL = '<i class="r">✖</i>';
const soon = (name) => toast(`${name}: ยังไม่ได้ทำ (เฟส 2) วางปุ่มไว้ตำแหน่งเดิมก่อน`);
const fullAddress = (c) => [c.address, c.sub_district, c.district, c.province, c.zipcode].filter(Boolean).join(" ");
const auditCols = (r) => `<td>${r.active ? "" : "ยกเลิก"}</td><td>${who(r, "created_by")}</td><td>${when(r.ctime)}</td><td>${who(r, "updated_by")}</td><td>${when(r.utime)}</td>`;

const SUPPLIER = {
  collection: "suppliers",
  noun: "เจ้าหนี้",
  bg: "peach",
  filters: `
    <label class="w3">Supplier Name (ชื่อเจ้าหนี้)<input id="f_name" autofocus></label>
    <label class="w2">Supplier Code<input id="f_code"></label>
    ${select("Limit Search (จำกัดการค้นหา)", "f_limit", [["", "ไม่จำกัดการค้นหา (Unlimit Search Data)"], ["100", "100 รายการ"], ["500", "500 รายการ"], ["1000", "1,000 รายการ"]], "", 'id="f_limit"').replace("<label>", '<label class="w5">')}
    ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w3">')}`,
  caption: "Supplier Detail (รายการเจ้าหนี้)",
  filter() {
    const parts = [];
    const like = (f, id) => $(id).value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`${f} ~ ${q(w)}`));
    like("name", "#f_name");
    like("code", "#f_code");
    return parts;
  },
  heads: ["ID", "รหัสเจ้าหนี้", "ชื่อเจ้าหนี้", "เลขผู้เสียภาษี", "เบอร์โทรศัพท์", "เบอร์มือถือ", "FAX", "#เครดิต (วัน)", "ที่อยู่", "ชื่อสาขาตามกรมสรรพากร", "Default Contact Name (ชื่อผู้ติดต่อ)", "#ส่วนลด (%)", "#เงินที่ชำระล่วงหน้า", "#วงเงินสั่งซื้อ", "Currency (สกุลเงิน)", "ชื่อรูป", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
  row: (c) => `<td class="n">${c.legacy_no || ""}</td><td>${esc(c.code)}</td><td class="nm">${esc(c.name)}</td><td>${esc(c.tax_id)}</td><td>${esc(c.tel)}</td><td>${esc(c.mobile)}</td><td>${esc(c.fax)}</td>
    <td class="n">${c.credit_days || 0}</td><td class="addr">${esc(c.address)}</td><td>${esc(c.rd_branch)}</td><td>${esc(c.contact)}</td><td class="n">${fm(c.discount_pct)}</td><td class="n">${fm(c.advance_cn)}</td><td class="n">${fm(c.po_limit)}</td>
    <td>${esc(c.currency || "บาท")}</td><td></td>${auditCols(c)}`,
  form: (c) => `<div class="g3">${field("รหัสเจ้าหนี้", "code", c.code)}${field("เลขผู้เสียภาษี", "tax_id", c.tax_id, 'maxlength="13"')}${field("ชื่อสาขาตามกรมสรรพากร", "rd_branch", c.rd_branch)}</div>
    ${field("ชื่อเจ้าหนี้", "name", c.name, "required autofocus")}${field("ที่อยู่", "address", c.address)}
    <div class="g3">${field("Default Contact Name (ชื่อผู้ติดต่อ)", "contact", c.contact)}${field("เบอร์โทรศัพท์", "tel", c.tel)}${field("เบอร์มือถือ", "mobile", c.mobile)}</div>
    <div class="g3">${field("FAX", "fax", c.fax)}${field("เครดิต (วัน)", "credit_days", c.credit_days || 0, 'type="number" min="0"')}${field("ส่วนลด (%)", "discount_pct", c.discount_pct || 0, 'type="number" min="0" max="100" step="any"')}</div>
    <div class="g3">${field("วงเงินสั่งซื้อ", "po_limit", c.po_limit || 0, 'type="number" min="0" step="any"')}${field("Currency (สกุลเงิน)", "currency", c.currency || "บาท")}<span></span></div>
    ${field("หมายเหตุ", "comment", c.comment)}`,
  tabs: [{ key: "contacts", title: "More Contact Name (ชื่อผู้ติดต่อเพิ่มเติม)" }],
  parentField: "supplier",
};

const CUSTOMER = {
  collection: "customers",
  noun: "ลูกค้า",
  bg: "lemon",
  filters: `
    <label class="w3">Customer Name (ชื่อลูกค้า)<input id="f_name" autofocus></label>
    <label class="w2">Tel (เบอร์โทร)<input id="f_tel"></label>
    <label class="w2">Mobile (เบอร์มือถือ)<input id="f_mobile"></label>
    <label class="w3">Address (ที่อยู่)<input id="f_addr"></label>
    <label class="w3">Default Contact Name (ชื่อผู้ติดต่อ)<input id="f_contact"></label>
    <span class="br"></span>
    <label class="w3">Customer Barcode<input id="f_barcode"></label>
    <label class="w3">Customer Code (รหัสลูกค้า)<input id="f_code"></label>
    ${select("Limit Search (จำกัดการค้นหา)", "f_limit", [["", "- ไม่จำกัดการค้นหา -"], ["100", "100 รายการ"], ["500", "500 รายการ"], ["1000", "1,000 รายการ"]], "", 'id="f_limit"').replace("<label>", '<label class="w4">')}
    ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w3">')}`,
  caption: "Customer Detail (รายการลูกค้า)",
  filter() {
    const parts = [];
    const like = (f, id) => $(id).value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`${f} ~ ${q(w)}`));
    like("name", "#f_name");
    like("tel", "#f_tel");
    like("mobile", "#f_mobile");
    $("#f_addr").value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`(address ~ ${q(w)} || sub_district ~ ${q(w)} || district ~ ${q(w)} || province ~ ${q(w)} || zipcode ~ ${q(w)})`));
    like("contact", "#f_contact");
    like("barcode", "#f_barcode");
    like("code", "#f_code");
    return parts;
  },
  // SabuySoft's screenshot shows the columns up to จำกัดวงเงิน; the rest follow the same order as Supplier
  heads: ["ID", "รหัสลูกค้า", "Barcode", "Name (ชื่อลูกค้า)", "Full Address (ที่อยู่แบบเต็ม)", "Tax Code (เลขผู้เสียภาษี)", "Tel (เบอร์โทรศัพท์)", "Mobile (เบอร์มือถือ)", "FAX", "ชื่อสาขาตามกรมสรรพากร", "Default Contact Name (ชื่อผู้ติดต่อ)", "EMail", "#Credit (วัน)", "#ส่วนลด (%)", "#จำกัดวงเงิน", "#ราคาขาย (ระดับ)", "#เงินที่ชำระล่วงหน้า", "Comment", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
  row: (c) => `<td class="n">${c.legacy_no || ""}</td><td>${esc(c.code)}</td><td>${esc(c.barcode)}</td><td class="nm">${esc(c.name)}</td><td class="addr">${esc(fullAddress(c))}</td><td>${esc(c.tax_id)}</td><td>${esc(c.tel)}</td><td>${esc(c.mobile)}</td><td>${esc(c.fax)}</td>
    <td>${esc(c.rd_branch)}</td><td>${esc(c.contact)}</td><td>${esc(c.email)}</td><td class="n">${c.credit_days || 0}</td><td class="n">${fm(c.discount_pct)}</td><td class="n">${fm(c.credit_limit)}</td><td class="n">${c.price_level || 1}</td><td class="n">${fm(c.advance_cn)}</td>
    <td>${esc(c.comment)}</td>${auditCols(c)}`,
  form: (c) => `<div class="g3">${field("รหัสลูกค้า", "code", c.code)}${field("Barcode", "barcode", c.barcode)}${field("Tax Code (เลขผู้เสียภาษี)", "tax_id", c.tax_id, 'maxlength="13"')}</div>
    <div class="g2">${field("Name (ชื่อลูกค้า)", "name", c.name, "required autofocus")}${field("ชื่อสาขาตามกรมสรรพากร (สำนักงานใหญ่/00001)", "rd_branch", c.rd_branch)}</div>
    ${field("ที่อยู่", "address", c.address)}
    <div class="g3">${field("ตำบล/แขวง", "sub_district", c.sub_district)}${field("อำเภอ/เขต", "district", c.district)}${field("จังหวัด", "province", c.province)}</div>
    <div class="g3">${field("รหัสไปรษณีย์", "zipcode", c.zipcode)}${field("Tel (เบอร์โทรศัพท์)", "tel", c.tel)}${field("Mobile (เบอร์มือถือ)", "mobile", c.mobile)}</div>
    <div class="g3">${field("FAX", "fax", c.fax)}${field("Default Contact Name (ชื่อผู้ติดต่อ)", "contact", c.contact)}${field("EMail", "email", c.email, 'type="email"')}</div>
    <div class="g4">${field("Credit (วัน)", "credit_days", c.credit_days || 0, 'type="number" min="0"')}${field("จำกัดวงเงิน", "credit_limit", c.credit_limit || 0, 'type="number" min="0" step="any"')}${field("ส่วนลด (%)", "discount_pct", c.discount_pct || 0, 'type="number" min="0" max="100" step="any"')}${select("ราคาขาย (ระดับสมาชิก)", "price_level", [1, 2, 3, 4, 5].map((n) => [n, "ราคาขาย " + n]), c.price_level || 1)}</div>
    ${field("Comment", "comment", c.comment)}`,
  tabs: [
    { key: "addr", title: "Shipping Address (สถานที่จัดส่ง)" },
    { key: "contacts", title: "More Contact Name (ชื่อผู้ติดต่อเพิ่มเติม)" },
  ],
  parentField: "customer",
};

export const renderCustomers = (app) => contactWindow(app, CUSTOMER);
export const renderSuppliers = (app) => contactWindow(app, SUPPLIER);

async function contactWindow(app, d) {
  app.className = "full";
  const mgr = auth.isManager;
  app.innerHTML = `<div class="ssp contact ${d.bg}">
    <div class="sfilter">${d.filters}</div>
    <div class="cap"><span>${esc(d.caption)}</span><span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic greenbtn">${ADD} Add (เพิ่ม)</button>
      <button type="button" id="b_edit" class="ic greenbtn">${EDIT} Edit (แก้ไข)</button>
      <button type="button" id="b_cancel" class="ic greenbtn">${DEL} ${d.collection === "customers" ? "Delete" : "Cancel"} (ยกเลิก)</button>
      <button type="button" id="b_cn" class="pink">Manage Advance CN</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
    </div>
    <div class="btnrow"><button type="button" id="b_excel" class="ic greenbtn">${ADD} Add From Excel File (เพิ่มจากไฟล์ Excel)</button></div>
    <div class="cbottom">
      <div class="leftcol"><div class="pic"></div><div class="closecell"><button type="button" id="b_close" class="cancelbtn">⏻ Close</button></div></div>
      <div class="rightcol">
        <div class="tabs">${d.tabs.map((t, i) => `<button type="button" data-tab="${t.key}" class="${i ? "" : "on"}">${esc(t.title)}</button>`).join("")}</div>
        <div class="tpanel">
          <div class="cap"><span id="tcap"></span><span id="tcnt">${count(0)}</span></div>
          <div class="grid" id="tgrid"></div>
          <div class="btnrow" id="tbtns"></div>
        </div>
      </div>
    </div>
  </div>`;

  let items = [];
  let sel = -1;
  let tab = d.tabs[0].key;
  let subs = [];
  let ssel = -1;
  const cur = () => items[sel] || null;
  const guard = () => (mgr ? true : (toast("เฉพาะผู้จัดการ", "err"), false));

  // ---------- main grid ----------
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${d.heads.map(head).join("")}</tr></thead><tbody>${items
      .map((c, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${c.active ? "" : "void"}">${d.row(c)}</tr>`)
      .join("")}</tbody></table>`;
    $("#cnt").textContent = count(items.length);
  };
  const search = async () => {
    const parts = d.filter();
    if ($("#f_status").value) parts.push(`active = ${$("#f_status").value === "1"}`);
    const limit = Number($("#f_limit").value);
    const query = { filter: parts.join(" && "), sort: "name", expand: "created_by,updated_by" };
    items = limit ? (await col(d.collection).list({ ...query, perPage: limit, skipTotal: 1 })).items : await col(d.collection).all(query);
    sel = items.length ? 0 : -1;
    paint();
    await loadSubs();
  };
  const open = async (c) => {
    if (!guard()) return;
    const isNew = !c;
    c = c || { active: true };
    const data = await dialog({
      title: `${isNew ? "Add (เพิ่ม" : "Edit (แก้ไข"}${d.noun})`,
      wide: true,
      body: `<div class="dform" style="display:grid;gap:10px">${d.form(c)}</div>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      onSubmit: (dlg) => formData(dlg.querySelector(".dform")),
    });
    if (!data) return;
    if (data.price_level !== undefined) data.price_level = Number(data.price_level);
    if (isNew) {
      const last = await col(d.collection).list({ sort: "-legacy_no", perPage: 1, skipTotal: 1 });
      const rec = await col(d.collection).create({ ...data, active: true, legacy_no: (last.items[0]?.legacy_no || 0) + 1 });
      $("#f_name").value = rec.name;
    } else await col(d.collection).update(c.id, data);
    toast("บันทึกแล้ว");
    await search();
  };
  const cancel = async () => {
    const c = cur();
    if (!c) return toast(`เลือก${d.noun}ก่อน`, "err");
    if (!guard()) return;
    const msg = c.active ? `ยกเลิก${d.noun} "${c.name}"?` : `"${c.name}" ถูกยกเลิกอยู่ นำกลับมาใช้?`;
    if (!(await confirmBox(msg, c.active ? "ยกเลิก" : "นำกลับมาใช้"))) return;
    await col(d.collection).update(c.id, { active: !c.active });
    await search();
  };
  const selectRow = (i) => {
    if (i === sel) return;
    sel = i;
    $$("#grid tbody tr").forEach((tr) => tr.classList.toggle("sel", +tr.dataset.i === i));
    loadSubs();
  };

  // ---------- tabs: Shipping Address / More Contact Name ----------
  const TABS = {
    addr: {
      collection: "customer_addresses",
      cap: "Shipping Address (สถานที่จัดส่ง)",
      heads: ["ใช้บ่อย", "ID", "ที่อยู่จัดส่ง", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
      row: (r) => `<td class="c">${r.use_default ? "✔" : ""}</td><td class="n">${r.legacy_id || ""}</td><td class="addr">${esc(r.address)}</td>${auditCols(r)}`,
      noun: "ที่จัดส่ง",
      text: "address",
      label: "ที่อยู่จัดส่ง",
      extra: true, // 4 ใช้บ่อย
    },
    contacts: {
      collection: d.parentField + "_contacts",
      cap: "More Contact Name (ชื่อผู้ติดต่อเพิ่มเติม)",
      heads: ["ID", "ชื่อผู้ติดต่อ", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
      row: (r) => `<td class="n">${r.legacy_id || ""}</td><td class="nm">${esc(r.name)}</td>${auditCols(r)}`,
      noun: "ผู้ติดต่อ",
      text: "name",
      label: "ชื่อผู้ติดต่อ",
    },
  };
  const T = () => TABS[tab];
  const paintTab = () => {
    const t = T();
    $("#tcap").textContent = t.cap;
    $("#tbtns").innerHTML = `<button type="button" data-k="1" class="ic greenbtn">${ADD} 1 เพิ่ม${t.noun}</button><button type="button" data-k="2" class="ic greenbtn">${EDIT} 2 แก้ไข${t.noun}</button><button type="button" data-k="3" class="ic greenbtn">${DEL} 3 ยกเลิก${t.noun}</button>${t.extra ? `<button type="button" data-k="4" class="ic greenbtn">4 ใช้บ่อย</button>` : ""}`;
    $("#tgrid").innerHTML = `<table><thead><tr>${t.heads.map(head).join("")}</tr></thead><tbody>${subs
      .map((r, i) => `<tr data-s="${i}" class="${i === ssel ? "sel" : ""} ${r.active ? "" : "void"}">${t.row(r)}</tr>`)
      .join("")}</tbody></table>`;
    $("#tcnt").textContent = count(subs.length);
  };
  async function loadSubs() {
    const c = cur();
    subs = c ? await col(T().collection).all({ filter: `${d.parentField} = ${q(c.id)}`, sort: "legacy_id,created", expand: "created_by,updated_by" }) : [];
    ssel = subs.length ? 0 : -1;
    paintTab();
  }
  const subAction = async (k) => {
    const c = cur();
    if (!c) return toast(`เลือก${d.noun}ก่อน`, "err");
    if (!guard()) return;
    const t = T();
    const r = subs[ssel];
    if (k === "1" || k === "2") {
      if (k === "2" && !r) return toast(`เลือก${t.noun}ก่อน`, "err");
      const v = await dialog({
        title: `${k === "1" ? "เพิ่ม" : "แก้ไข"}${t.noun}: ${c.name}`,
        body: t.text === "address" ? `<label>${t.label}<textarea name="v" rows="4" required autofocus>${esc(k === "2" ? r.address : "")}</textarea></label>` : field(t.label, "v", k === "2" ? r.name : "", "required autofocus"),
        buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
        onSubmit: (dlg) => $("[name=v]", dlg).value.trim(),
      });
      if (!v) return;
      if (k === "2") await col(t.collection).update(r.id, { [t.text]: v });
      else {
        const next = Math.max(0, ...subs.map((x) => x.legacy_id || 0)) + 1;
        await col(t.collection).create({ [d.parentField]: c.id, [t.text]: v, legacy_id: next, active: true, ...(t.extra ? { use_default: !subs.some((x) => x.use_default && x.active) } : {}) });
      }
    } else if (k === "3") {
      if (!r) return toast(`เลือก${t.noun}ก่อน`, "err");
      const msg = r.active ? `ยกเลิก${t.noun}นี้?` : `${t.noun}นี้ถูกยกเลิกอยู่ นำกลับมาใช้?`;
      if (!(await confirmBox(msg, r.active ? "ยกเลิก" : "นำกลับมาใช้"))) return;
      await col(t.collection).update(r.id, { active: !r.active, ...(r.active && r.use_default ? { use_default: false } : {}) });
    } else if (k === "4" && t.extra) {
      if (!r) return toast(`เลือก${t.noun}ก่อน`, "err");
      if (!r.active) return toast("ที่จัดส่งนี้ถูกยกเลิกอยู่", "err");
      for (const x of subs.filter((x) => x.use_default && x.id !== r.id)) await col(t.collection).update(x.id, { use_default: false });
      if (!r.use_default) await col(t.collection).update(r.id, { use_default: true });
    } else return;
    await loadSubs();
  };

  const run = (fn) => () => fn().catch((e) => toast(e.message, "err"));
  $("#b_add").addEventListener("click", run(() => open(null)));
  $("#b_edit").addEventListener("click", run(() => (cur() ? open(cur()) : (toast(`เลือก${d.noun}ก่อน`, "err"), Promise.resolve()))));
  $("#b_cancel").addEventListener("click", run(cancel));
  $("#b_cn").addEventListener("click", () => soon("Manage Advance CN"));
  $("#b_excel").addEventListener("click", () => soon("Add From Excel File"));
  $("#b_search").addEventListener("click", run(search));
  $("#b_close").addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/sell")));
  $(".sfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(search)(); } });
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) selectRow(+tr.dataset.i); });
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-i]") && cur()) run(() => open(cur()))(); });
  $(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b || b.dataset.tab === tab) return;
    tab = b.dataset.tab;
    $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    run(loadSubs)();
  });
  $("#tgrid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-s]");
    if (tr) { ssel = +tr.dataset.s; $$("#tgrid tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.s === ssel)); }
  });
  $("#tbtns").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) run(() => subAction(b.dataset.k))(); });
  const onKey = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open]")) return;
    if (e.target.closest("input, select, textarea")) return;
    if (["1", "2", "3", "4"].includes(e.key)) { e.preventDefault(); run(() => subAction(e.key))(); }
  };
  document.addEventListener("keydown", onKey);
  paint();
  paintTab();
  return () => document.removeEventListener("keydown", onKey);
}
