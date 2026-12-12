// Supplier (เจ้าหนี้) and Customer (ลูกหนี้, ลูกค้า), laid out like SabuySoft's windows:
// search fields on top, the Detail grid, buttons, then the picture box + Close on the left and
// the tabs on the right: More Contact Name (both) and Shipping Address (customers).
// Keys like SabuySoft: 1-3 (customers 1-4) work the buttons of the open tab when not typing in a field.
import { api, auth, col, q } from "../api.js";
import { pagerHtml, makePager, sortableHeads } from "../paging.js";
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
const idNo = (n) => (n ? Number(n).toLocaleString("en-US") : "");
// zero amounts are drawn faint like SabuySoft
const zn = (v, dec = 2) => `<td class="n${Number(v) ? "" : " z"}">${dec ? fm(v) : Number(v || 0)}</td>`;
const auditCols = (r) => `<td>${r.active ? "" : "ยกเลิก"}</td><td>${who(r, "created_by")}</td><td>${when(r.ctime)}</td><td>${who(r, "updated_by")}</td><td>${when(r.utime)}</td>`;

const SUPPLIER = {
  collection: "suppliers",
  noun: "เจ้าหนี้",
  bg: "peach",
  filters: `
    <label class="w3">Supplier Name (ชื่อเจ้าหนี้)<input id="f_name" autofocus></label>
    <label class="w2">Supplier Code<input id="f_code"></label>
    ${select("Limit Search (จำกัดการค้นหา)", "f_limit", [["", "ไม่จำกัดการค้นหา (Unlimit Search Data)"], ["100", "หน้าละ 100 รายการ"], ["500", "หน้าละ 500 รายการ"], ["1000", "หน้าละ 1,000 รายการ"]], "100", 'id="f_limit"').replace("<label>", '<label class="w5">')}
    ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w3">')}`,
  caption: "Supplier Detail (รายการเจ้าหนี้)",
  filter() {
    const parts = [];
    const like = (f, id) => $(id).value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`${f} ~ ${q(w)}`));
    like("name", "#f_name");
    like("code", "#f_code");
    return parts;
  },
  // the field behind each column, for sorting by a click on its head
  sortFields: ["legacy_no", "code", "name", "rd_branch", "contact", "credit_days", "discount_pct", "advance_cn", "po_limit", "tel", "mobile", "fax", "tax_id", "address", "currency", null, "active", "created_by.name", "ctime", "updated_by.name", "utime"],
  heads: ["ID", "รหัสเจ้าหนี้", "ชื่อเจ้าหนี้", "ชื่อสาขาตามกรมสรรพากร", "Default Contact Name (ชื่อผู้ติดต่อ)", "#เครดิต (วัน)", "#ส่วนลด (%)", "#เงินที่ชำระล่วงหน้า", "#วงเงินสั่งซื้อ", "เบอร์โทรศัพท์", "เบอร์มือถือ", "FAX", "เลขผู้เสียภาษี", "ที่อยู่", "Currency (สกุลเงิน)", "ชื่อรูป", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
  row: (c) => `<td class="n">${idNo(c.legacy_no)}</td><td>${esc(c.code)}</td><td class="nm">${esc(c.name)}</td><td>${esc(c.rd_branch)}</td><td>${esc(c.contact)}</td>
    ${zn(c.credit_days, 0)}${zn(c.discount_pct)}${zn(c.advance_cn)}${zn(c.po_limit)}<td>${esc(c.tel)}</td><td>${esc(c.mobile)}</td><td>${esc(c.fax)}</td><td>${esc(c.tax_id)}</td><td class="addr">${esc(c.address)}</td>
    <td>${esc(c.currency || "บาท")}</td><td></td>${auditCols(c)}`,
  // Add new Supplier / Edit Supplier like SabuySoft
  form: (c, isNew, nextId) => `<div class="cf">
    <label class="r">Supplier ID (ID เจ้าหนี้)</label><output class="cf-id">${esc(String(isNew ? nextId : c.legacy_no || ""))}</output><span></span>
    <label class="r req">* Name (ชื่อเจ้าหนี้)</label><input name="name" value="${esc(c.name || "")}" required autofocus class="span2">
    <label class="r">Supplier Code (รหัสเจ้าหนี้)</label><input name="code" value="${esc(c.code || "")}"><span></span>
    <label class="r">Contact Name (ชื่อผู้ติดต่อ)</label><input name="contact" value="${esc(c.contact || "")}" class="span2">
    <label class="r">RD Branch (ชื่อสาขาตามกรมสรรพากร)</label><input name="rd_branch" value="${esc(c.rd_branch || "")}"><span></span>
    <label class="r top">Address (ที่อยู่)</label><textarea name="address" rows="4" class="span2">${esc(c.address || "")}</textarea>
    <button type="button" class="cf-pic" data-soon="Picture Name">Picture Name (ไฟล์รูปภาพ)</button><div class="cf-picname span2"></div>
    <div class="cf-sub span3"><div class="cf-l">
      <label class="r">Tel (เบอร์โทรศัพท์)</label><input name="tel" value="${esc(c.tel || "")}" class="blue">
      <label class="r">Mobile (เบอร์โทรศัพท์มือถือ)</label><input name="mobile" value="${esc(c.mobile || "")}" class="blue">
      <label class="r">Fax (เบอร์โทรสาร)</label><input name="fax" value="${esc(c.fax || "")}" class="blue">
      <label class="r">TaxCode (หมายเลขผู้เสียภาษี)</label><input name="tax_id" value="${esc(c.tax_id || "")}" maxlength="13" class="blue">
      <label class="r">Credit</label><span class="u"><input name="credit_days" type="number" min="0" value="${c.credit_days || 0}" class="n"> วัน</span>
      <label class="r">Discount (ส่วนลด)</label><span class="u"><input name="discount_pct" type="number" min="0" max="100" step="any" value="${Number(c.discount_pct || 0).toFixed(2)}" class="n red"> %</span>
      <label class="r">PO Credit Money (วงเงินสั่งซื้อ)</label><input name="po_limit" type="number" min="0" step="any" value="${Number(c.po_limit || 0).toFixed(2)}" class="n red">
      <label class="r">Currency (สกุลเงิน)</label><select name="currency">${[...new Set(["บาท", c.currency].filter(Boolean))].map((x) => `<option ${x === (c.currency || "บาท") ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
      ${isNew ? "" : `<label class="r">Status (สถานะ)</label><label class="chk"><input type="checkbox" name="not_use" ${c.active === false ? "checked" : ""}> Not use (ไม่ใช้แล้ว)</label>`}
    </div><div class="cf-picbox"></div></div>
  </div>`,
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
    ${select("Limit Search (จำกัดการค้นหา)", "f_limit", [["", "- ไม่จำกัดการค้นหา -"], ["100", "หน้าละ 100 รายการ"], ["500", "หน้าละ 500 รายการ"], ["1000", "หน้าละ 1,000 รายการ"]], "100", 'id="f_limit"').replace("<label>", '<label class="w4">')}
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
  sortFields: ["legacy_no", "code", "barcode", "name", "mobile", "tel", "address", "tax_id", "rd_branch", "contact", "email", "fax", "credit_days", "discount_pct", "credit_limit", "price_level", "advance_cn", "comment", "active", "created_by.name", "ctime", "updated_by.name", "utime"],
  heads: ["ID", "รหัสลูกค้า", "Barcode", "Name (ชื่อลูกค้า)", "Mobile (เบอร์มือถือ)", "Tel (เบอร์โทรศัพท์)", "Full Address (ที่อยู่แบบเต็ม)", "Tax Code (เลขผู้เสียภาษี)", "ชื่อสาขาตามกรมสรรพากร", "Default Contact Name (ชื่อผู้ติดต่อ)", "EMail", "FAX", "#Credit (วัน)", "#ส่วนลด (%)", "#จำกัดวงเงิน", "#ราคาขาย (ระดับ)", "#เงินที่ชำระล่วงหน้า", "Comment", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
  row: (c) => `<td class="n">${idNo(c.legacy_no)}</td><td>${esc(c.code)}</td><td>${esc(c.barcode)}</td><td class="nm">${esc(c.name)}</td><td>${esc(c.mobile)}</td><td>${esc(c.tel)}</td><td class="addr">${esc(fullAddress(c))}</td><td>${esc(c.tax_id)}</td>
    <td>${esc(c.rd_branch)}</td><td>${esc(c.contact)}</td><td>${esc(c.email)}</td><td>${esc(c.fax)}</td>${zn(c.credit_days, 0)}${zn(c.discount_pct)}${zn(c.credit_limit)}<td class="n">${c.price_level || 1}</td>${zn(c.advance_cn)}
    <td>${esc(c.comment)}</td>${auditCols(c)}`,
  // Add new Customer / Edit Customer like SabuySoft (tab Detail 1; Detail 2 is waiting for its screenshot)
  form: (c, isNew, nextId) => `<div class="cf-tabs"><button type="button" class="on">Detail 1</button><button type="button" data-soon="Detail 2">Detail 2</button></div><div class="cf cust">
    <label class="r req">* Name (ชื่อลูกค้า)</label><input name="name" value="${esc(c.name || "")}" required autofocus class="span3"><span class="cf-idl">ID <output class="cf-id">${esc(String(isNew ? nextId : c.legacy_no || ""))}</output></span>
    <label class="r">Customer Code (รหัสลูกค้า)</label><input name="code" value="${esc(c.code || "")}"><span class="cf-two"><label class="r">Barcode</label><input name="barcode" value="${esc(c.barcode || "")}"></span><span class="cf-two span2"><label class="r">EMail</label><input name="email" type="email" value="${esc(c.email || "")}"></span>
    <label class="r">Default Contact Name (ชื่อผู้ติดต่อ)</label><input name="contact" value="${esc(c.contact || "")}"><label class="r span1">RD Branch (ชื่อสาขาตามกรมสรรพากร)</label><input name="rd_branch" value="${esc(c.rd_branch || "")}" class="span2">
    <label class="r top">Full Address (ที่อยู่แบบเต็ม)</label><textarea name="address" rows="2" class="span4">${esc(fullAddress(c))}</textarea>
    <button type="button" class="cf-pic pink" data-soon="Picture Name">Picture Name (ไฟล์รูปภาพ)</button><div class="cf-picname span4"></div>
    <div class="cf-sub span5"><div class="cf-l2">
      <label class="r">Delivery (การขนส่ง - ในประเทศ)</label><select name="delivery" class="span3"><option value="">ไม่ระบุการขนส่ง</option>${c.delivery ? `<option selected>${esc(c.delivery)}</option>` : ""}</select>
      <label class="r">Tel (เบอร์โทรศัพท์)</label><input name="tel" value="${esc(c.tel || "")}"><label class="r">Mobile (มือถือ)</label><input name="mobile" value="${esc(c.mobile || "")}">
      <label class="r">Fax</label><input name="fax" value="${esc(c.fax || "")}"><label class="r">Tax (เลขผู้เสียภาษี)</label><input name="tax_id" value="${esc(c.tax_id || "")}" maxlength="13">
      <label class="r">Birthday (วันเกิด) <input type="checkbox" id="cf_bd" ${c.birthday ? "checked" : ""}></label><input type="date" name="birthday" value="${esc((c.birthday || "").slice(0, 10))}" ${c.birthday ? "" : "disabled"}><span></span><span></span>
      <label class="r">Price Type (ช่องราคาขาย)</label><select name="price_level">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === (c.price_level || 1) ? "selected" : ""}>ราคาขาย ${n}</option>`).join("")}</select><span></span><button type="button" class="cf-exp" data-soon="ตั้งค่าวันหมดอายุตามระดับสมาชิก">ตั้งค่าวันหมดอายุตามระดับสมาชิก</button>
      <label class="r">Level (ระดับสมาชิก)</label><select name="member_level"><option value="">ไม่เป็นสมาชิก</option>${c.member_level ? `<option selected>${esc(c.member_level)}</option>` : ""}</select><label class="r">Member Expire</label><input type="date" name="member_expire" value="${esc((c.member_expire || "").slice(0, 10))}">
      <label class="r">Bill Discount (ส่วนลดท้ายบิล)</label><span class="u"><input name="discount_pct" type="number" min="0" max="100" step="any" value="${Number(c.discount_pct || 0).toFixed(2)}" class="n red"> %</span><label class="r">Credit</label><span class="u"><input name="credit_days" type="number" min="0" value="${c.credit_days || 0}" class="n"> วัน</span>
      <label class="r">Limit Credit Money (จำกัดวงเงินเครดิต) <input type="checkbox" name="limit_credit" id="cf_lc" ${c.limit_credit || c.credit_limit > 0 ? "checked" : ""}></label><input name="credit_limit" type="number" min="0" step="any" value="${Number(c.credit_limit || 0).toFixed(2)}" class="n" ${c.limit_credit || c.credit_limit > 0 ? "" : "disabled"}><span></span><span></span>
    </div><div class="cf-picbox"></div></div>
    <label class="r top">Comment (หมายเหตุ)</label><textarea name="comment" rows="5" class="span4">${esc(c.comment || "")}</textarea>
    <label class="chk cf-emp"><input type="checkbox" name="employee" ${c.employee ? "checked" : ""}> Employee (เป็นลูกจ้างของบริษัท)</label>
    ${isNew ? "" : `<label class="r">Status (สถานะ)</label><label class="chk span3"><input type="checkbox" name="not_use" ${c.active === false ? "checked" : ""}> Not use (ไม่ใช้แล้ว)</label>`}
  </div>`,
  tabs: [
    { key: "addr", title: "Shipping Address (สถานที่จัดส่ง)" },
    { key: "contacts", title: "More Contact Name (ชื่อผู้ติดต่อเพิ่มเติม)" },
  ],
  parentField: "customer",
};

