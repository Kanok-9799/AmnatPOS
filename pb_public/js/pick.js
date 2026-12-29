// Search dialogs shared by the sell and buy screens.
import { auth, col, q } from "./api.js";
import { $, $$, esc, fm, fq, thDate, dialog, debounce, toast } from "./ui.js";
import { wheelPaging, sortableHeads } from "./paging.js";
import { loadShip, shipDialog } from "./ship.js";

// 100 rows a page in a search dialog: |< < page n / N > >|, the mouse wheel past the end turns the page,
// PageDown / PageUp too, so every match can be reached.
const PER = 100;
const pageBar = (id) => `<div class="pickpg" id="${id}"><button type="button" data-g="first">|◀</button><button type="button" data-g="prev">◀</button> <span data-g="txt"></span> <button type="button" data-g="next">▶</button><button type="button" data-g="last">▶|</button></div>`;
function pickPaging(dlg, barId, load, tw = $(".tw", dlg), quick = false) {
  const st = { page: 1, pages: 1, total: 0 };
  const bar = $("#" + barId, dlg);
  const go = async (n) => { st.page = Math.max(1, Math.min(n, st.pages)); await load(st.page); };
  bar.addEventListener("click", (e) => {
    const g = e.target.closest("button[data-g]")?.dataset.g;
    if (g) go({ first: 1, prev: st.page - 1, next: st.page + 1, last: st.pages }[g]);
  });
  wheelPaging(tw, { page: () => st.page, pages: () => st.pages, go, quick, extra: [bar] });
  st.go = go;
  st.set = (r) => {
    st.page = r.page; st.pages = Math.max(1, r.totalPages || 1); st.total = r.totalItems || 0;
    $("[data-g=txt]", bar).textContent = `พบ ${st.total.toLocaleString("th-TH")} รายการ · หน้า ${st.page} / ${st.pages}`;
    bar.querySelectorAll("button").forEach((b) => (b.disabled = st.pages <= 1));
    tw.scrollTop = 0;
  };
  return st;
}

// Find a product by exact barcode/code (product or one of its units).
// Returns { product, unit } where unit is a product_units record or null.
export async function findByCode(code) {
  code = code.trim();
  if (!code) return null;
  const p = await col("products").first(`active = true && (barcode = ${q(code)} || code = ${q(code)})`);
  if (p) return { product: p, unit: null };
  const u = await col("product_units").first(`barcode = ${q(code)}`, { expand: "product" });
  if (u?.expand?.product) return { product: u.expand.product, unit: u };
  // join barcodes (บาร์โค้ดร่วม): more barcodes of the same product
  const j = await col("join_barcodes").first(`barcode = ${q(code)}`, { expand: "product" });
  if (j?.expand?.product?.active) return { product: j.expand.product, unit: null };
  return null;
}

export async function loadUnits(productId) {
  return col("product_units").all({ filter: `product = ${q(productId)}`, sort: "factor" });
}

function nameFilter(text) {
  // every word must appear in name, code or barcode
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `(name ~ ${q(w)} || code ~ ${q(w)} || barcode ~ ${q(w)})`)
    .join(" && ");
}

// Select Product (เลือกสินค้า), laid out like SabuySoft: filters, Product Detail grid (100 a page), Add / Clone /
// Edit / Delete, the picture and Unit Detail of the picked product, OK / Close.
const STATUS_P = [["1", "ดูเฉพาะที่ใช้อยู่"], ["0", "ดูเฉพาะที่ยกเลิก"], ["", "ดูทั้งหมด"]];
const LIMITS = [["", "- ไม่จำกัดการค้นหา -"], ["100", "100 รายการ"], ["300", "300 รายการ"], ["500", "500 รายการ"], ["1000", "1,000 รายการ"]];
const opts = (list, v) => list.map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("");
let refsCache = null;
async function productRefs() {
  refsCache ||= await Promise.all([
    col("product_groups").all({ sort: "name" }).catch(() => []),
    col("brands").all({ sort: "name" }).catch(() => []),
    col("suppliers").all({ sort: "name", fields: "id,name" }).catch(() => []),
    col("units").all({ sort: "name" }).catch(() => []),
  ]).then(([groups, brands, suppliers, units]) => ({ groups, brands, suppliers, units }));
  return refsCache;
}

