// Produce (ผลิตสินค้า) and Produce View (รายการผลิตสินค้า), laid out like SabuySoft.
// Finished products on top; under them the selected product's raw materials for 1 smallest unit (its recipe).
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, table, pager, dialog, confirmBox, toast } from "../ui.js";
import { loadUnits, pickProduct, findByCode } from "../pick.js";
import { workBranch, branchSelect, branches, branchName } from "../branch.js";
import { getSettings, doPrint } from "../print.js";

const p2 = (x) => String(x).padStart(2, "0");
const localDay = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
async function negRetry(call) {
  try {
    return await call(false);
  } catch (err) {
    if (!/^NEGSTOCK/.test(err.message || "")) throw err;
    if (!(await confirmBox(`${err.message.replace(/^NEGSTOCK\s*/, "").replace(/\.$/, "")} บันทึกต่อไหม? (ตรวจนับแล้วปรับสต็อกภายหลังได้)`, "บันทึกต่อ"))) return null;
    return call(true);
  }
}

export async function render(app) {
  if (!auth.can("Produce")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ผลิตสินค้า</p>");
  app.className = "full";
  const editId = new URLSearchParams(location.hash.split("?")[1] || "").get("edit");
  let editing = null;
  let lines = []; // { product, units, unit, qty, dec, mats: [{ product, units, unit, qty }] } mats qty per 1 smallest unit, in the material's chosen unit
  if (editId) {
    editing = await col("produces").get(editId);
    const [items, mats] = await Promise.all([col("produce_items").all({ filter: `produce = ${q(editId)}`, sort: "line", expand: "product" }), col("produce_materials").all({ filter: `produce = ${q(editId)}`, sort: "line", expand: "material" })]);
    for (const it of items) {
      if (!it.expand?.product) continue;
      const units = await loadUnits(it.product);
      if (it.unit !== it.expand.product.unit && !units.some((u) => u.name === it.unit)) units.push({ name: it.unit, factor: it.factor || 1 });
      lines.push({ product: it.expand.product, units, unit: it.unit, qty: it.qty, dec: !!it.expand.product.allow_decimal || it.qty % 1 !== 0, mats: mats.filter((m) => m.line === it.line && m.expand?.material).map((m) => ({ product: m.expand.material, units: [], unit: m.expand.material.unit, qty: m.per_unit })) });
    }
  }
  const pbranch = editing ? editing.branch : (await workBranch())?.id || "";
  app.innerHTML = `<div class="pdc ss">
    <div class="phead">
      <label>ID<input class="n" disabled value="${editing ? editing.legacy_id || 0 : 0}"></label>
      <label>Doc No.<input class="n" disabled value="${editing ? esc(editing.doc_no) : 0}"></label>
      <label>Document Date (วันที่เอกสาร)<input id="pdate" type="date" value="${localDay(editing?.date)}"></label>
      <label class="grow">Comment (หมายเหตุ)<input id="pcm" value="${esc(editing?.comment || "")}"></label>
      <button type="button" id="saveBtn" class="okbtn">💾 [F9] OK (Save)</button><button type="button" id="cancelBtn" class="cancelbtn">✕ Cancel</button>
    </div>
    <div class="vcap"><span>Finish Product (รายการสินค้าสำเร็จรูป ที่ต้องการผลิต)${editing ? ` · <b>แก้ไข ${esc(editing.doc_no)}</b>` : ""}</span><span id="fcnt">0 รายการ</span></div>
    <div class="vgrid" id="fin"></div>
    <div class="vbtns">
      <button type="button" id="addBtn" class="ic"><i class="g">+</i> Add (เพิ่มสินค้าสำเร็จรูป)</button>
      <button type="button" id="editBtn" class="ic"><i>✎</i> Edit (แก้ไข)</button>
      <button type="button" id="delBtn" class="ic"><i class="r">✕</i> Del (ลบ)</button>
      <span class="sp"></span><span class="mut" id="status"></span>
    </div>
    <div class="vcap"><span>Raw Material (วัตถุดิบ) [รายการต่อสินค้าสำเร็จรูป 1 หน่วยเล็กที่สุด] <b id="rawof"></b></span><span id="rcnt">0 รายการ</span></div>
    <div class="vgrid" id="raw"></div>
    <div class="vbtns">
      <button type="button" id="addRaw" class="ic"><i class="g">+</i> เพิ่มวัตถุดิบ</button>
      <button type="button" id="delRaw" class="ic"><i class="r">✕</i> ลบวัตถุดิบ</button>
      <span class="mut">สูตรวัตถุดิบจะถูกจำไว้กับสินค้า ครั้งต่อไปเพิ่มสินค้านี้จะได้สูตรเดิม</span>
    </div>
  </div>`;
  let sel = lines.length ? 0 : -1;
  let rsel = -1;
  const factorOf = (l) => (!l.unit || l.unit === l.product.unit ? 1 : l.units.find((u) => u.name === l.unit)?.factor || 1);
  const status = (t) => ($("#status").textContent = t);
  function paint() {
    $("#fin").innerHTML = `<table><thead><tr><th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode</th><th>ชื่อสินค้า</th><th class="n">จำนวน</th><th>หน่วย</th><th>จำนวนเป็นทศนิยมได้</th><th class="n">วัตถุดิบ</th></tr></thead><tbody>${
      lines.map((l, i) => `<tr data-i="${i}" class="click ${i === sel ? "sel" : ""}"><td class="n">${i + 1}</td><td class="n">${l.product.legacy_pn || ""}</td><td>${esc(l.product.code || "")}</td><td>${esc(l.product.barcode || "")}</td><td>${esc(l.product.name)}</td>
        <td class="n"><input type="number" step="${l.dec ? "any" : "1"}" min="0" data-f="qty" data-i="${i}" value="${l.qty}" style="width:90px"></td>
        <td><select data-f="unit" data-i="${i}">${[{ name: l.product.unit }, ...l.units].map((u) => `<option ${u.name === l.unit ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></td>
        <td class="c"><input type="checkbox" data-f="dec" data-i="${i}" ${l.dec ? "checked" : ""}></td><td class="n">${l.mats.length}</td></tr>`).join("") || '<tr><td colspan="9" class="mut">กด Add เพื่อเพิ่มสินค้าสำเร็จรูป</td></tr>'
    }</tbody></table>`;
    $("#fcnt").textContent = `${lines.length} รายการ`;
    paintRaw();
  }
  function paintRaw() {
    const l = lines[sel];
    $("#rawof").textContent = l ? `: ${l.product.name} (ต่อ 1 ${l.product.unit})` : "";
    const mats = l ? l.mats : [];
    $("#raw").innerHTML = `<table><thead><tr><th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode</th><th>ชื่อสินค้า</th><th class="n">จำนวน</th><th>หน่วย</th><th>จำนวนเป็นทศนิยมได้</th><th class="n">ใช้ทั้งหมด (หน่วยเล็ก)</th></tr></thead><tbody>${
      mats.map((m, k) => `<tr data-k="${k}" class="click ${k === rsel ? "sel" : ""}"><td class="n">${k + 1}</td><td class="n">${m.product.legacy_pn || ""}</td><td>${esc(m.product.code || "")}</td><td>${esc(m.product.barcode || "")}</td><td>${esc(m.product.name)}</td>
        <td class="n"><input type="number" step="any" min="0" data-m="${k}" value="${m.qty}" style="width:90px"></td><td>${esc(m.product.unit)}</td><td class="c">${m.product.allow_decimal ? "✓" : ""}</td>
        <td class="n">${fq(r2(m.qty * (Number(l.qty) || 0) * factorOf(l) * 10000) / 10000)}</td></tr>`).join("") || `<tr><td colspan="9" class="mut">${l ? "ยังไม่มีสูตร กด เพิ่มวัตถุดิบ" : ""}</td></tr>`
    }</tbody></table>`;
    $("#rcnt").textContent = `${mats.length} รายการ`;
  }
  async function addFinished(product, unit) {
    const units = await loadUnits(product.id);
    const recipe = await col("product_materials").all({ filter: `product = ${q(product.id)}`, sort: "line", expand: "material" });
    lines.push({ product, units, unit: unit ? unit.name : product.unit, qty: 1, dec: !!product.allow_decimal, mats: recipe.filter((r) => r.expand?.material).map((r) => ({ product: r.expand.material, units: [], unit: r.expand.material.unit, qty: r.qty })) });
    sel = lines.length - 1;
    rsel = -1;
    status(recipe.length ? `${product.name}: ใช้สูตรเดิม ${recipe.length} วัตถุดิบ` : `${product.name}: ยังไม่มีสูตร เพิ่มวัตถุดิบด้านล่าง`);
    paint();
  }
  $("#addBtn").addEventListener("click", async () => { const p = await pickProduct(""); if (p) addFinished(p); });
  $("#editBtn").addEventListener("click", () => {
    if (sel < 0) return toast("เลือกสินค้าก่อน", "err");
    $(`#fin input[data-f=qty][data-i="${sel}"]`)?.focus();
  });
  $("#delBtn").addEventListener("click", () => {
    if (sel < 0) return toast("เลือกสินค้าก่อน", "err");
    lines.splice(sel, 1);
    sel = Math.min(sel, lines.length - 1);
    paint();
  });
  $("#addRaw").addEventListener("click", async () => {
    const l = lines[sel];
    if (!l) return toast("เลือกสินค้าสำเร็จรูปก่อน", "err");
    const p = await pickProduct("");
    if (!p) return;
    if (p.id === l.product.id) return toast("วัตถุดิบเป็นสินค้าตัวเดียวกันไม่ได้", "err");
    const same = l.mats.find((m) => m.product.id === p.id);
    if (same) same.qty = r2(same.qty + 1);
    else l.mats.push({ product: p, units: [], unit: p.unit, qty: 1 });
    rsel = l.mats.length - 1;
    paint();
    $(`#raw input[data-m="${rsel}"]`)?.select();
  });
  $("#delRaw").addEventListener("click", () => {
    const l = lines[sel];
    if (!l || rsel < 0) return toast("เลือกวัตถุดิบก่อน", "err");
    l.mats.splice(rsel, 1);
    rsel = -1;
    paint();
  });
  $("#fin").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr || +tr.dataset.i === sel) return;
    sel = +tr.dataset.i;
    rsel = -1;
    document.querySelectorAll("#fin tr[data-i]").forEach((r) => r.classList.toggle("sel", r === tr));
    paintRaw();
  });
  $("#fin").addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    const l = lines[+i];
    const f = e.target.dataset.f;
    if (f === "dec") l.dec = e.target.checked;
    else if (f === "unit") l.unit = e.target.value;
    else {
      let v = Number(e.target.value) || 0;
      if (!l.dec && v % 1 !== 0) { v = Math.round(v); toast('ติ๊ก "จำนวนเป็นทศนิยมได้" ก่อนใส่เศษ', "err"); }
      l.qty = v;
    }
    setTimeout(paint); // never re-render inside the blur that fired this change
  });
  $("#raw").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-k]");
    if (!tr) return;
    rsel = +tr.dataset.k;
    document.querySelectorAll("#raw tr[data-k]").forEach((r) => r.classList.toggle("sel", r === tr));
  });
  $("#raw").addEventListener("change", (e) => {
    const k = e.target.dataset.m;
    if (k === undefined) return;
    lines[sel].mats[+k].qty = Number(e.target.value) || 0;
    setTimeout(paintRaw);
  });
  async function save() {
    if (!lines.length) return toast("ยังไม่มีสินค้าสำเร็จรูป", "err");
    const noMat = lines.filter((l) => !l.mats.length).map((l) => l.product.name);
    const warn = noMat.length ? ` (${noMat.join(", ")} ยังไม่มีวัตถุดิบ ต้นทุนจะเป็น 0)` : "";
    if (!(await confirmBox(`บันทึก${editing ? "การแก้ไข" : ""}รายการผลิต ${lines.length} รายการ?${warn}`, "บันทึก"))) return;
    const d = $("#pdate").value;
    const body = {
      branch: pbranch,
      replaces: editing?.id,
      date: d ? new Date(d + "T" + new Date().toTimeString().slice(0, 8)).toISOString() : undefined,
      comment: $("#pcm").value,
      lines: lines.map((l) => ({ product: l.product.id, unit: l.unit, qty: Number(l.qty), materials: l.mats.map((m) => ({ product: m.product.id, qty: Number(m.qty) })) })),
    };
    const r = await negRetry((force) => api("/pos/produce", { method: "POST", body: { ...body, force } }));
    if (!r) return;
    toast(`บันทึกรายการผลิต ${r.doc_no} ต้นทุนรวม ${fm(r.cost_total)} แล้ว`, "ok");
    location.hash = `#/produces?id=${r.id}`;
  }
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  $("#cancelBtn").addEventListener("click", async () => {
    if (editing) { location.hash = "#/produces"; return; }
    if (lines.length && !(await confirmBox("ล้างรายการผลิตนี้?", "ล้าง"))) return;
    lines = [];
    sel = -1;
    paint();
  });
  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F9") { e.preventDefault(); save().catch((err) => toast(err.message, "err")); }
  };
  document.addEventListener("keydown", onKey);
  paint();
  return () => document.removeEventListener("keydown", onKey);
}