// Add new / Edit Customer or Supplier like SabuySoft. Also used by the Select Customer / Select Supplier
// windows on the Sell and Buy screens. Returns the saved record, or null.
export async function editContact(collection, c) {
  const d = collection === "customers" ? CUSTOMER : SUPPLIER;
  const isCust = collection === "customers";
  const isNew = !c;
  c = c || { active: true };
  const last = isNew ? await col(d.collection).list({ sort: "-legacy_no", perPage: 1, skipTotal: 1, fields: "legacy_no" }) : null;
  const nextId = (last?.items[0]?.legacy_no || 0) + 1;
  const data = await dialog({
    title: isCust ? (isNew ? "เพิ่มรายการลูกค้า ( Add new Customer )" : "แก้ไขรายการลูกค้า ( Edit Customer )") : isNew ? "เพิ่มรายการเจ้าหนี้ ( Add new Supplier )" : "แก้ไขรายการเจ้าหนี้ ( Edit Supplier )",
    wide: true,
    body: `<div class="dform">${d.form(c, isNew, nextId)}</div>`,
    buttons: [{ label: isNew ? "✔ OK (เพิ่ม)" : "✔ OK (แก้ไข)", cls: "p pe-ok", submit: true }, { label: isNew && isCust ? "✖ Close" : "✖ Cancel", value: null, cls: "pe-close" }],
    onOpen(dlg) {
      dlg.classList.add("cfdlg", isCust ? "cust" : "sup");
      dlg.querySelectorAll("[data-soon]").forEach((b) => b.addEventListener("click", () => soon(b.dataset.soon)));
      const bd = dlg.querySelector("#cf_bd");
      bd?.addEventListener("change", () => (dlg.querySelector("[name=birthday]").disabled = !bd.checked));
      const lc = dlg.querySelector("#cf_lc");
      lc?.addEventListener("change", () => (dlg.querySelector("[name=credit_limit]").disabled = !lc.checked));
      dlg.querySelectorAll("input.n").forEach((i) => i.addEventListener("focus", () => i.select()));
    },
    onSubmit: (dlg) => formData(dlg.querySelector(".dform")),
  });
  if (!data) return null;
  if (data.price_level !== undefined) data.price_level = Number(data.price_level);
  if ("not_use" in data) { data.active = !data.not_use; delete data.not_use; }
  if (isCust) {
    // one Full Address box like SabuySoft: the old split parts are folded into it
    Object.assign(data, { sub_district: "", district: "", province: "", zipcode: "" });
    if (!data.limit_credit) data.credit_limit = 0;
    data.birthday = data.birthday || "";
    data.member_expire = data.member_expire || "";
  }
  const rec = isNew ? await col(d.collection).create({ ...data, active: true, legacy_no: nextId }) : await col(d.collection).update(c.id, data);
  toast("บันทึกแล้ว");
  return rec;
}

