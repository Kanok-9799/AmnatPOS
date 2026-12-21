// Stock Out (โอนสินค้าออก), Stock In (รับสินค้าเข้า), Stock In Out View (รายการโอนสินค้า เข้า-ออก), like the SabuySoft manual.
// Goods leave the sending branch when it saves Stock Out; the other branch checks the list and takes them in with Stock In.
// AmnatPOS: a transfer can always be edited or cancelled (also after it was received), and staff never see costs here.
import { api, auth, col, q } from "../api.js";
import { $, $$, esc, fq, thDate, ymd, table, pager, dialog, confirmBox, toast } from "../ui.js";
import { loadUnits, pickProduct, findByCode } from "../pick.js";
import { workBranch, branches, branchName, stockByBranch } from "../branch.js";
import { getSettings, doPrint } from "../print.js";

const NOPERM = "ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)";
const canOut = () => auth.can("StockOut") || auth.can("StockTransfer");
const canIn = () => auth.can("StockIn") || auth.can("StockTransfer");
const canEdit = () => auth.can("EditCancelStockOut") || auth.can("StockTransfer");
const STATUS_TH = { sent: "ยังไม่ได้รับเข้า", received: "รับเข้าแล้ว", void: "ยกเลิก" };

async function negRetry(call) {
  try {
    return await call(false);
  } catch (err) {
    if (!/^NEGSTOCK/.test(err.message || "")) throw err;
    if (!(await confirmBox(`${err.message.replace(/^NEGSTOCK\s*/, "").replace(/\.$/, "")} บันทึกต่อไหม? (ตรวจนับแล้วปรับสต็อกภายหลังได้)`, "บันทึกต่อ"))) return null;
    return call(true);
  }
}
const officerRow = () => `<div class="tr-off"><label>Officer<output>${esc(auth.user?.legacy_no || "")}</output></label><label class="grow">Officer Name (ชื่อพนักงาน)<output>${esc(auth.user?.name || "")}</output></label></div>`;
const itemsTable = (items) =>
  table(["ลำดับ", "#ID", "รหัสสินค้า", "Barcode", "ชื่อสินค้า", "#จำนวน", "หน่วย"],
    items.map((it, k) => `<tr><td class="n">${k + 1}</td><td class="n">${it.legacy_pn || ""}</td><td>${esc(it.code || "")}</td><td>${esc(it.barcode || "")}</td><td>${esc(it.name)}</td><td class="n">${fq(it.qty)}</td><td>${esc(it.unit)}</td></tr>`), "ไม่มีรายการ");