// ---------- Produce View (รายการผลิตสินค้า) ----------
export async function renderList(app) {
  if (!auth.can("ProduceView") && !auth.can("Produce")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการผลิต</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch Name (ชื่อสาขา)", "b", undefined, { withAll: "ViewOtherBranchProduce", any: "ViewOtherBranchProduce", attrs: 'id="br"' });
  const today = ymd();
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  app.innerHTML = `<div class="bview prodv ss">
    <div class="vpane"><label>Doc No.<input id="f_doc"></label><label>ชื่อสินค้า<input id="f_prod"></label><label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today}"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>${bsel}
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label></div>
    <div class="vcap"><span>Produce (รายการผลิตสินค้า)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_new" class="ic"><i class="g">+</i> Produce (ผลิตสินค้า)</button><button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete (ยกเลิก)</button><button type="button" id="b_print" class="gbtn">🖶 Print (พิมพ์)</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vcap"><span>Finish Product / Raw Material</span><span id="icnt"></span></div>
    <div class="vgrid lo" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  if (selId) {
    const p = await col("produces").get(selId).catch(() => null);
    if (p) $("#from").value = localDay(p.date) < $("#from").value ? localDay(p.date) : $("#from").value;
  }
  let rows = [];
  let page = 1;
  async function load() {
    const parts = [`date >= ${q(new Date($("#from").value + "T00:00:00").toISOString().replace("T", " "))}`, `date < ${q(new Date(new Date($("#to").value + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " "))}`];
    if ($("#f_st").value) parts.push(`status = ${q($("#f_st").value)}`);
    else parts.push(`status != "replaced"`);
    if ($("#f_doc").value.trim()) parts.push(`doc_no ~ ${q($("#f_doc").value.trim())}`);
    if ($("#f_prod").value.trim()) parts.push(`produce_items_via_produce.name ?~ ${q($("#f_prod").value.trim())}`);
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    const r = await col("produces").list({ filter: parts.join(" && "), sort: "-date", page, perPage: 100, expand: "user" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(["Branch (สาขา)", "ID", "Doc No.", "Edit Count", "Document Date", "#ต้นทุนรวม", "Comment (หมายเหตุ)", "ผู้บันทึก", "Status"],
      rows.map((p) => `<tr data-id="${p.id}" class="click ${p.id === selId ? "sel" : ""} ${p.status === "void" ? "void" : ""}"><td>${esc(branchName(blist, p.branch))}</td><td class="n">${p.legacy_id || ""}</td><td>${esc(p.doc_no)}</td><td class="n">${p.edit_count || 0}</td><td>${thDate(p.date, false)}</td><td class="n">${fm(p.cost_total)}</td><td>${esc(p.comment)}</td><td>${esc(p.expand?.user?.name || "")}</td><td>${p.status === "void" ? '<span class="tag void">ยกเลิก</span>' : ""}</td></tr>`),
      "ไม่พบรายการผลิตในช่วงนี้");
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
    if (!rows.some((p) => p.id === selId)) selId = rows[0]?.id || "";
    pick(selId);
  }
  async function pick(id) {
    selId = id;
    document.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    if (!id) { $("#items").innerHTML = ""; return; }
    const [items, mats] = await Promise.all([col("produce_items").all({ filter: `produce = ${q(id)}`, sort: "line", expand: "product" }), col("produce_materials").all({ filter: `produce = ${q(id)}`, sort: "line", expand: "material" })]);
    const c = auth.can("CanViewCost");
    $("#icnt").textContent = `${items.length} สินค้าสำเร็จรูป · ${mats.length} วัตถุดิบ`;
    $("#items").innerHTML = table(["ลำดับ", "ประเภท", "รหัสสินค้า", "ชื่อสินค้า", "#จำนวน", "หน่วย", ...(c ? ["#ต้นทุน/หน่วยเล็ก", "#ต้นทุนรวม"] : [])],
      items.flatMap((i) => [
        `<tr class="grp"><td class="n">${i.line}</td><td>สินค้าสำเร็จรูป</td><td>${esc(i.expand?.product?.code || "")}</td><td><b>${esc(i.name)}</b></td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td>${c ? `<td class="n">${fm(i.unit_cost, 4)}</td><td class="n">${fm(i.cost)}</td>` : ""}</tr>`,
        ...mats.filter((m) => m.line === i.line).map((m) => `<tr><td></td><td>วัตถุดิบ (${fq(m.per_unit)} ต่อ 1)</td><td>${esc(m.expand?.material?.code || "")}</td><td>${esc(m.name)}</td><td class="n">${fq(m.qty)}</td><td>${esc(m.expand?.material?.unit || "")}</td>${c ? `<td></td><td class="n">${fm(m.cost)}</td>` : ""}</tr>`),
      ]), "ไม่มีรายการ");
  }
  const cur = () => rows.find((p) => p.id === selId) || (toast("เลือกรายการก่อน", "err"), null);
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  $("#grid").addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) $("#b_edit").click(); });
  $("#b_new").addEventListener("click", () => (location.hash = "#/produce"));
  $("#b_edit").addEventListener("click", () => {
    const p = cur();
    if (!p) return;
    if (p.status !== "active") return toast("รายการนี้ถูกยกเลิกแล้ว", "err");
    if (!auth.can("CancelProduce")) return toast("ไม่มีสิทธิ์แก้ไข/ยกเลิกรายการผลิต", "err");
    location.hash = `#/produce?edit=${p.id}`;
  });
  $("#b_del").addEventListener("click", async () => {
    const p = cur();
    if (!p) return;
    if (p.status !== "active") return toast("รายการนี้ถูกยกเลิกไปแล้ว", "err");
    if (!(await confirmBox(`ยกเลิกรายการผลิต ${p.doc_no}? สินค้าสำเร็จรูปจะออกจากสต็อก วัตถุดิบจะคืนเข้าสต็อก`, "ยกเลิกรายการผลิต"))) return;
    try {
      const r = await negRetry((force) => api(`/pos/produce/${p.id}/void`, { method: "POST", body: { force } }));
      if (r) { toast("ยกเลิกรายการผลิตแล้ว"); load(); }
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_print").addEventListener("click", async () => {
    const p = cur();
    if (!p) return;
    const st = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>ใบผลิตสินค้า ${esc(p.doc_no)} วันที่ ${thDate(p.date, false)}</h3>${$("#items").innerHTML}${p.comment ? `<p>หมายเหตุ: ${esc(p.comment)}</p>` : ""}</div>`);
  });
  $("#b_search").addEventListener("click", () => { page = 1; load().catch((err) => toast(err.message, "err")); });
  app.querySelector(".vpane").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); page = 1; load(); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