export const renderCustomers = (app) => contactWindow(app, CUSTOMER);
export const renderSuppliers = (app) => contactWindow(app, SUPPLIER);

async function contactWindow(app, d) {
  app.className = "full";
  const isCust = d.collection === "customers";
  const mgr = isCust ? auth.can("AddCustomer") || auth.can("EditCustomer") : auth.can("AddSupplier") || auth.can("EditSupplier");
  app.innerHTML = `<div class="ssp contact ${d.bg}">
    <div class="sfilter">${d.filters}</div>
    <div class="cap"><span>${esc(d.caption)}</span>${pagerHtml("cpager")}<span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic greenbtn">${ADD} Add (เพิ่ม)</button>
      <button type="button" id="b_edit" class="ic greenbtn">${EDIT} Edit (แก้ไข)</button>
      <button type="button" id="b_cancel" class="ic greenbtn">${DEL} ${d.collection === "customers" ? "Delete" : "Cancel"} (ยกเลิก)</button>
      <button type="button" id="b_cn" class="pink">Manage Advance CN</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
    </div>
    <div class="btnrow"><button type="button" id="b_excel" class="ic greenbtn">${ADD} Add From Excel File (เพิ่มจากไฟล์ Excel)</button>${
      isCust && auth.can("CancelCustomer") ? `<button type="button" id="b_dup" class="xbtn" title="AmnatPOS (ไม่มีใน SabuySoft)">ตรวจข้อมูลซ้ำ / รวมลูกค้า</button>` : ""
    }</div>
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
  const guard = () => (mgr ? true : (toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"), false));

  // ---------- main grid ----------
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${d.heads.map(head).join("")}</tr></thead><tbody>${items
      .map((c, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${c.active ? "" : "void"}">${d.row(c)}</tr>`)
      .join("")}</tbody></table>`;
    $("#cnt").textContent = count(total);
    sorter.mark();
  };
  const sorter = sortableHeads($("#grid"), () => d.sortFields, (sort) => {
    if (!lastQuery) return;
    lastQuery.sort = sort || "name";
    loadPage(1).catch((e) => toast(e.message, "err"));
  });
  // paging: the limit is the page size (default 100), so a long list never loads all at once
  let total = 0;
  let lastQuery = null;
  const pager = makePager("cpager", (n) => loadPage(n).catch((e) => toast(e.message, "err")), $("#grid"));
  const loadPage = async (n) => {
    const limit = Number($("#f_limit").value);
    if (limit) {
      const r = await col(d.collection).list({ ...lastQuery, page: n, perPage: limit });
      items = r.items;
      total = r.totalItems;
      pager.set(r.page, r.totalPages);
    } else {
      items = await col(d.collection).all(lastQuery);
      total = items.length;
      pager.set(1, 1);
    }
    sel = items.length ? 0 : -1;
    paint();
    $("#grid").scrollTop = 0;
    await loadSubs();
  };
  const search = async () => {
    const parts = d.filter();
    if ($("#f_status").value) parts.push(`active = ${$("#f_status").value === "1"}`);
    lastQuery = { filter: parts.join(" && "), sort: sorter.sort() || "name", expand: "created_by,updated_by" };
    await loadPage(1);
  };
  const open = async (c) => {
    if (!guard()) return;
    const rec = await editContact(d.collection, c);
    if (!rec) return;
    if (!c) $("#f_name").value = rec.name;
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
  $("#b_dup")?.addEventListener("click", run(() => duplicateWindow(() => (items.length ? search() : null))));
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
  // like SabuySoft: the list is filled as soon as the window opens (first page, sorted by name)
  search().catch((e) => toast(e.message, "err"));
  return () => document.removeEventListener("keydown", onKey);
}

// ---------- duplicate customers (AmnatPOS) ----------
// The manager ticks which things must match (name, tax id, phone); a group is the customers that match on all of them.
// Groups are never chained together (A~B by phone and B~C by name does not make A~C): chaining once put 15 unrelated
// customers in one group. The most recently updated record still in use is the main one (หลัก) by default.
const TITLE = /^(นางสาว|น\.ส\.|นาย|นาง|คุณ|ร้าน)\s*/;
const normName = (n) =>
  String(n || "")
    .replace(/\(?\s*สำนักงานใหญ่\s*\)?/g, "")
    .replace(/ห้างหุ้นส่วนจำกัด|ห้างหุ้นส่วน|หจก\.?|บริษัท|บจก\.?|จำกัด|\(มหาชน\)|มหาชน/g, "")
    .trim()
    .replace(TITLE, "") // a title only at the start: "บ้านคุณนายปอย" must stay as it is
    .replace(/[\s.,\-]/g, "")
    .toLowerCase();
const normBranch = (b) => {
  const s = String(b || "").replace(/\s/g, "");
  return !s || /สำนักงานใหญ่|^0+$/.test(s) ? "HQ" : s.replace(/^สาขา(ที่)?/, "").replace(/^0+/, "");
};
const phones = (c) => [c.tel, c.mobile].flatMap((t) => String(t || "").split(/[,/]/)).map((t) => t.replace(/\D/g, "")).filter((t) => t.length >= 9);
const stamp = (c) => c.utime || c.updated || "";
const taxKey = (c) => {
  const tax = String(c.tax_id || "").replace(/\D/g, "");
  return tax.length >= 10 ? `${tax}:${normBranch(c.rd_branch)}` : "";
};

/** What `c` has in common with `main`: a list of reasons, and whether that is enough to tick "รวม" by default. */
export function sameAs(main, c) {
  const out = [];
  const t = taxKey(c);
  if (t && t === taxKey(main)) out.push("เลขผู้เสียภาษี");
  const n = normName(c.name);
  if (n.length >= 2 && n === normName(main.name)) out.push("ชื่อ");
  const mp = new Set(phones(main));
  if (phones(c).some((p) => mp.has(p))) out.push("เบอร์โทร");
  return { why: out, sure: out.includes("เลขผู้เสียภาษี") || out.length >= 2 };
}

/**
 * Groups of customers that match on EVERY ticked condition (crit: { name, tax, phone }).
 * A group is the customers sharing one same value for each ticked field; groups are never chained together.
 */
export async function findDuplicates(crit = { name: true, tax: false, phone: true }) {
  if (!crit.name && !crit.tax && !crit.phone) return [];
  const list = (await col("customers").all({ filter: 'merged_into = ""', sort: "legacy_no" })).filter((c) => c.name);
  const byKey = new Map(); // key -> Set of indexes
  list.forEach((c, i) => {
    let keys = [""];
    if (crit.tax) {
      const t = taxKey(c);
      if (!t) return;
      keys = keys.map((k) => `${k}|t:${t}`);
    }
    if (crit.name) {
      const n = normName(c.name);
      if (n.length < 2) return;
      keys = keys.map((k) => `${k}|n:${n}`);
    }
    if (crit.phone) {
      const ps = [...new Set(phones(c))];
      if (!ps.length) return;
      keys = keys.flatMap((k) => ps.map((p) => `${k}|p:${p}`));
    }
    keys.forEach((k) => (byKey.get(k) || byKey.set(k, new Set()).get(k)).add(i));
  });
  const sets = new Map(); // the same customers found through two phone numbers are one group
  for (const set of byKey.values()) {
    if (set.size < 2) continue;
    const id = [...set].sort((a, b) => a - b).join(",");
    if (!sets.has(id)) sets.set(id, [...set]);
  }
  const reasons = [crit.tax && "เลขผู้เสียภาษีเดียวกัน", crit.name && "ชื่อเหมือนกัน", crit.phone && "เบอร์โทรเดียวกัน"].filter(Boolean);
  return [...sets.values()]
    .map((idx) => ({ members: idx.map((i) => list[i]).sort((a, b) => b.active - a.active || stamp(b).localeCompare(stamp(a))), reasons })) // a cancelled record is never the default main one
    .sort((a, b) => (a.members[0].legacy_no || 0) - (b.members[0].legacy_no || 0));
}

async function duplicateWindow(onDone) {
  const crit = { name: true, tax: false, phone: true };
  let groups = [];
  let counts = new Map();
  const load = async () => {
    groups = await findDuplicates(crit);
    // bill counts in one request (one request per customer overloaded the browser: "Failed to fetch")
    counts = new Map(Object.entries(await api("/pos/customers/sale-counts", { method: "POST", body: { ids: groups.flatMap((g) => g.members.map((c) => c.id)) } })));
  };
  await load();
  const paint = (dlg) => {
    $(".dupbody", dlg).innerHTML = groups.length
      ? groups
          .map(
            (g, gi) => `<fieldset class="dupg" data-g="${gi}"><legend>กลุ่มที่ ${gi + 1} · ${esc(g.reasons.join(", "))}</legend>
          <table><thead><tr><th>หลัก</th><th>รวม</th><th>ตรงกับหลัก</th><th>ID</th><th>ชื่อลูกค้า</th><th>เลขผู้เสียภาษี</th><th>สาขา</th><th>โทร / มือถือ</th><th>ที่อยู่</th><th class="n">บิล</th><th>Update Time</th></tr></thead><tbody>
          ${g.members
            .map(
              (c, i) => `<tr class="${c.active ? "" : "void"}"><td class="c"><input type="radio" name="keep${gi}" value="${c.id}" ${i === 0 ? "checked" : ""}></td><td class="c"><input type="checkbox" value="${c.id}" ${i === 0 ? "disabled" : "checked"}></td>
              <td class="why">${i === 0 ? "—" : esc(sameAs(g.members[0], c).why.join(", "))}</td><td class="n">${c.legacy_no || ""}</td><td>${esc(c.name)}</td><td>${esc(c.tax_id)}</td><td>${esc(c.rd_branch)}</td><td>${esc([c.tel, c.mobile].filter(Boolean).join(" / "))}</td><td class="addr">${esc(fullAddress(c))}</td><td class="n">${counts.get(c.id) || 0}</td><td>${when(stamp(c))}</td></tr>`
            )
            .join("")}</tbody></table>
          <div class="row"><span class="mut">ข้อมูลหลักตั้งเป็นรายการที่แก้ไขล่าสุดไว้ให้ เปลี่ยนได้ · ไม่ใช่คนเดียวกันให้เอาเครื่องหมาย "รวม" ออก</span><button type="button" class="p" data-merge="${gi}">รวมกลุ่มนี้</button></div></fieldset>`
          )
          .join("")
      : `<p>${crit.name || crit.tax || crit.phone ? "ไม่พบข้อมูลลูกค้าที่ซ้ำกันตามเงื่อนไขที่ติ๊ก" : "ติ๊กเงื่อนไขอย่างน้อย 1 ข้อ"}</p>`;
    const n = groups.reduce((a, g) => a + g.members.length - 1, 0);
    $(".dupcount", dlg).textContent = `${groups.length} กลุ่ม (รวมได้ ${n} รายการ)`;
    $("#dupall", dlg).disabled = !groups.length;
  };
  // merge every group as ticked on screen, one group after another; a customer already merged in this run is skipped
  const mergeAll = async (dlg) => {
    const plan = $$(".dupg", dlg)
      .map((fs) => ({ keep: $("input[type=radio]:checked", fs)?.value, merge: $$("input[type=checkbox]:checked", fs).map((x) => x.value) }))
      .filter((p) => p.keep && p.merge.length);
    const total = plan.reduce((a, p) => a + p.merge.length, 0);
    if (!total) return toast('ไม่มีรายการที่ติ๊ก "รวม"', "err");
    const what = [crit.name && "ชื่อ", crit.tax && "เลขผู้เสียภาษี", crit.phone && "เบอร์โทร"].filter(Boolean).join(" + ");
    if (!(await confirmBox(`รวมทั้งหมด ${plan.length} กลุ่ม ${total} รายการ (ตรงกัน: ${what})?\nบิลและที่อยู่จะย้ายไปที่ข้อมูลหลักของแต่ละกลุ่ม รายการที่รวมจะถูกยกเลิก (ไม่ลบ)`, "รวมทั้งหมด"))) return;
    const btn = $("#dupall", dlg);
    btn.disabled = true;
    const gone = new Set();
    let done = 0, moved = 0, failed = 0;
    for (const p of plan) {
      const merge = p.merge.filter((id) => id !== p.keep && !gone.has(id));
      if (gone.has(p.keep) || !merge.length) continue;
      try {
        const r = await api("/pos/customers/merge", { method: "POST", body: { keep: p.keep, merge } });
        merge.forEach((id) => gone.add(id));
        done += merge.length;
        moved += r.moved || 0;
      } catch {
        failed++;
      }
      btn.textContent = `กำลังรวม ${done}/${total}`;
    }
    btn.textContent = "รวมทั้งหมด";
    toast(`รวมแล้ว ${done} รายการ ย้ายข้อมูลที่เกี่ยวข้อง ${moved} รายการ${failed ? ` · ไม่สำเร็จ ${failed} กลุ่ม` : ""}`, failed ? "err" : undefined);
    await load();
    paint(dlg);
    onDone?.();
  };
  await dialog({
    title: "ตรวจข้อมูลลูกค้าซ้ำ / รวมข้อมูล",
    wide: true,
    body: `<div class="dupcrit">ถือว่าซ้ำเมื่อตรงกันทุกข้อที่ติ๊ก:
        <label><input type="checkbox" data-crit="name" checked> 1. ชื่อลูกค้า</label>
        <label><input type="checkbox" data-crit="tax"> 2. เลขผู้เสียภาษี (+สาขา)</label>
        <label><input type="checkbox" data-crit="phone" checked> 3. เบอร์โทร</label>
        <span class="mut">พบ <b class="dupcount"></b></span>
        <button type="button" id="dupall" class="p">รวมทั้งหมด</button></div>
      <p class="mut">ชื่อไม่นับ บริษัท/จำกัด/หจก. และคำนำหน้าต้นชื่อ · รวมแล้ว บิลเก่า ที่อยู่จัดส่ง และผู้ติดต่อ ย้ายไปอยู่ที่ข้อมูลหลัก ช่องที่ข้อมูลหลักว่างอยู่จะเติมจากรายการที่รวม ส่วนรายการที่รวมจะถูกยกเลิก (ไม่ลบ) · "รวมทั้งหมด" รวมทุกกลุ่มตามที่ติ๊ก "หลัก" และ "รวม" ไว้บนจอ</p><div class="dupbody"></div>`,
    buttons: [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      paint(dlg);
      dlg.addEventListener("change", async (e) => {
        if (e.target.matches("[data-crit]")) {
          crit[e.target.dataset.crit] = e.target.checked;
          $$("[data-crit]", dlg).forEach((x) => (x.disabled = true));
          $(".dupbody", dlg).innerHTML = "<p>กำลังค้นหา...</p>";
          try { await load(); } catch (err) { toast(err.message, "err"); }
          $$("[data-crit]", dlg).forEach((x) => (x.disabled = false));
          return paint(dlg);
        }
        if (!e.target.matches("input[type=radio]")) return;
        const fs = e.target.closest("fieldset");
        const g = groups[+fs.dataset.g];
        const main = g.members.find((c) => c.id === e.target.value);
        $$("tbody tr", fs).forEach((tr) => {
          const cb = $("input[type=checkbox]", tr);
          const c = g.members.find((m) => m.id === cb.value);
          const isMain = c === main;
          const m = sameAs(main, c);
          if (cb.disabled && !isMain) cb.checked = true; // the old main one joins the merge
          if (isMain) cb.checked = false;
          cb.disabled = isMain;
          $(".why", tr).textContent = isMain ? "—" : m.why.join(", ");
        });
      });
      dlg.addEventListener("click", async (e) => {
        if (e.target.closest("#dupall")) return mergeAll(dlg);
        const b = e.target.closest("[data-merge]");
        if (!b) return;
        const g = groups[+b.dataset.merge];
        const fs = b.closest("fieldset");
        const keep = $("input[type=radio]:checked", fs).value;
        const merge = $$("input[type=checkbox]:checked", fs).map((x) => x.value).filter((x) => x !== keep);
        if (!merge.length) return toast('ติ๊ก "รวม" อย่างน้อย 1 รายการ', "err");
        const k = g.members.find((c) => c.id === keep);
        if (!(await confirmBox(`รวม ${merge.length} รายการ เข้ากับ "${k.name}" (ID ${k.legacy_no})?\nบิลและที่อยู่จะย้ายไปที่ข้อมูลหลัก`, "รวมข้อมูล"))) return;
        try {
          b.disabled = true;
          const r = await api("/pos/customers/merge", { method: "POST", body: { keep, merge } });
          toast(`รวมแล้ว ย้ายข้อมูลที่เกี่ยวข้อง ${r.moved} รายการ`);
          await load();
          paint(dlg);
          onDone?.();
        } catch (err) {
          b.disabled = false;
          toast(err.message, "err");
        }
      });
    },
  });
}