// onPick: the Sell screen's Add (เพิ่มสินค้า) like SabuySoft: OK / double click / Enter adds the product and the
// window stays open for more, until Close.
export async function pickProduct(initial = "", { showCost = false, onPick = null } = {}) {
  let chosen = null;
  const refs = await productRefs();
  const canCost = auth.can("CanViewCost");
  const H = ["ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "หน่วยเล็กที่สุด", "#Stock", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5", "กลุ่มสินค้า", "Brand (ยี่ห้อสินค้า)", "Location (ที่เก็บ)", "Comment"];
  const th = (h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
  await dialog({
    title: "Select Product (เลือกสินค้า)",
    wide: true,
    body: `<div class="selp">
      <div class="sprow">
        <label class="w2">Product Name (ชื่อสินค้า)<input id="pq" value="${esc(initial)}" autocomplete="off" autofocus placeholder="พิมพ์ชื่อ รหัส หรือบาร์โค้ด แล้วกดลูกศรลง"></label>
        <label>Product Code<input id="p_code" autocomplete="off"></label><label>Barcode หลัก<input id="p_bc" autocomplete="off"></label>
        <label>Comment<input id="p_cm" autocomplete="off"></label><label>Supplier หลัก<input id="p_sup" autocomplete="off"></label>
        <label>Location (ที่เก็บ)<input id="p_loc" autocomplete="off"></label><label>Status<select id="p_st">${opts(STATUS_P, "1")}</select></label>
      </div>
      <div class="sprow">
        <label class="w2">Product Group (กลุ่มสินค้า)<select id="p_grp"><option value="">- ไม่ระบุกลุ่มสินค้า -</option>${refs.groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
        <label class="w2">Brand (ยี่ห้อสินค้า)<select id="p_brand"><option value="">- ไม่ระบุยี่ห้อสินค้า -</option>${refs.brands.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
        <label class="w2">Limit Search (จำกัดการค้นหา)<select id="p_lim">${opts(LIMITS, "")}</select></label>
        ${canCost ? `<label class="chk"><input type="checkbox" id="p_cost" ${showCost ? "checked" : ""}> แสดงราคาซื้อล่าสุด</label>` : ""}
      </div>
      <div class="spcap"><span>Product Detail (รายการสินค้า)</span><span id="pcnt">0 รายการ</span></div>
      <div class="tw sgrid"><table><thead><tr id="phead"></tr></thead><tbody id="pr"></tbody></table></div>
      ${pageBar("ppg")}
      <div class="spbtns"><button type="button" id="p_add" class="ic"><i class="g">✚</i> Add (เพิ่ม)</button><button type="button" id="p_clone" class="ic"><i class="g">✚</i> Clone</button><button type="button" id="p_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="p_del" class="ic"><i class="r">✖</i> Delete (ยกเลิก)</button><span class="sp"></span><button type="button" id="p_search" class="ic">🔍 Search (ค้นหา)</button></div>
      <div class="splow">
        <div class="sppic" id="ppic"></div>
        <div class="spunit"><div class="spcap"><span>Unit Detail (รายการหน่วย)</span><span id="ucnt">0 รายการ</span></div><div class="tw ugrid" id="pu"></div>
          <div class="spbtns"><button type="button" id="u_add" class="ic"><i class="g">✚</i> 1 เพิ่มหน่วย</button><button type="button" id="u_edit" class="ic"><i>✎</i> 2 แก้ไขหน่วย</button><button type="button" id="u_del" class="ic"><i class="r">✖</i> 3 ลบหน่วย</button><button type="button" id="u_def" class="ic">4 ใช้บ่อย</button></div></div>
      </div>
      <datalist id="unitlist">${refs.units.map((u) => `<option value="${esc(u.name)}">`).join("")}</datalist>
    </div>`,
    buttons: [{ label: "⏻ Close", value: null }, { label: "✔ OK", value: "ok", cls: "p" }],
    onOpen(dlg) {
      dlg.classList.add("selpdlg");
      const input = $("#pq", dlg);
      const tbody = $("#pr", dlg);
      let rows = [];
      let sel = 0;
      let units = [];
      let usel = -1;
      const cost = () => canCost && $("#p_cost", dlg)?.checked;
      const paint = () => $$("tr", tbody).forEach((tr, i) => { tr.classList.toggle("sel", i === sel); if (i === sel) tr.scrollIntoView({ block: "nearest" }); });
      const choose = (i) => {
        if (onPick) { if (rows[i]) Promise.resolve(onPick(rows[i])).then(() => toast(`เพิ่ม ${rows[i].name} แล้ว · เลือกต่อได้ หรือกด Close`, "ok")).catch((e) => toast(e.message, "err")); return; }
        chosen = rows[i];
        if (chosen) dlg.querySelector(".dlg-btns button").click();
      };
      const paintUnits = () => {
        const p = rows[sel];
        $("#ucnt", dlg).textContent = `${units.length} รายการ`;
        $("#pu", dlg).innerHTML = `<table><thead><tr>${["ใช้บ่อย", "Barcode หน่วย", "หน่วยใหญ่", "หน่วยกลาง", "#จน.หน่วยกลาง/หน่วยใหญ่", "#จน.หน่วยเล็ก/หน่วยใหญ่", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5"].map(th).join("")}</tr></thead><tbody>${units
          .map((u, i) => `<tr data-u="${i}" class="click ${i === usel ? "sel" : ""}"><td class="c">${u.use_default ? "✔" : ""}</td><td>${esc(u.barcode || "")}</td><td>${esc(u.name)}</td><td>${esc(u.m_unit || "")}</td><td class="n">${u.m_unit ? fq(u.m_per_l) : ""}</td><td class="n">${fq(u.factor)} ${esc(p?.unit || "")}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="n">${fm(u["price" + n])}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`;
      };
      let detailFor = "";
      const detail = async () => {
        const p = rows[sel];
        $("#ppic", dlg).innerHTML = p?.image ? `<img src="/api/files/products/${p.id}/${encodeURIComponent(p.image)}?thumb=0x300" alt="">` : "";
        if (!p) { units = []; usel = -1; return paintUnits(); }
        detailFor = p.id;
        const list = await col("product_units").all({ filter: `product = ${q(p.id)}`, sort: "factor" }).catch(() => []);
        if (detailFor !== p.id) return;
        units = list;
        usel = units.length ? 0 : -1;
        paintUnits();
      };
      const pick = (i) => { sel = i; paint(); detail(); };
      const filter = () => {
        const v = (id) => ($("#" + id, dlg)?.value || "").trim();
        const parts = [];
        if (v("p_st")) parts.push(`active = ${v("p_st") === "1"}`);
        if (input.value.trim()) parts.push(nameFilter(input.value.trim()));
        if (v("p_code")) parts.push(`code ~ ${q(v("p_code"))}`);
        if (v("p_bc")) parts.push(`barcode ~ ${q(v("p_bc"))}`);
        if (v("p_cm")) parts.push(`comment ~ ${q(v("p_cm"))}`);
        if (v("p_sup")) parts.push(`main_supplier.name ~ ${q(v("p_sup"))}`);
        if (v("p_loc")) parts.push(`location ~ ${q(v("p_loc"))}`);
        if (v("p_grp")) parts.push(`group = ${q(v("p_grp"))}`);
        if (v("p_brand")) parts.push(`brand = ${q(v("p_brand"))}`);
        return parts.join(" && ");
      };
      const load = async (page = 1) => {
        const lim = Number($("#p_lim", dlg).value) || 0;
        const maxPage = lim ? Math.ceil(lim / PER) : 0;
        page = maxPage ? Math.min(page, maxPage) : page;
        const r = await col("products").list({ filter: filter(), sort: "name", page, perPage: PER, expand: "group,brand" });
        if (maxPage && r.totalPages > maxPage) { r.totalPages = maxPage; r.totalItems = Math.min(r.totalItems, lim); }
        if (lim && page === maxPage) r.items = r.items.slice(0, lim - (page - 1) * PER);
        pg.set(r);
        rows = r.items;
        $("#pcnt", dlg).textContent = `${r.totalItems.toLocaleString("th-TH")} รายการ`;
        $("#phead", dlg).innerHTML = [...H, ...(cost() ? ["#ราคาซื้อล่าสุด"] : [])].map(th).join("");
        tbody.innerHTML = rows.length
          ? rows.map((p, i) => `<tr class="click ${p.active ? "" : "void"}" data-i="${i}"><td class="n">${p.legacy_pn || ""}</td><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td class="nm">${esc(p.name)}</td><td>${esc(p.unit)}</td>
              <td class="n ${p.stock_qty <= p.reorder_point ? "low" : ""}">${fq(p.stock_qty)}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="n">${fm(p["price" + n])}</td>`).join("")}
              <td>${esc(p.expand?.group?.name || "")}</td><td>${esc(p.expand?.brand?.name || "")}</td><td>${esc(p.location || "")}</td><td>${esc(p.comment || "")}</td>${cost() ? `<td class="n">${fm(p.last_buy_cost, 4)}</td>` : ""}</tr>`).join("")
          : `<tr><td colspan="${H.length + 1}" class="mut">ไม่พบสินค้า</td></tr>`;
        pick(0);
      };
      const pg = pickPaging(dlg, "ppg", load);
      const search = debounce(() => load(1).catch((e) => toast(e.message, "err")), 200);
      dlg.querySelectorAll(".sprow input").forEach((el) => el.addEventListener("input", search));
      dlg.querySelectorAll(".sprow select").forEach((el) => el.addEventListener("change", search));
      $("#p_search", dlg).addEventListener("click", () => load(1));
      const keys = (e) => {
        if (e.key === "PageDown") { e.preventDefault(); pg.go(pg.page + 1); }
        if (e.key === "PageUp") { e.preventDefault(); pg.go(pg.page - 1); }
        if (e.key === "ArrowDown") { e.preventDefault(); if (sel >= rows.length - 1 && pg.page < pg.pages) return pg.go(pg.page + 1); pick(Math.min(rows.length - 1, sel + 1)); }
        if (e.key === "ArrowUp") { e.preventDefault(); pick(Math.max(0, sel - 1)); }
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      };
      dlg.querySelectorAll(".sprow input").forEach((el) => el.addEventListener("keydown", keys));
      tbody.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) pick(+tr.dataset.i); });
      tbody.addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) choose(+tr.dataset.i); });
      $("#pu", dlg).addEventListener("click", (e) => { const tr = e.target.closest("tr[data-u]"); if (tr) { usel = +tr.dataset.u; paintUnits(); } });
      // OK picks the selected product (the dialog's own OK button)
      dlg.querySelector(".dlg-btns").addEventListener("click", (e) => {
        if (!e.target.closest("button.p") || chosen) return;
        if (onPick && rows[sel]) { e.stopPropagation(); return choose(sel); }
        if (rows[sel]) chosen = rows[sel]; else { e.stopPropagation(); toast("เลือกสินค้าก่อน", "err"); }
      }, true);
      // product and unit buttons: the same dialogs as Data > Product
      const run = (fn) => () => fn().catch((err) => toast(err.message, "err"));
      const P = () => import("./pages/products.js");
      const need = () => rows[sel] || (toast("เลือกสินค้าก่อน", "err"), null);
      const after = async (rec) => { if (!rec) return; input.value = rec.name; await load(1); };
      $("#p_add", dlg).addEventListener("click", run(async () => after(await (await P()).editProduct(null, refs))));
      $("#p_clone", dlg).addEventListener("click", run(async () => { const p = need(); if (p) after(await (await P()).editProduct({ ...p, id: undefined, legacy_pn: 0, barcode: "", image: "" }, { ...refs, clone: true })); }));
      $("#p_edit", dlg).addEventListener("click", run(async () => { const p = need(); if (p) { const rec = await (await P()).editProduct(await col("products").get(p.id), refs); if (rec) await load(pg.page); } }));
      $("#p_del", dlg).addEventListener("click", run(async () => { const p = need(); if (p && (await (await P()).cancelProduct(p))) await load(pg.page); }));
      $("#u_add", dlg).addEventListener("click", run(async () => { const p = need(); if (p && (await (await P()).unitDialog(p, null))) await detail(); }));
      $("#u_edit", dlg).addEventListener("click", run(async () => { const p = need(); if (!p) return; if (!units[usel]) return toast("เลือกหน่วยก่อน", "err"); if (await (await P()).unitDialog(p, units[usel])) await detail(); }));
      $("#u_del", dlg).addEventListener("click", run(async () => { const p = need(); if (p && (await (await P()).deleteUnit(p, units[usel]))) await detail(); }));
      $("#u_def", dlg).addEventListener("click", run(async () => { if (need() && (await (await P()).setDefaultUnit(units, units[usel]))) await detail(); }));
      load(1).catch((e) => toast(e.message, "err"));
    },
  });
  return chosen;
}