// ---------- Stock Out (โอนสินค้าออกไปยังสาขาอื่น) ----------
export async function renderOut(app) {
  if (!canOut()) return (app.innerHTML = `<p>${NOPERM}</p>`);
  app.className = "full";
  const list = await branches();
  const from = await workBranch();
  const editId = new URLSearchParams(location.hash.split("?")[1] || "").get("edit") || "";
  const old = editId ? await col("transfers").get(editId).catch(() => null) : null;
  if (editId && (!old || ["void", "replaced"].includes(old.status))) toast("ใบโอนนี้ถูกยกเลิกหรือแก้ไขไปแล้ว", "err");
  const src = old?.from_branch || from?.id;
  const others = list.filter((b) => b.id !== src && b.active !== false);
  const lines = []; // { product, qty, unit, units, decimal }
  let sel = -1;
  app.innerHTML = `<div class="trwin ss">
    <div class="trtitle">${old ? `Stock Out Edit (แก้ไขใบโอนสินค้า ${esc(old.doc_no)})` : "Stock Out (โอนสินค้าออกไปยังสาขาอื่น)"} · จากสาขา <b>${esc(branchName(list, src))}</b></div>
    <div class="tr-head"><label>Branch To Name (ส่งไปยังสาขา)<select id="to"><option value="">ไม่ระบุสาขา</option>${others.map((b) => `<option value="${b.id}" ${b.id === old?.to_branch ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>${officerRow()}
      <label class="grow">Comment (หมายเหตุ)<input id="note" value="${esc(old?.note || "")}"></label></div>
    <div class="vcap"><span>Product (รายการสินค้า)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid tr-lines" id="lines"></div>
    <div class="vbtns"><button type="button" id="b_add" class="ic"><i class="g">✚</i> <u>A</u>dd (เพิ่มสินค้า)</button><button type="button" id="b_bc" class="ic">▦ [F2] Add <u>B</u>arcode (เพิ่มโดยใช้ Barcode)</button><button type="button" id="b_edit" class="ic"><i>✎</i> <u>E</u>dit (แก้ไขสินค้า)</button><button type="button" id="b_del" class="ic"><i class="r">✖</i> <u>D</u>elete (ลบสินค้า)</button></div>
    <div class="tr-foot"><button type="button" id="b_refresh" class="pinkbtn">Refres<u>h</u> Stock</button><span class="sp"></span><button type="button" id="b_ok" class="okbtn">✔ <u>O</u>K</button><button type="button" id="b_cancel" class="cxbtn">✖ <u>C</u>ancel</button></div>
  </div>`;
  let stock = {};
  const paint = () => {
    $("#cnt").textContent = `${lines.length} รายการ`;
    $("#lines").innerHTML = table(["ลำดับ", "#ID", "รหัสสินค้า", "Barcode", "ชื่อสินค้า", "#จำนวน", "หน่วย", "จำนวนสินค้าเป็นทศนิยมได้", "#คงเหลือต้นทาง"],
      lines.map((l, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""}"><td class="n">${i + 1}</td><td class="n">${l.product.legacy_pn || ""}</td><td>${esc(l.product.code || "")}</td><td>${esc(l.product.barcode || "")}</td><td>${esc(l.product.name)}</td>
        <td class="n"><input type="number" class="n qty" data-i="${i}" min="0" step="${l.decimal ? "any" : "1"}" value="${l.qty}"></td>
        <td><select class="unit" data-i="${i}">${[l.product.unit, ...l.units.map((u) => u.name)].filter((v, k, a) => v && a.indexOf(v) === k).map((u) => `<option ${u === l.unit ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></td>
        <td class="c">${l.decimal ? "✔" : ""}</td><td class="n">${fq(stock[l.product.id]?.[src] || 0)}</td></tr>`), "กด Add (เพิ่มสินค้า) หรือ [F2] Add Barcode เพื่อเลือกสินค้าที่จะโอน");
  };
  const refresh = async () => { stock = await stockByBranch(lines.map((l) => l.product.id)); paint(); };
  const push = async (p, unit) => {
    const ex = lines.findIndex((l) => l.product.id === p.id && (!unit || l.unit === unit.name));
    if (ex >= 0) { lines[ex].qty = +(lines[ex].qty + 1).toFixed(4); sel = ex; return refresh(); }
    lines.push({ product: p, qty: 1, unit: unit?.name || p.unit, units: await loadUnits(p.id), decimal: !!p.allow_decimal });
    sel = lines.length - 1;
    await refresh();
  };
  if (old && !["void", "replaced"].includes(old.status)) {
    for (const it of old.items || []) {
      const p = await col("products").get(it.product).catch(() => ({ id: it.product, name: it.name, code: it.code, barcode: it.barcode, unit: it.unit, legacy_pn: it.legacy_pn }));
      lines.push({ product: p, qty: it.qty, unit: it.unit, units: await loadUnits(it.product), decimal: !!it.decimal });
    }
    sel = lines.length ? 0 : -1;
  }
  await refresh();
  const add = async () => { const p = await pickProduct(""); if (p) await push(p); };
  const addBarcode = async () => {
    // like SabuySoft's Add Barcode window: scan each product once, set quantities in the list afterwards
    await dialog({
      title: "Add Barcode (เพิ่มสินค้าโดยใช้ Barcode)",
      body: `<label>Product Barcode (Barcode สินค้า)<input id="bcin" autofocus autocomplete="off"></label><p>ชื่อสินค้าที่ป้อนไปล่าสุด -> <b id="bclast"></b></p>`,
      buttons: [{ label: "Close", value: null }],
      onOpen(dlg) {
        const inp = $("#bcin", dlg);
        inp.addEventListener("keydown", async (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const code = inp.value.trim();
          inp.value = "";
          if (!code) return;
          const hit = await findByCode(code);
          if (!hit) { $("#bclast", dlg).textContent = `ไม่พบ Barcode ${code}`; return; }
          await push(hit.product, hit.unit);
          $("#bclast", dlg).textContent = hit.product.name;
        });
      },
    });
  };
  $("#lines").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = +tr.dataset.i;
    $$("#lines tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.i === sel));
  });
  $("#lines").addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    if (e.target.classList.contains("qty")) lines[i].qty = Number(e.target.value) || 0;
    if (e.target.classList.contains("unit")) lines[i].unit = e.target.value;
  });
  $("#b_add").addEventListener("click", add);
  $("#b_bc").addEventListener("click", addBarcode);
  $("#b_edit").addEventListener("click", () => { const inp = $(`#lines input.qty[data-i="${sel}"]`); if (inp) { inp.focus(); inp.select(); } else toast("เลือกบรรทัดก่อน", "err"); });
  $("#b_del").addEventListener("click", () => { if (sel < 0 || !lines[sel]) return toast("เลือกบรรทัดก่อน", "err"); lines.splice(sel, 1); sel = Math.min(sel, lines.length - 1); paint(); });
  $("#b_refresh").addEventListener("click", refresh);
  $("#b_cancel").addEventListener("click", () => (location.hash = old ? "#/transfers" : "#/sell"));
  const onKey = (e) => {
    if (!document.body.contains($("#b_bc"))) return document.removeEventListener("keydown", onKey);
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F2") { e.preventDefault(); addBarcode(); }
  };
  document.addEventListener("keydown", onKey);
  $("#b_ok").addEventListener("click", async () => {
    const use = lines.filter((l) => l.qty > 0);
    if (!$("#to").value) return toast("เลือก Branch To Name (ส่งไปยังสาขา) ก่อน", "err");
    if (!use.length) return toast("ยังไม่มีสินค้าที่จะโอน", "err");
    if (!(await confirmBox(`บันทึกโอนสินค้า ${use.length} รายการ ไปสาขา ${branchName(list, $("#to").value)}?`, "บันทึก"))) return;
    try {
      const r = await negRetry((force) => api("/pos/transfer/out", { method: "POST", body: { from_branch: src, to_branch: $("#to").value, note: $("#note").value, replaces: old?.id, force, lines: use.map((l) => ({ product: l.product.id, unit: l.unit, qty: l.qty })) } }));
      if (!r) return;
      toast(`บันทึกใบโอน ${r.doc_no} แล้ว${r.status === "received" ? " (รับเข้าแล้ว)" : " รอสาขาปลายทางรับเข้า"}`, "ok");
      if (old) return (location.hash = `#/transfers?id=${r.id}`);
      lines.length = 0;
      sel = -1;
      $("#note").value = "";
      paint();
    } catch (err) {
      toast(err.message, "err");
    }
  });
}

// ---------- Stock In (รับสินค้าเข้าจากสาขาอื่น) ----------
export async function renderIn(app) {
  if (!canIn()) return (app.innerHTML = `<p>${NOPERM}</p>`);
  app.className = "full";
  const list = await branches();
  const here = await workBranch();
  app.innerHTML = `<div class="trwin ss">
    <div class="trtitle">Stock In (รับสินค้าเข้าจากสาขาอื่น) · สาขา <b>${esc(here?.name || "")}</b></div>
    <div class="tr-head">${officerRow()}</div>
    <div class="vcap"><span><u>S</u>elect Receive Bill (เลือกรายการใบโอนเพื่อรับสินค้าเข้า)</span><span id="bcnt">0 รายการ</span></div>
    <div class="vgrid" id="bills"></div>
    <div class="vcap"><span>Product (รายการสินค้า)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid" id="items"></div>
    <div class="tr-foot"><span class="sp"></span><button type="button" id="b_ok" class="okbtn">✔ <u>O</u>K (รับเข้า)</button><button type="button" id="b_cancel" class="cxbtn">✖ <u>C</u>ancel</button></div>
  </div>`;
  let rows = [];
  let selId = "";
  const pick = (id) => {
    selId = id;
    $$("#bills tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    const t = rows.find((r) => r.id === id);
    $("#icnt").textContent = `${t?.items?.length || 0} รายการ`;
    $("#items").innerHTML = t ? itemsTable(t.items || []) : "";
  };
  const load = async () => {
    rows = await col("transfers").all({ filter: `to_branch = ${q(here?.id || "")} && status = "sent"`, sort: "created", expand: "user" });
    $("#bcnt").textContent = `${rows.length} รายการ`;
    $("#bills").innerHTML = table(["ID", "ชื่อสาขาต้นทาง", "ชื่อสาขาปลายทาง", "พนักงานที่โอนสินค้าออก", "หมายเหตุ", "Create Time"],
      rows.map((t) => `<tr data-id="${t.id}" class="click"><td>${esc(t.doc_no)}</td><td>${esc(branchName(list, t.from_branch))}</td><td>${esc(branchName(list, t.to_branch))}</td><td>${esc(t.expand?.user?.name || "")}</td><td>${esc(t.note || "")}</td><td>${thDate(t.first_at || t.created)}</td></tr>`),
      "ไม่มีใบโอนที่รอรับเข้าสาขานี้");
    pick(rows.some((r) => r.id === selId) ? selId : rows[0]?.id || "");
  };
  $("#bills").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  $("#b_cancel").addEventListener("click", () => (location.hash = "#/sell"));
  $("#b_ok").addEventListener("click", async () => {
    const t = rows.find((r) => r.id === selId);
    if (!t) return toast("เลือกใบโอนที่จะรับเข้าก่อน", "err");
    if (!(await confirmBox(`รับสินค้าเข้าตามใบโอน ${t.doc_no} (${t.items?.length || 0} รายการ) จากสาขา ${branchName(list, t.from_branch)}?`, "รับเข้า"))) return;
    try {
      await api(`/pos/transfer/${t.id}/in`, { method: "POST", body: {} });
      toast(`รับสินค้าเข้าตามใบโอน ${t.doc_no} แล้ว`, "ok");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
  });
  await load();
}

// ---------- Stock In Out View (รายการโอนสินค้า เข้า-ออก) ----------
export async function renderView(app) {
  if (!(auth.can("StockInOutDetail") || canOut() || canIn())) return (app.innerHTML = `<p>${NOPERM}</p>`);
  app.className = "full";
  const list = await branches();
  const here = await workBranch();
  const today = ymd();
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  const bopt = (v) => `<option value="">- ทุกสาขา -</option>` + list.map((b) => `<option value="${b.id}" ${b.id === v ? "selected" : ""}>${esc(b.name)}</option>`).join("");
  app.innerHTML = `<div class="bview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane">
      <label>Branch From (สาขาต้นทาง)<select id="f_from">${bopt("")}</select></label>
      <label>Branch To (สาขาปลายทาง)<select id="f_to">${bopt("")}</select></label>
      <label>ID (เลขที่ใบโอนสินค้า)<input id="f_doc"></label>
      <label>Receive (รับเข้าแล้ว/ยังไม่ได้รับเข้า)<select id="f_rcv"><option value="">ดูทุกรายการ</option><option value="sent">ยังไม่ได้รับสินค้าเข้า</option><option value="received">รับสินค้าเข้าแล้ว</option></select></label>
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ดูเฉพาะที่ไม่ได้ใช้แล้ว</option><option value="">ดูทุกสถานะ</option></select></label>
      <label class="chk"><input type="checkbox" id="f_mine" checked> เฉพาะใบโอนของสาขา ${esc(here?.name || "")}</label></div></div>
      <div class="vdate"><label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today}"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label></div></div>
    <div class="vcap"><span>Stock In - Out (รายการโอนสินค้า เข้า-ออก) <small class="mut">แถบสีเหลือง = ยังไม่ได้รับเข้า</small></span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete (ยกเลิก)</button><button type="button" id="b_print" class="gbtn">🖶 Print (พิมพ์)</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vcap"><span>Product (รายการสินค้า)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  if (selId) {
    const t = await col("transfers").get(selId).catch(() => null);
    if (t) $("#from").value = ymd(new Date(String(t.first_at || t.created).replace(" ", "T")));
  }
  let rows = [];
  let page = 1;
  const day = (v, plus = 0) => q(new Date(new Date(v + "T00:00:00").getTime() + plus).toISOString().replace("T", " "));
  async function load() {
    const parts = [`created >= ${day($("#from").value)}`, `created < ${day($("#to").value, 86400000)}`];
    const st = $("#f_st").value;
    parts.push(st === "active" ? `(status = "sent" || status = "received")` : st === "void" ? `status = "void"` : `status != "replaced"`);
    if ($("#f_rcv").value) parts.push(`status = ${q($("#f_rcv").value)}`);
    if ($("#f_from").value) parts.push(`from_branch = ${q($("#f_from").value)}`);
    if ($("#f_to").value) parts.push(`to_branch = ${q($("#f_to").value)}`);
    if ($("#f_doc").value.trim()) parts.push(`doc_no ~ ${q($("#f_doc").value.trim())}`);
    if ($("#f_mine").checked && here) parts.push(`(from_branch = ${q(here.id)} || to_branch = ${q(here.id)})`);
    const r = await col("transfers").list({ filter: parts.join(" && "), sort: "-created", page, perPage: 100, expand: "user,received_by,created_by,updated_by" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    const codeOf = (id) => list.find((b) => b.id === id)?.code || "";
    $("#grid").innerHTML = table(["ID", "รหัสสาขาต้นทาง", "ชื่อสาขาต้นทาง", "ชื่อสาขาปลายทาง", "พนักงานที่โอนสินค้าออก", "รับเข้า", "เวลารับเข้า", "พนักงานที่รับสินค้าเข้า", "วันที่ออกใบโอนสินค้า", "หมายเหตุ", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
      rows.map((t) => {
        const edited = t.edit_count > 0 || t.status === "void";
        return `<tr data-id="${t.id}" class="click ${t.status === "sent" ? "wait" : ""} ${t.status === "void" ? "void" : ""}"><td>${esc(t.doc_no)}</td><td>${esc(codeOf(t.from_branch))}</td><td>${esc(branchName(list, t.from_branch))}</td><td>${esc(branchName(list, t.to_branch))}</td><td>${esc(t.expand?.user?.name || "")}</td>
          <td>${t.status === "void" ? "" : STATUS_TH[t.status] || ""}</td><td>${t.received_at ? thDate(t.received_at) : ""}</td><td>${esc(t.expand?.received_by?.name || "")}</td><td>${thDate(t.first_at || t.created, false)}</td><td>${esc(t.note || "")}</td>
          <td>${t.status === "void" ? '<span class="tag void">ไม่ใช้แล้ว</span>' : "ใช้อยู่"}</td><td>${esc((t.expand?.created_by || t.expand?.user)?.name || "")}</td><td>${thDate(t.first_at || t.created)}</td><td>${edited ? esc(t.expand?.updated_by?.name || "") : ""}</td><td>${edited ? thDate(t.updated) : ""}</td></tr>`;
      }), "ไม่พบรายการโอนในช่วงนี้");
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
    pick(rows.some((t) => t.id === selId) ? selId : rows[0]?.id || "");
  }
  function pick(id) {
    selId = id;
    $$("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    const t = rows.find((r) => r.id === id);
    $("#icnt").textContent = `${t?.items?.length || 0} รายการ`;
    $("#items").innerHTML = t ? itemsTable(t.items || []) : "";
  }
  const cur = () => rows.find((t) => t.id === selId) || (toast("เลือกรายการก่อน", "err"), null);
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) $("#b_edit").click(); });
  $("#b_edit").addEventListener("click", () => {
    const t = cur();
    if (!t) return;
    if (t.status === "void") return toast("ใบโอนนี้ถูกยกเลิกแล้ว", "err");
    if (!canEdit()) return toast(NOPERM, "err");
    location.hash = `#/stock-out?edit=${t.id}`;
  });
  $("#b_del").addEventListener("click", async () => {
    const t = cur();
    if (!t) return;
    if (t.status === "void") return toast("ใบโอนนี้ถูกยกเลิกไปแล้ว", "err");
    if (!canEdit()) return toast(NOPERM, "err");
    const msg = t.status === "received" ? `ยกเลิกใบโอน ${t.doc_no}? สินค้าจะออกจากสาขา ${branchName(list, t.to_branch)} และกลับเข้าสาขา ${branchName(list, t.from_branch)}` : `ยกเลิกใบโอน ${t.doc_no}? สินค้าจะกลับเข้าสาขา ${branchName(list, t.from_branch)}`;
    if (!(await confirmBox(msg, "ยกเลิกใบโอน"))) return;
    try {
      const r = await negRetry((force) => api(`/pos/transfer/${t.id}/void`, { method: "POST", body: { force } }));
      if (r) { toast("ยกเลิกใบโอนแล้ว"); load(); }
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_print").addEventListener("click", async () => {
    const t = cur();
    if (!t) return;
    const s = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(s.company_name || "")}</h2><h3>ใบโอนสินค้า ${esc(t.doc_no)} วันที่ ${thDate(t.first_at || t.created, false)}</h3>
      <p>จากสาขา: <b>${esc(branchName(list, t.from_branch))}</b> &nbsp; ไปสาขา: <b>${esc(branchName(list, t.to_branch))}</b> &nbsp; ผู้โอน: ${esc(t.expand?.user?.name || "")}${t.received_at ? ` &nbsp; รับเข้าแล้ว ${thDate(t.received_at)} โดย ${esc(t.expand?.received_by?.name || "")}` : ""}</p>
      ${itemsTable(t.items || [])}${t.note ? `<p>หมายเหตุ: ${esc(t.note)}</p>` : ""}<p style="margin-top:40px">ผู้ส่ง ........................................ &nbsp; &nbsp; ผู้รับ ........................................</p></div>`);
  });
  const go = () => { page = 1; load().catch((err) => toast(err.message, "err")); };
  $("#b_search").addEventListener("click", go);
  ["#f_from", "#f_to", "#f_rcv", "#f_st", "#f_mine", "#from", "#to"].forEach((s) => $(s).addEventListener("change", go));
  app.querySelector(".vfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
