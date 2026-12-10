// Data > Product Extended (ส่วนเพิ่มเติมของสินค้า), laid out like SabuySoft's windows:
// Product Group (กลุ่มสินค้า), Brand (ยี่ห้อสินค้า), Unit (หน่วย), Set Reorder Point (กำหนดจุดสั่งซื้อ / ตั้งเตือนสินค้าใกล้หมด)
import { auth, col, q } from "../api.js";
import { $, $$, esc, fm, fq, thDate, dialog, toast, field, select, confirmBox } from "../ui.js";
import { branches, myBranch } from "../branch.js";
import { pickProduct } from "../pick.js";
import { pagerHtml, makePager, sortableHeads } from "../paging.js";

const STATUS = [["1", "ดูเฉพาะที่ใช้อยู่"], ["0", "ดูเฉพาะที่ยกเลิก"], ["", "ดูทั้งหมด"]];
const when = (iso) => (iso ? thDate(iso) : "");
const who = (r, k) => esc(r.expand?.[k]?.name || "");
const count = (n) => `${n.toLocaleString("th-TH")} รายการ`;
const head = (h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
const ADD = '<i class="g">✚</i>';
const EDIT = "<i>✎</i>";
const DEL = '<i class="r">✖</i>';
const SEARCH = "🔍";

// ---------- Product Group / Brand (same window, different words) ----------
const GROUP = { collection: "product_groups", nameLabel: "Product Group Name (ชื่อกลุ่มสินค้า)", caption: "Product Group Detail (รายการกลุ่มสินค้า)", nameHead: "ชื่อกลุ่มสินค้า", noun: "กลุ่มสินค้า" };
const BRAND = { collection: "brands", nameLabel: "Brand Name (ชื่อยี่ห้อ)", caption: "Brand Detail (รายการยี่ห้อสินค้า)", nameHead: "ชื่อยี่ห้อสินค้า", noun: "ยี่ห้อสินค้า" };
export const renderGroups = (app) => masterPage(app, GROUP);
export const renderBrands = (app) => masterPage(app, BRAND);

async function masterPage(app, d) {
  app.className = "full";
  const mgr = d.collection === "brands" ? auth.can("AddBrand") || auth.can("EditCancelBrand") : auth.can("AddProductGroup") || auth.can("EditCancelProductGroup");
  app.innerHTML = `<div class="ssp grey">
    <div class="sfilter">
      <label class="w3">${esc(d.nameLabel)}<input id="f_name" autofocus></label>
      ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w3">')}
    </div>
    <div class="cap"><span>${esc(d.caption)}</span><span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic">${ADD} Add (เพิ่ม${d.noun})</button>
      <button type="button" id="b_edit" class="ic">${EDIT} Edit (แก้ไข${d.noun})</button>
      <button type="button" id="b_cancel" class="ic">${DEL} Cancel (ยกเลิก${d.noun})</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">${SEARCH} Search (ค้นหา)</button>
    </div>
  </div>`;
  let items = [];
  let sel = -1;
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${["ID", d.nameHead, "Status", "Create Time", "Create Officer", "Update Time", "Update Officer"].map(head).join("")}</tr></thead><tbody>${items
      .map((r, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${r.active ? "" : "void"}"><td class="n">${r.legacy_id || ""}</td><td class="nm">${esc(r.name)}</td><td>${r.active ? "" : "ยกเลิก"}</td><td>${when(r.ctime)}</td><td>${who(r, "created_by")}</td><td>${when(r.utime)}</td><td>${who(r, "updated_by")}</td></tr>`)
      .join("")}</tbody></table>`;
    $("#cnt").textContent = count(items.length);
  };
  const search = async () => {
    const parts = [];
    $("#f_name").value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`name ~ ${q(w)}`));
    if ($("#f_status").value) parts.push(`active = ${$("#f_status").value === "1"}`);
    items = await col(d.collection).all({ filter: parts.join(" && "), sort: "name", expand: "created_by,updated_by" });
    sel = items.length ? 0 : -1;
    paint();
  };
  const ask = (title, value = "") =>
    dialog({
      title,
      body: field(d.nameHead, "name", value, "required autofocus"),
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      onSubmit: (dlg) => $("[name=name]", dlg).value.trim(),
    });
  const guard = () => (mgr ? true : (toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"), false));
  const add = async () => {
    if (!guard()) return;
    const name = await ask(`เพิ่ม${d.noun}`);
    if (!name) return;
    const last = await col(d.collection).list({ sort: "-legacy_id", perPage: 1, skipTotal: 1 });
    await col(d.collection).create({ name, active: true, legacy_id: (last.items[0]?.legacy_id || 0) + 1 });
    toast(`เพิ่ม${d.noun}แล้ว`);
    $("#f_name").value = name;
    await search();
  };
  const edit = async () => {
    const r = items[sel];
    if (!r) return toast(`เลือก${d.noun}ก่อน`, "err");
    if (!guard()) return;
    const name = await ask(`แก้ไข${d.noun}`, r.name);
    if (!name) return;
    await col(d.collection).update(r.id, { name });
    await search();
  };
  const cancel = async () => {
    const r = items[sel];
    if (!r) return toast(`เลือก${d.noun}ก่อน`, "err");
    if (!guard()) return;
    if (r.active) {
      if (!(await confirmBox(`ยกเลิก${d.noun} "${r.name}"?`, "ยกเลิก"))) return;
      await col(d.collection).update(r.id, { active: false });
    } else {
      if (!(await confirmBox(`"${r.name}" ถูกยกเลิกอยู่ นำกลับมาใช้?`, "นำกลับมาใช้"))) return;
      await col(d.collection).update(r.id, { active: true });
    }
    await search();
  };
  const run = (fn) => () => fn().catch((e) => toast(e.message, "err"));
  $("#b_add").addEventListener("click", run(add));
  $("#b_edit").addEventListener("click", run(edit));
  $("#b_cancel").addEventListener("click", run(cancel));
  $("#b_search").addEventListener("click", run(search));
  $(".sfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(search)(); } });
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (tr) { sel = +tr.dataset.i; $$("#grid tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.i === sel)); }
  });
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-i]")) run(edit)(); });
  paint();
}

// ---------- Unit ----------
export async function renderUnits(app) {
  app.className = "full";
  const mgr = auth.can("Unit");
  app.innerHTML = `<div class="ssp khaki">
    <div class="sfilter">
      <label class="w3">Unit Name (ชื่อหน่วย)<input id="f_name" autofocus></label>
      <div class="note">การลบหน่วยในหน้านี้ จะไม่มีผลกับหน่วยที่เคยกำหนดให้กับสินค้าไปแล้ว</div>
    </div>
    <div class="cap"><span>Unit Detail (รายการ หน่วย)</span><span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic">${ADD} Add (เพิ่มหน่วย)</button>
      <button type="button" id="b_del" class="ic pinkbtn">${DEL} Delete (ลบหน่วย)</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">${SEARCH} Search (ค้นหา)</button>
    </div>
  </div>`;
  let items = [];
  let sel = -1;
  const paint = () => {
    $("#grid").innerHTML = `<table class="narrow"><thead><tr><th>หน่วย</th></tr></thead><tbody>${items.map((r, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""}"><td>${esc(r.name)}</td></tr>`).join("")}</tbody></table>`;
    $("#cnt").textContent = count(items.length);
  };
  const search = async () => {
    const w = $("#f_name").value.trim();
    items = await col("units").all({ filter: w ? `name ~ ${q(w)}` : "", sort: "name" });
    sel = items.length ? 0 : -1;
    paint();
  };
  const add = async () => {
    if (!mgr) return toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err");
    const name = await dialog({
      title: "เพิ่มหน่วย",
      body: field("หน่วย", "name", "", 'required autofocus maxlength="40"'),
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      onSubmit: (dlg) => $("[name=name]", dlg).value.trim(),
    });
    if (!name) return;
    if (await col("units").first(`name = ${q(name)}`)) return toast("มีหน่วยนี้อยู่แล้ว", "err");
    await col("units").create({ name });
    await search();
  };
  const del = async () => {
    const r = items[sel];
    if (!r) return toast("เลือกหน่วยก่อน", "err");
    if (!mgr) return toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err");
    if (!(await confirmBox(`ลบหน่วย "${r.name}"?`, "ลบ"))) return;
    await col("units").remove(r.id);
    await search();
  };
  const run = (fn) => () => fn().catch((e) => toast(e.message, "err"));
  $("#b_add").addEventListener("click", run(add));
  $("#b_del").addEventListener("click", run(del));
  $("#b_search").addEventListener("click", run(search));
  $("#f_name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(search)(); } });
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (tr) { sel = +tr.dataset.i; $$("#grid tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.i === sel)); }
  });
  await search(); // SabuySoft lists every unit when the window opens
}

// ---------- Set Reorder Point ----------
export async function renderReorder(app) {
  app.className = "full";
  const mgr = auth.can("ProductAlert");
  const [groups, brands, list, mine] = await Promise.all([col("product_groups").all({ sort: "name" }), col("brands").all({ sort: "name" }), branches(), myBranch()]);
  const opt = (l, none) => [["", none], ...l.map((x) => [x.id, x.name])];
  const brOpts = (mgr ? list : list.filter((b) => b.id === mine?.id)).map((b) => [b.id, b.name]);
  app.innerHTML = `<div class="ssp green">
    <div class="sfilter">
      <label class="w3">Product Name (ชื่อสินค้า)<input id="f_name" autofocus></label>
      <label class="w2">Product Code<input id="f_code"></label>
      <label class="w2">Barcode หลัก<input id="f_barcode"></label>
      <label class="w2">Supplier หลัก<input id="f_supplier"></label>
      ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w2">')}
      <span class="br"></span>
      ${select("Product Group (กลุ่มสินค้า)", "f_group", opt(groups, "- ไม่ระบุกลุ่มสินค้า -"), "", 'id="f_group"').replace("<label>", '<label class="w3">')}
      ${select("Brand (ยี่ห้อสินค้า)", "f_brand", opt(brands, "- ไม่ระบุยี่ห้อ -"), "", 'id="f_brand"').replace("<label>", '<label class="w3">')}
      ${select("Branch (สาขา)", "f_branch", brOpts, mine?.id || "", 'id="f_branch"').replace("<label>", '<label class="w5">')}
    </div>
    <div class="cap"><span>Product Reorder Point Detail (รายการสินค้าที่มีกำหนดจุดสั่งซื้อ / ตั้งเตือนเมื่อใกล้หมด) <b class="brname" id="brname"></b></span>${pagerHtml("rpager")}<span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic">${ADD} Add (เพิ่มรายการ)</button>
      <button type="button" id="b_excel" class="ic">${ADD} เพิ่ม / แก้ไข จาก Excel</button>
      <button type="button" id="b_mark" class="yellow">Mark Cancel (ทำเครื่องหมายยกเลิก)</button>
      <button type="button" id="b_unmark" class="yellow">UnMark Cancel (ไม่ทำเครื่องหมายยกเลิก)</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">${SEARCH} Search (ค้นหา)</button>
    </div>
    <div class="btnrow"><span class="sp"></span><button type="button" id="b_close" class="cancelbtn">⏻ Close</button></div>
  </div>`;
  let items = [];
  const picked = new Set(); // rows clicked (highlighted) for Mark / UnMark Cancel; click again to unselect
  const brName = () => list.find((b) => b.id === $("#f_branch").value)?.name || "";
  const paintBranch = () => ($("#brname").textContent = `สาขา : ${brName()}`);
  const heads = ["Update", "Cancel", "สาขา", "ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#Alert (จำนวนที่เตือน)", "#Must Have (จำนวนที่ต้องมี)", "หน่วย", "กลุ่มสินค้า", "ยี่ห้อสินค้า", "ผู้จำหน่ายหลัก", "Create Officer", "Create Time", "Update Officer", "Update Time"];
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${heads.map(head).join("")}</tr></thead><tbody>${items
      .map((r, i) => {
        const p = r.expand?.product || {};
        return `<tr data-i="${i}" class="${picked.has(r.id) ? "sel" : ""} ${r.cancelled ? "void" : ""}"><td class="c"><button type="button" class="upd" data-u="${i}">Update</button></td>
          <td class="c">${r.cancelled ? "✔" : ""}</td>
          <td>${esc(r.expand?.branch?.name || "")}</td><td class="n">${p.legacy_pn || ""}</td><td>${esc(p.code || "")}</td><td>${esc(p.barcode || "")}</td><td class="nm">${esc(p.name || "")}</td>
          <td class="n">${fq(r.alert_qty)}</td><td class="n">${fq(r.must_have_qty)}</td><td>${esc(p.unit || "")}</td><td>${esc(p.expand?.group?.name || "")}</td><td>${esc(p.expand?.brand?.name || "")}</td><td>${esc(p.expand?.main_supplier?.name || "")}</td>
          <td>${who(r, "created_by")}</td><td>${when(r.ctime)}</td><td>${who(r, "updated_by")}</td><td>${when(r.utime)}</td></tr>`;
      })
      .join("")}</tbody></table>`;
    $("#cnt").textContent = count(total);
    sorter.mark();
  };
  const sorter = sortableHeads($("#grid"), () => [null, "cancelled", "branch.name", "product.legacy_pn", "product.code", "product.barcode", "product.name", "alert_qty", "must_have_qty", "product.unit", "product.group.name", "product.brand.name", "product.main_supplier.name", "created_by.name", "ctime", "updated_by.name", "utime"], (sort) => {
    if (!lastQuery) return;
    lastQuery.sort = sort || "product.name";
    loadPage(1).catch((e) => toast(e.message, "err"));
  });
  // 100 alerts per page
  let total = 0;
  let lastQuery = null;
  const pager = makePager("rpager", (n) => loadPage(n).catch((e) => toast(e.message, "err")), $("#grid"));
  const loadPage = async (n) => {
    const r = await col("product_alerts").list({ ...lastQuery, page: n, perPage: 100 });
    items = r.items;
    total = r.totalItems;
    pager.set(r.page, r.totalPages);
    picked.clear();
    paint();
    $("#grid").scrollTop = 0;
  };
  const search = async () => {
    const parts = [`branch = ${q($("#f_branch").value)}`];
    const like = (f, id) => $(id).value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`${f} ~ ${q(w)}`));
    like("product.name", "#f_name");
    like("product.code", "#f_code");
    like("product.barcode", "#f_barcode");
    like("product.main_supplier.name", "#f_supplier");
    if ($("#f_status").value) parts.push(`cancelled = ${$("#f_status").value === "0"}`);
    if ($("#f_group").value) parts.push(`product.group = ${q($("#f_group").value)}`);
    if ($("#f_brand").value) parts.push(`product.brand = ${q($("#f_brand").value)}`);
    lastQuery = { filter: parts.join(" && "), sort: sorter.sort() || "product.name", expand: "product,product.group,product.brand,product.main_supplier,branch,created_by,updated_by" };
    paintBranch();
    await loadPage(1);
  };
  const editQty = async (title, r) =>
    dialog({
      title,
      body: `<p>สาขา : <b>${esc(brName())}</b></p><div class="g2">${field("Alert (จำนวนที่เตือน)", "alert_qty", r.alert_qty ?? 0, 'type="number" step="any" min="0" required autofocus')}${field("Must Have (จำนวนที่ต้องมี)", "must_have_qty", r.must_have_qty ?? 0, 'type="number" step="any" min="0"')}</div><p class="mut">เมื่อสต็อกของสาขานี้เหลือไม่เกินจำนวนที่เตือน สินค้าจะขึ้นในรายงานสินค้าใกล้หมด</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      onSubmit: (dlg) => ({ alert_qty: Number($("[name=alert_qty]", dlg).value) || 0, must_have_qty: Number($("[name=must_have_qty]", dlg).value) || 0 }),
    });
  const guard = () => (mgr ? true : (toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"), false));
  const add = async () => {
    if (!guard()) return;
    const p = await pickProduct();
    if (!p) return;
    const branch = $("#f_branch").value;
    const old = await col("product_alerts").first(`product = ${q(p.id)} && branch = ${q(branch)}`);
    const data = await editQty(`${old ? "แก้ไข" : "เพิ่ม"}: ${p.name} (${p.unit})`, old || {});
    if (!data) return;
    if (old) await col("product_alerts").update(old.id, { ...data, cancelled: false });
    else await col("product_alerts").create({ ...data, product: p.id, branch, cancelled: false });
    toast("บันทึกแล้ว");
    await search();
  };
  const update = async (i) => {
    const r = items[i];
    if (!r || !guard()) return;
    const p = r.expand?.product || {};
    const data = await editQty(`Update: ${p.name} (${p.unit})`, r);
    if (!data) return;
    await col("product_alerts").update(r.id, data);
    await search();
  };
  const mark = (cancelled) => async () => {
    if (!guard()) return;
    const rows = items.filter((r) => picked.has(r.id) && r.cancelled !== cancelled);
    if (!rows.length) return toast("คลิกเลือกรายการก่อน (เลือกได้หลายรายการ)", "err");
    for (const r of rows) await col("product_alerts").update(r.id, { cancelled });
    toast(`${cancelled ? "ทำเครื่องหมายยกเลิก" : "ไม่ทำเครื่องหมายยกเลิก"} ${rows.length} รายการ`);
    await search();
  };
  const run = (fn) => () => fn().catch((e) => toast(e.message, "err"));
  $("#b_add").addEventListener("click", run(add));
  $("#b_excel").addEventListener("click", () => toast("เพิ่ม / แก้ไข จาก Excel: ยังไม่ได้ทำ (เฟส 2) วางปุ่มไว้ตำแหน่งเดิมก่อน"));
  $("#b_mark").addEventListener("click", run(mark(true)));
  $("#b_unmark").addEventListener("click", run(mark(false)));
  $("#b_search").addEventListener("click", run(search));
  $("#b_close").addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/sell")));
  $("#f_branch").addEventListener("change", run(search));
  $(".sfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(search)(); } });
  $("#grid").addEventListener("click", (e) => {
    const u = e.target.closest("[data-u]");
    if (u) return run(() => update(+u.dataset.u))();
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    const r = items[+tr.dataset.i];
    if (picked.has(r.id)) picked.delete(r.id);
    else picked.add(r.id);
    tr.classList.toggle("sel", picked.has(r.id));
  });
  paintBranch();
  paint();
}

// ---------- Service (บริการ) ----------
// Service lines for the sell page's Add Service (ค่าขนส่ง, ค่ารถ, ค่าบริการติดตั้ง ...)
// Add / Edit a service: also used by the Select Service window of the sell screen (pick.js). Returns the record.
export async function serviceDialog(r, groups) {
  if (!(auth.can("AddService") || auth.can("EditCancelService"))) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return null; }
  groups = groups || (await col("product_groups").all({ sort: "name" }));
  const isNew = !r;
  r = r || { active: true };
  const num = (label, name) => field(label, name, r[name] ?? 0, 'type="number" step="any"');
  const data = await dialog({
    title: isNew ? "Add (เพิ่มบริการ)" : "Edit (แก้ไขบริการ)",
    wide: true,
    body: `${field("ชื่อบริการ", "name", r.name, "required autofocus")}
      <div class="g5">${[1, 2, 3, 4, 5].map((n) => num("ราคาขาย " + n, "price" + n)).join("")}</div>
      <div class="g2">${select("กลุ่มสินค้า", "group", [["", "ไม่ระบุกลุ่มสินค้า"], ...groups.filter((g) => g.active || g.id === r.group).map((g) => [g.id, g.name])], r.group || "")}
      <label class="chk" style="align-self:end"><input type="checkbox" name="hot" ${r.hot ? "checked" : ""}> Hot Product</label></div>`,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
    onSubmit: (dlg) => ({
      name: $("[name=name]", dlg).value.trim(),
      ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => ["price" + n, Number($(`[name=price${n}]`, dlg).value) || 0])),
      group: $("[name=group]", dlg).value,
      hot: $("[name=hot]", dlg).checked,
    }),
  });
  if (!data) return null;
  if (isNew) {
    const last = await col("services").list({ sort: "-legacy_id", perPage: 1, skipTotal: 1 });
    return col("services").create({ ...data, active: true, legacy_id: (last.items[0]?.legacy_id || 0) + 1 });
  }
  return col("services").update(r.id, data);
}
export async function cancelService(r) {
  if (!auth.can("EditCancelService")) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return false; }
  const msg = r.active ? `ยกเลิกบริการ "${r.name}"?` : `"${r.name}" ถูกยกเลิกอยู่ นำกลับมาใช้?`;
  if (!(await confirmBox(msg, r.active ? "ยกเลิก" : "นำกลับมาใช้"))) return false;
  await col("services").update(r.id, { active: !r.active });
  return true;
}

export async function renderServices(app) {
  app.className = "full";
  const mgr = auth.can("AddService") || auth.can("EditCancelService");
  const groups = await col("product_groups").all({ sort: "name" });
  app.innerHTML = `<div class="ssp cyan">
    <div class="sfilter">
      <label class="w3">Service Name (ชื่อบริการ)<input id="f_name" autofocus></label>
      ${select("Product Group (กลุ่มสินค้า)", "f_group", [["", "ไม่ระบุกลุ่มสินค้า"], ...groups.map((g) => [g.id, g.name])], "", 'id="f_group"').replace("<label>", '<label class="w3">')}
      ${select("Status", "f_status", STATUS, "1", 'id="f_status"').replace("<label>", '<label class="w3">')}
    </div>
    <div class="cap"><span>Service Detail (รายการ บริการ)</span><span id="cnt">${count(0)}</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic">${ADD} Add (เพิ่มบริการ)</button>
      <button type="button" id="b_edit" class="ic">${EDIT} Edit (แก้ไขบริการ)</button>
      <button type="button" id="b_cancel" class="ic">${DEL} Cancel (ยกเลิกบริการ)</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">${SEARCH} Search (ค้นหา)</button>
    </div>
    <div class="btnrow"><span style="width:120px"></span><button type="button" id="b_close" class="cancelbtn">✖ Close</button></div>
  </div>`;
  let items = [];
  let sel = -1;
  const heads = ["รหัสบริการ", "ชื่อบริการ", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5", "กลุ่มสินค้า", "Hot Product", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"];
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${heads.map(head).join("")}</tr></thead><tbody>${items
      .map(
        (r, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${r.active ? "" : "void"}"><td class="n">${r.legacy_id || ""}</td><td class="nm">${esc(r.name)}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="n">${fm(r["price" + n])}</td>`).join("")}
        <td>${esc(r.expand?.group?.name || "")}</td><td class="c">${r.hot ? "✔" : ""}</td><td>${r.active ? "" : "ยกเลิก"}</td><td>${who(r, "created_by")}</td><td>${when(r.ctime)}</td><td>${who(r, "updated_by")}</td><td>${when(r.utime)}</td></tr>`
      )
      .join("")}</tbody></table>`;
    $("#cnt").textContent = count(items.length);
  };
  const search = async () => {
    const parts = [];
    $("#f_name").value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`name ~ ${q(w)}`));
    if ($("#f_group").value) parts.push(`group = ${q($("#f_group").value)}`);
    if ($("#f_status").value) parts.push(`active = ${$("#f_status").value === "1"}`);
    items = await col("services").all({ filter: parts.join(" && "), sort: "legacy_id,name", expand: "group,created_by,updated_by" });
    sel = items.length ? 0 : -1;
    paint();
  };
  const guard = () => (mgr ? true : (toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"), false));
  const open = async (r) => {
    if (!guard()) return;
    const rec = await serviceDialog(r, groups);
    if (!rec) return;
    if (!r) $("#f_name").value = rec.name;
    await search();
  };
  const cancel = async () => {
    const r = items[sel];
    if (!r) return toast("เลือกบริการก่อน", "err");
    if (!guard()) return;
    if (await cancelService(r)) await search();
  };
  const run = (fn) => () => fn().catch((e) => toast(e.message, "err"));
  const pickedOrWarn = (fn) => () => (items[sel] ? fn(items[sel]) : (toast("เลือกบริการก่อน", "err"), Promise.resolve()));
  $("#b_add").addEventListener("click", run(() => open(null)));
  $("#b_edit").addEventListener("click", run(pickedOrWarn(open)));
  $("#b_cancel").addEventListener("click", run(cancel));
  $("#b_search").addEventListener("click", run(search));
  $("#b_close").addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/sell")));
  $(".sfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(search)(); } });
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (tr) { sel = +tr.dataset.i; $$("#grid tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.i === sel)); }
  });
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-i]")) run(pickedOrWarn(open))(); });
  paint();
}