// Select Service (เลือกบริการ), like SabuySoft: Service Name / Product Group / Status, the list, Add / Edit / Cancel, OK.
export async function pickService({ onPick = null } = {}) {
  let chosen = null;
  const groups = await col("product_groups").all({ sort: "name" }).catch(() => []);
  const H = ["รหัสบริการ", "ชื่อบริการ", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5", "กลุ่มสินค้า", "Hot Product", "Status", "Create Officer", "Create Time"];
  const th = (h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
  await dialog({
    title: "Select Service (เลือกบริการ)",
    wide: true,
    body: `<div class="selp sels">
      <div class="sprow"><label class="w3">Service Name (ชื่อบริการ)<input id="sq" autocomplete="off" autofocus></label>
        <label class="w3">Product Group (กลุ่มสินค้า)<select id="s_grp"><option value="">ไม่ระบุกลุ่มสินค้า</option>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
        <label class="w3">Status<select id="s_st">${opts(STATUS_P, "1")}</select></label></div>
      <div class="spcap"><span>Service Detail (รายการ บริการ)</span><span id="scnt">0 รายการ</span></div>
      <div class="tw sgrid"><table><thead><tr>${H.map(th).join("")}</tr></thead><tbody id="sr"></tbody></table></div>
      <div class="spbtns"><button type="button" id="s_add" class="ic"><i class="g">✚</i> Add (เพิ่มบริการ)</button><button type="button" id="s_edit" class="ic"><i>✎</i> Edit (แก้ไขบริการ)</button><button type="button" id="s_cancel" class="ic"><i class="r">✖</i> Cancel (ยกเลิกบริการ)</button><span class="sp"></span><button type="button" id="s_search" class="ic">🔍 Search (ค้นหา)</button></div>
    </div>`,
    buttons: [{ label: "⏻ Close", value: null }, { label: "✔ OK", value: "ok", cls: "p" }],
    onOpen(dlg) {
      dlg.classList.add("selpdlg", "selsdlg");
      const input = $("#sq", dlg);
      const tbody = $("#sr", dlg);
      let rows = [];
      let sel = 0;
      const paint = () => $$("tr", tbody).forEach((tr, i) => { tr.classList.toggle("sel", i === sel); if (i === sel) tr.scrollIntoView({ block: "nearest" }); });
      const choose = (i) => {
        if (onPick) { if (rows[i]) { onPick(rows[i]); toast(`เพิ่ม ${rows[i].name} แล้ว · เลือกต่อได้ หรือกด Close`, "ok"); } return; }
        chosen = rows[i]; if (chosen) dlg.querySelector(".dlg-btns button").click();
      };
      const load = async () => {
        const parts = [];
        input.value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`name ~ ${q(w)}`));
        if ($("#s_grp", dlg).value) parts.push(`group = ${q($("#s_grp", dlg).value)}`);
        if ($("#s_st", dlg).value) parts.push(`active = ${$("#s_st", dlg).value === "1"}`);
        rows = await col("services").all({ filter: parts.join(" && "), sort: "legacy_id,name", expand: "group,created_by" });
        sel = 0;
        $("#scnt", dlg).textContent = `${rows.length.toLocaleString("th-TH")} รายการ`;
        tbody.innerHTML = rows.length
          ? rows.map((r, i) => `<tr class="click ${r.active ? "" : "void"}" data-i="${i}"><td class="n">${r.legacy_id || ""}</td><td class="nm">${esc(r.name)}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="n">${fm(r["price" + n])}</td>`).join("")}<td>${esc(r.expand?.group?.name || "")}</td><td class="c">${r.hot ? "✔" : ""}</td><td>${r.active ? "" : "ยกเลิก"}</td><td>${esc(r.expand?.created_by?.name || "")}</td><td>${r.ctime ? thDate(r.ctime) : ""}</td></tr>`).join("")
          : `<tr><td colspan="${H.length}" class="mut">ไม่พบบริการ (กด Add เพื่อเพิ่ม หรือปิดแล้วพิมพ์รายการเอง)</td></tr>`;
        paint();
      };
      const search = debounce(() => load().catch((e) => toast(e.message, "err")), 200);
      input.addEventListener("input", search);
      dlg.querySelectorAll(".sprow select").forEach((el) => el.addEventListener("change", search));
      $("#s_search", dlg).addEventListener("click", search);
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); paint(); }
        if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      });
      tbody.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) { sel = +tr.dataset.i; paint(); } });
      tbody.addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) choose(+tr.dataset.i); });
      dlg.querySelector(".dlg-btns").addEventListener("click", (e) => {
        if (!e.target.closest("button.p") || chosen) return;
        if (onPick && rows[sel]) { e.stopPropagation(); return choose(sel); }
        if (rows[sel]) chosen = rows[sel]; else { e.stopPropagation(); toast("เลือกบริการก่อน", "err"); }
      }, true);
      const run = (fn) => () => fn().catch((err) => toast(err.message, "err"));
      const X = () => import("./pages/extended.js");
      $("#s_add", dlg).addEventListener("click", run(async () => { const r = await (await X()).serviceDialog(null, groups); if (r) { input.value = r.name; await load(); } }));
      $("#s_edit", dlg).addEventListener("click", run(async () => { const r = rows[sel]; if (!r) return toast("เลือกบริการก่อน", "err"); if (await (await X()).serviceDialog(r, groups)) await load(); }));
      $("#s_cancel", dlg).addEventListener("click", run(async () => { const r = rows[sel]; if (!r) return toast("เลือกบริการก่อน", "err"); if (await (await X()).cancelService(r)) await load(); }));
      load().catch((e) => toast(e.message, "err"));
    },
  });
  return chosen;
}

// Select Customer / Select Supplier (เลือกลูกค้า / เลือกผู้จำหน่าย), like SabuySoft's window from the Sell
// and Buy screens, but compact (owner, 2569-12-29): one row with "search by" + one search box instead of a box
// for every field; the grid (100 a page + mouse wheel) takes the rest. Add (เพิ่ม) a new one right here; OK, a
// double click, or Enter on the picked row confirms. Close leaves without choosing.
// { ship: true } (Sell): a second table lists the picked customer's shipping addresses, 10 a page, to choose, add or edit.
const fullAddr = (c) => [c.address, c.sub_district, c.district, c.province, c.zipcode].filter(Boolean).join(" ");
const idn = (n) => (n ? Number(n).toLocaleString("en-US") : "");
const zc = (v, dec = 2) => `<td class="n${Number(v) ? "" : " z"}">${dec ? fm(v) : Number(v || 0)}</td>`;
const CONTACT = {
  customers: {
    title: "Select Customer (เลือกลูกค้า)",
    noun: "ลูกค้า",
    bg: "lemon",
    fields: [
      ["name", "ชื่อลูกค้า", ["name"]],
      ["phone", "เบอร์โทร / มือถือ", ["tel", "mobile"]],
      ["addr", "ที่อยู่", ["address", "sub_district", "district", "province", "zipcode"]],
      ["contact", "ชื่อผู้ติดต่อ", ["contact"]],
      ["code", "รหัสลูกค้า", ["code"]],
      ["barcode", "Barcode", ["barcode"]],
      ["tax", "เลขผู้เสียภาษี", ["tax_id"]],
    ],
    // the owner's order: name, contact, phone, address, tax ID; then the rest
    heads: ["ชื่อลูกค้า", "ชื่อผู้ติดต่อ", "เบอร์มือถือ", "เบอร์โทรศัพท์", "ที่อยู่", "เลขผู้เสียภาษี", "ชื่อสาขาตามกรมสรรพากร", "#เครดิต (วัน)", "#ส่วนลด (%)", "#วงเงินเครดิต", "#ช่องราคาขาย", "ระดับสมาชิก", "~ID", "~รหัส", "~Barcode"],
    sort: ["name", "contact", "mobile", "tel", "address", "tax_id", "rd_branch", "credit_days", "discount_pct", "credit_limit", "price_level", "member_level", "legacy_no", "code", "barcode"],
    row: (c) => `<td class="nm">${esc(c.name)}</td><td class="ct">${esc(c.contact)}</td><td class="ph">${esc(c.mobile)}</td><td class="ph">${esc(c.tel)}</td><td class="addr">${esc(fullAddr(c))}</td><td>${esc(c.tax_id)}</td><td>${esc(c.rd_branch)}</td>${zc(c.credit_days, 0)}${zc(c.discount_pct)}${zc(c.credit_limit)}<td class="n">${c.price_level || 1}</td><td>${esc(c.member_level || "")}</td><td class="n min">${idn(c.legacy_no)}</td><td class="min">${esc(c.code)}</td><td class="min">${esc(c.barcode)}</td>`,
    can: () => auth.can("AddCustomer"),
  },
  suppliers: {
    title: "Select Supplier (เลือกผู้จำหน่าย)",
    noun: "ผู้จำหน่าย",
    bg: "peach",
    fields: [
      ["name", "ชื่อเจ้าหนี้", ["name"]],
      ["phone", "เบอร์โทร / มือถือ", ["tel", "mobile"]],
      ["code", "รหัสเจ้าหนี้", ["code"]],
      ["tax", "เลขผู้เสียภาษี", ["tax_id"]],
    ],
    heads: ["ชื่อเจ้าหนี้", "ชื่อผู้ติดต่อ", "เบอร์มือถือ", "เบอร์โทรศัพท์", "ที่อยู่", "เลขผู้เสียภาษี", "ชื่อสาขาตามกรมสรรพากร", "#เครดิต (วัน)", "#ส่วนลด (%)", "FAX", "~ID", "~รหัส"],
    sort: ["name", "contact", "mobile", "tel", "address", "tax_id", "rd_branch", "credit_days", "discount_pct", "fax", "legacy_no", "code"],
    row: (c) => `<td class="nm">${esc(c.name)}</td><td class="ct">${esc(c.contact)}</td><td class="ph">${esc(c.mobile)}</td><td class="ph">${esc(c.tel)}</td><td class="addr">${esc(c.address)}</td><td>${esc(c.tax_id)}</td><td>${esc(c.rd_branch)}</td>${zc(c.credit_days, 0)}${zc(c.discount_pct)}<td>${esc(c.fax)}</td><td class="n min">${idn(c.legacy_no)}</td><td class="min">${esc(c.code)}</td>`,
    can: () => auth.can("AddSupplier"),
  },
};

// a phone number is found however it was keyed in: 0618737990, 061-8737990 or 061-873-7990
const phoneForms = (w) => {
  const n = w.replace(/\D/g, "");
  if (!/^[\d-]+$/.test(w) || n.length < 4) return [w];
  return [...new Set([w, n, `${n.slice(0, 3)}-${n.slice(3)}`, ...(n.length > 6 ? [`${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`] : [])])];
};

/** Returns the chosen record or null; with { ship: true } returns { customer, ship } (ship = the address record,
 *  null = same as the customer's address, undefined = not loaded yet, use the default one). */
export async function pickContact(collection, title, { ship = false } = {}) {
  const d = CONTACT[collection];
  let chosen = null;
  let shipList = null; // the picked row's shipping addresses (null = still loading)
  let shipVal = "";
  // "~" = as narrow as can be (ID, code, barcode: hardly ever searched by, so they come last; the details box has them in full)
  const th = (h) => (h[0] === "~" ? `<th class="min">${esc(h.slice(1))}</th>` : h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
  await dialog({
    title: title && !/^เลือก(ลูกค้า|ผู้จำหน่าย)$/.test(title) ? `${d.title} · ${title}` : d.title,
    wide: true,
    body: `<div class="selp selc ${d.bg}">
      <div class="selbar">
        <select id="k_by" title="ค้นหาด้วย">${d.fields.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>
        <input id="k_q" type="search" autocomplete="off">
        <select id="k_st" title="Status">${opts(STATUS_P, "1")}</select>
        <button type="button" id="k_add" class="ic"><i class="g">✚</i> เพิ่ม</button><button type="button" id="k_edit" class="ic"><i>✎</i> แก้ไข</button>
      </div>
      <div class="kmid"><div class="tw sgrid" id="kgrid"><table><thead><tr>${d.heads.map(th).join("")}</tr></thead><tbody id="kr"></tbody></table></div>
      <div class="cinfo" id="k_info"></div></div>
      ${ship ? `<div class="selbar selship"><b>ที่อยู่จัดส่ง</b><span id="k_shipof"></span><input id="k_shipq" type="search" autocomplete="off" placeholder="ค้นหาที่อยู่ ผู้ติดต่อ หรือเบอร์โทร"><button type="button" id="k_shipadd" class="ic"><i class="g">✚</i> เพิ่มที่อยู่</button><button type="button" id="k_shipedit" class="ic"><i>✎</i> แก้ไขที่อยู่</button></div>
      <div class="tw sgrid shipgrid" id="k_shipgrid" data-ssort="1"><table><thead><tr><th>ใช้บ่อย</th><th class="n">ID</th><th>ที่อยู่จัดส่ง</th><th>ผู้ติดต่อ</th><th>โทร</th></tr></thead><tbody id="k_ship"></tbody></table></div>
      ${pageBar("kspg")}` : ""}
      ${pageBar("kpg")}
    </div>`,
    buttons: [{ label: "Close", value: null }, { label: "✔ OK", value: "ok", cls: "p" }],
    onOpen(dlg) {
      dlg.classList.add("selpdlg", "selcdlg");
      $(".dlg-btns", dlg).append($(ship ? "#kspg" : "#kpg", dlg)); // the last table's pager shares the OK / Close row
      if (ship) $(".kmid", dlg).after($("#kpg", dlg));
      const tbody = $("#kr", dlg);
      let rows = [];
      let sel = 0;
      const paint = () => { $$("tr[data-i]", tbody).forEach((tr) => { const on = +tr.dataset.i === sel; tr.classList.toggle("sel", on); if (on) tr.scrollIntoView({ block: "nearest" }); }); showInfo(); if (ship) showShip(); };
      // the picked row in full, beside the table (under it on a phone): its columns are too wide to see all at once
      const showInfo = () => {
        const c = rows[sel];
        const it = (label, val, cls = "") => `<span class="${cls}"><i>${label}</i> ${val ? esc(val) : `<em>ไม่มีข้อมูล</em>`}</span>`;
        const box = $("#k_info", dlg);
        box.innerHTML = !c ? "" :
          `<div><b>${esc(c.name)}</b>${c.rd_branch ? ` <span>(${esc(c.rd_branch)})</span>` : ""}</div>` +
          `<div class="ids">${[["ID", idn(c.legacy_no)], ["รหัส", c.code], ["Barcode", c.barcode]].filter((x) => x[1]).map((x) => `${x[0]} ${esc(x[1])}`).join(" · ")}</div>` +
          `<div class="cols">${it("ผู้ติดต่อ", c.contact)}${it("โทร", [...new Set([c.mobile, c.tel].map((x) => (x || "").trim()).filter(Boolean))].join(" , "))}</div>` +
          `<div>${it("ที่อยู่", fullAddr(c))}</div>` +
          `<div>${it("เลขผู้เสียภาษี", c.tax_id)}</div>`;
        box.scrollTop = 0;
      };
      // shipping addresses of the picked row; the ใช้บ่อย one is chosen by default
      let shipFor = null;
      const SHIP_PER = 10;
      // the addresses that match the search box (every word), as indexes into shipList
      const shipFound = () => {
        const words = v("k_shipq").toLowerCase().split(/\s+/).filter(Boolean);
        return (shipList || []).map((a, i) => i).filter((i) => {
          const a = shipList[i];
          const text = [a.label, a.address, a.contact, a.tel].join(" ").toLowerCase();
          return words.every((w) => text.includes(w) || (/^[\d-]{4,}$/.test(w) && text.replace(/(\d)-(?=\d)/g, "$1").includes(w.replace(/-/g, ""))));
        });
      };
      // page n of the addresses; "same as the customer's address" stays on top of every page
      const paintShip = (n) => {
        const list = shipFound();
        n ||= Math.floor(Math.max(0, list.indexOf(Number(shipVal || -1))) / SHIP_PER) + 1; // the page of the chosen address
        const c = rows[sel];
        const at = (n - 1) * SHIP_PER;
        const tr = (val, cells) => `<tr class="click ${val === shipVal ? "sel" : ""}" data-s="${val}">${cells}</tr>`;
        $("#k_shipof", dlg).textContent = c ? `ของ ${c.name}` : "";
        $("#k_ship", dlg).innerHTML = !c ? "" : !shipList ? `<tr><td colspan="5" class="mut">...</td></tr>` :
          tr("", `<td></td><td></td><td class="saddr">ที่เดียวกับที่อยู่ลูกค้า${fullAddr(c) ? ": " + esc(fullAddr(c)) : ""}</td><td></td><td></td>`) +
          list.slice(at, at + SHIP_PER).map((i) => [i, shipList[i]]).map(([i, a]) => tr(String(i), `<td class="c">${a.use_default ? "★" : ""}</td><td class="n">${a.legacy_id || ""}</td><td class="saddr">${esc([a.label, a.address].filter(Boolean).join(" · "))}</td><td>${esc(a.contact)}</td><td>${esc(a.tel)}</td>`)).join("") +
          (!list.length && v("k_shipq") ? `<tr><td colspan="5" class="mut">ไม่พบที่อยู่ที่ค้นหา (กด เพิ่มที่อยู่ เพื่อเพิ่มใหม่)</td></tr>` : "");
        spg.set({ page: n, totalPages: Math.ceil(list.length / SHIP_PER), totalItems: list.length });
        $("#k_shipadd", dlg).disabled = !shipList;
        $("#k_shipedit", dlg).disabled = !shipList || shipVal === "";
      };
      const spg = ship && pickPaging(dlg, "kspg", (n) => paintShip(n), $("#k_shipgrid", dlg), true);
      const fetchShip = async (pickId) => {
        const id = shipFor;
        const list = id ? await loadShip(id).catch((e) => { toast(e.message, "err"); return null; }) : null;
        if (id !== shipFor) return; // another row was picked meanwhile
        shipList = list;
        const i = list ? list.findIndex((a) => (pickId ? a.id === pickId : a.use_default)) : -1;
        shipVal = i < 0 ? "" : String(i);
        if (pickId) $("#k_shipq", dlg).value = ""; // just added or edited: show it among all of them
        paintShip();
      };
      const fetchSoon = debounce(() => fetchShip(), 120);
      const showShip = () => {
        const id = rows[sel]?.id || "";
        if (id === shipFor) return;
        shipFor = id;
        shipList = null;
        shipVal = "";
        $("#k_shipq", dlg).value = "";
        paintShip();
        fetchSoon();
      };
      const choose = (i) => { if (i !== sel) { sel = i; paint(); } chosen = rows[i]; if (chosen) dlg.querySelector(".dlg-btns button").click(); };
      const v = (id) => ($("#" + id, dlg)?.value || "").trim();
      const filter = () => {
        const parts = [];
        if (v("k_st")) parts.push(`active = ${v("k_st") === "1"}`);
        const [key, , cols] = d.fields.find((f) => f[0] === v("k_by"));
        for (const w of v("k_q").split(/\s+/).filter(Boolean))
          parts.push("(" + cols.flatMap((f) => (key === "phone" ? phoneForms(w) : [w]).map((x) => `${f} ~ ${q(x)}`)).join(" || ") + ")");
        return parts.join(" && ");
      };
      let seq = 0;
      const load = async (page = 1) => {
        const my = ++seq;
        const r = await col(collection).list({ filter: filter(), sort: sorter.sort() || "name,id", page, perPage: PER });
        if (my !== seq) return; // a newer search is on its way
        pg.set(r);
        rows = r.items;
        sel = 0;
        tbody.innerHTML = rows.length
          ? rows.map((c, i) => `<tr class="click ${c.active ? "" : "void"}" data-i="${i}">${d.row(c)}</tr>`).join("")
          : `<tr><td colspan="${d.heads.length}" class="mut">ไม่พบ${d.noun} (กด เพิ่ม เพื่อเพิ่ม${d.noun}ใหม่)</td></tr>`;
        paint();
      };
      const pg = pickPaging(dlg, "kpg", load, $("#kgrid", dlg));
      // a column head sorts every match on the server, not just the page on screen
      const sorter = sortableHeads($("#kgrid", dlg), () => d.sort, () => { sorter.mark(); run(); });
      sorter.mark();
      const run = () => load(1).catch((e) => toast(e.message, "err"));
      const search = debounce(run, 250);
      const box = $("#k_q", dlg);
      const hint = () => { box.placeholder = "ค้นหาด้วย" + $("#k_by", dlg).selectedOptions[0].textContent; };
      hint();
      box.addEventListener("input", search);
      $("#k_st", dlg).addEventListener("change", run);
      $("#k_by", dlg).addEventListener("change", () => { hint(); if (v("k_q")) run(); box.focus(); box.select(); });
      if (ship) {
        // searching picks the first match, like the customer table; an empty box goes back to the ใช้บ่อย one
        const shipBox = $("#k_shipq", dlg);
        shipBox.addEventListener("input", () => {
          const i = v("k_shipq") ? shipFound()[0] ?? -1 : (shipList || []).findIndex((a) => a.use_default);
          shipVal = i < 0 ? "" : String(i);
          paintShip();
        });
        shipBox.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); if (shipList) choose(sel); }
          if (e.key === "PageDown") { e.preventDefault(); spg.go(spg.page + 1); }
          if (e.key === "PageUp") { e.preventDefault(); spg.go(spg.page - 1); }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const all = ["", ...shipFound().map(String)];
            shipVal = all[Math.max(0, Math.min(all.length - 1, all.indexOf(shipVal) + (e.key === "ArrowDown" ? 1 : -1)))];
            paintShip();
          }
        });
        // a click picks the address; a double click also confirms the customer with it
        $("#k_ship", dlg).addEventListener("click", (e) => {
          const tr = e.target.closest("tr[data-s]");
          if (!tr) return;
          shipVal = tr.dataset.s;
          $$("tr[data-s]", tr.parentElement).forEach((x) => x.classList.toggle("sel", x === tr));
          $("#k_shipedit", dlg).disabled = shipVal === "";
        });
        $("#k_ship", dlg).addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-s]")) choose(sel); });
        const edit = async (a) => {
          const c = rows[sel];
          if (!c || !shipList) return;
          const rec = await shipDialog(c, a, shipList);
          if (rec) await fetchShip(rec.id);
        };
        $("#k_shipadd", dlg).addEventListener("click", () => edit(null).catch((e) => toast(e.message, "err")));
        $("#k_shipedit", dlg).addEventListener("click", () => edit(shipList[shipVal]).catch((e) => toast(e.message, "err")));
      }
      box.addEventListener("keydown", (e) => {
        if (e.key === "PageDown") { e.preventDefault(); pg.go(pg.page + 1); }
        if (e.key === "PageUp") { e.preventDefault(); pg.go(pg.page - 1); }
        if (e.key === "ArrowDown") { e.preventDefault(); if (sel >= rows.length - 1 && pg.page < pg.pages) return pg.go(pg.page + 1); sel = Math.min(rows.length - 1, sel + 1); paint(); }
        if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      });
      // a click picks the row; OK, a double click or Enter confirms (SabuySoft)
      tbody.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) { sel = +tr.dataset.i; paint(); tbody.closest(".tw").focus(); } });
      tbody.addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) choose(+tr.dataset.i); });
      const tw = tbody.closest(".tw");
      tw.tabIndex = -1;
      tw.addEventListener("keydown", (e) => {
        if (e.target.closest("input,select")) return;
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); paint(); }
        if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      });
      dlg.querySelector(".dlg-btns").addEventListener("click", (e) => { if (!e.target.closest("button.p") || chosen) return; if (rows[sel]) chosen = rows[sel]; else { e.stopPropagation(); toast(`เลือก${d.noun}ก่อน`, "err"); } }, true);
      // Add (เพิ่ม): a new customer / supplier from this window (SabuySoft); it is picked once saved
      const C = () => import("./pages/contacts.js");
      $("#k_add", dlg).addEventListener("click", async () => {
        if (!d.can()) return toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err");
        try {
          const rec = await (await C()).editContact(collection, null);
          if (!rec) return;
          $("#k_by", dlg).value = "name";
          hint();
          box.value = rec.name;
          await load(1);
          const i = rows.findIndex((r) => r.id === rec.id);
          if (i >= 0) { sel = i; paint(); }
        } catch (err) { toast(err.message, "err"); }
      });
      $("#k_edit", dlg).addEventListener("click", async () => {
        const c = rows[sel];
        if (!c) return toast(`เลือก${d.noun}ก่อน`, "err");
        if (!auth.can(collection === "customers" ? "EditCustomer" : "EditSupplier")) return toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err");
        try {
          const rec = await (await C()).editContact(collection, await col(collection).get(c.id));
          if (rec) { await load(pg.page); const i = rows.findIndex((r) => r.id === rec.id); if (i >= 0) { sel = i; paint(); } }
        } catch (err) { toast(err.message, "err"); }
      });
      // type right away on a computer (dialog() focuses its first field afterwards); on a phone no keyboard over the table
      if (matchMedia("(pointer: fine)").matches) setTimeout(() => box.focus());
      run();
    },
  });
  if (!ship) return chosen;
  return chosen && { customer: chosen, ship: shipList ? shipList[shipVal] || null : undefined };
}
