// Reports: sales & profit, stock left, reorder point, removed lines, login times
import { api, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pagedTable, toast, select } from "../ui.js";
import { branchSelect, branches, workBranch, branchName } from "../branch.js";
import { auth } from "../api.js";

function csvDownload(name, rows) {
  const csv = "﻿" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
}

export async function render(app) {
  const first = new Date();
  first.setDate(1);
  app.innerHTML = `<h2>รายงานยอดขายและกำไร</h2><div class="toolbar">
    <label>ตั้งแต่<input type="date" id="from" value="${ymd(first)}"></label><label>ถึง<input type="date" id="to" value="${ymd()}"></label>
    ${await branchSelect("สาขา", "b", undefined, { withAll: "ViewOtherBranchReport", any: "ViewOtherBranchReport", attrs: 'id="br"' })}
    ${select("สรุป", "g", [["day", "รายวัน"], ["month", "รายเดือน"], ["year", "รายปี"]], "day", 'id="grp"')}
    <button id="go" class="p">แสดง</button><button id="csv">ส่งออก Excel (CSV)</button></div>
    <div class="stats" id="stats"></div><div class="row" style="align-items:flex-start"><div class="card grow" id="days"></div><div class="card grow" id="topp"></div></div>`;
  let last = null;
  const load = async () => {
    const r = await api("/pos/reports/sales", { query: { from: $("#from").value, to: $("#to").value, branch: $("#br").value } });
    const g = $("#grp").value;
    const key = (d) => (g === "month" ? d.slice(0, 7) : g === "year" ? d.slice(0, 4) : d);
    const map = new Map();
    for (const d of r.by_day) {
      const k = key(d.day);
      const a = map.get(k) || { k, bills: 0, total: 0, before_vat: 0, vat: 0, cost: 0, profit: 0 };
      for (const f of ["bills", "total", "before_vat", "vat", "cost", "profit"]) a[f] += d[f];
      map.set(k, a);
    }
    const rows = [...map.values()];
    const sum = (f) => rows.reduce((a, x) => a + x[f], 0);
    const thKey = (k) => { const [y, m, d] = k.split("-"); return [d, m, y && String(+y + 543)].filter(Boolean).join("/"); };
    $("#stats").innerHTML = `<div class="stat"><span>บิล</span><b>${sum("bills")}</b></div><div class="stat"><span>ยอดขายรวม VAT</span><b>${fm(sum("total"))}</b></div><div class="stat"><span>ยอดขายก่อน VAT</span><b>${fm(sum("before_vat"))}</b></div><div class="stat"><span>ทุน</span><b>${fm(sum("cost"))}</b></div><div class="stat"><span>กำไรขั้นต้น</span><b>${fm(sum("profit"))}</b></div><div class="stat"><span>% กำไร</span><b>${sum("before_vat") ? fm((sum("profit") / sum("before_vat")) * 100, 1) : "0"}%</b></div>`;
    $("#days").innerHTML = "<h3>ยอดขาย</h3>" + table(["ช่วง", "#บิล", "#ยอดขาย", "#ก่อน VAT", "#VAT", "#ทุน", "#กำไร"], rows.map((d) => `<tr><td>${thKey(d.k)}</td><td class="n">${d.bills}</td><td class="n">${fm(d.total)}</td><td class="n">${fm(d.before_vat)}</td><td class="n">${fm(d.vat)}</td><td class="n">${fm(d.cost)}</td><td class="n">${fm(d.profit)}</td></tr>`));
    $("#topp").innerHTML = "<h3>สินค้าขายดี 50 อันดับ</h3>" + table(["สินค้า", "#จำนวน (หน่วยเล็ก)", "#ยอดขาย", "#ทุน"], r.top_products.map((p) => `<tr><td>${esc(p.name)}</td><td class="n">${fq(p.qty)}</td><td class="n">${fm(p.amount)}</td><td class="n">${fm(p.cost)}</td></tr>`));
    last = { rows, top: r.top_products, thKey };
  };
  $("#go").addEventListener("click", () => load().catch((e) => toast(e.message, "err")));
  $("#csv").addEventListener("click", () => {
    if (!last) return;
    csvDownload(`sales-${$("#from").value}-${$("#to").value}.csv`, [["ช่วง", "บิล", "ยอดขาย", "ก่อน VAT", "VAT", "ทุน", "กำไร"], ...last.rows.map((d) => [last.thKey(d.k), d.bills, d.total, d.before_vat, d.vat, d.cost, d.profit])]);
  });
  await load();
}

// Report Stock Left (สินค้าคงเหลือ และ สินค้าที่หมด) and Report Stock Min Number (จุดสั่งซื้อ), like SabuySoft:
// filters Product ID / Name / Group / Status / Branch, then one grid
async function stockReport(app, kind) {
  app.className = "full";
  const br = await brOptions();
  const groups = await col("product_groups").all({ sort: "name", fields: "id,name" }).catch(() => []);
  const left = kind === "left";
  app.innerHTML = `<div class="bview rpview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane rpdmy">
      <label>Product ID<input id="f_id" type="number" min="0" style="width:90px"></label>
      <label>Product Name (ชื่อสินค้า)<input id="f_n"></label>
      <label>Product Group (กลุ่มสินค้า)<select id="f_g"><option value="">ไม่ระบุกลุ่มสินค้า</option>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
      <label>Product Status<select id="f_st"><option value="1">ดูเฉพาะที่ใช้อยู่</option><option value="0">ดูเฉพาะที่ไม่ใช้แล้ว</option><option value="">ดูทั้งที่ใช้อยู่และไม่ใช้แล้ว</option></select></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label></div></div></div>
    <div class="vcap"><span>${left ? "Stock Left Report (รายงานสินค้าคงเหลือ)" : "Stock Min Number Report (รายงานสินค้าที่ใกล้หมด หรือหมดไปแล้ว)"}</span><b id="sum" class="dwsum"></b><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button><span class="sp"></span><button type="button" id="b_csv">ส่งออก Excel (CSV)</button><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div></div>`;
  let rows = [];
  const load = async () => {
    const b = $("#f_br").value;
    const parts = [];
    if ($("#f_st").value) parts.push(`active = ${$("#f_st").value === "1"}`);
    if ($("#f_g").value) parts.push(`group = ${q($("#f_g").value)}`);
    if ($("#f_id").value) parts.push(`legacy_pn = ${Number($("#f_id").value)}`);
    const n = $("#f_n").value.trim();
    if (n) parts.push(`(name ~ ${q(n)} || code ~ ${q(n)} || barcode = ${q(n)})`);
    const [products, bs, lots] = await Promise.all([
      col("products").all({ filter: parts.join(" && "), sort: "legacy_pn,name", fields: "id,legacy_pn,code,barcode,name,unit,stock_qty,reorder_point,active,expand.group.name", expand: "group" }),
      b ? col("branch_stock").all({ filter: `branch = ${q(b)}`, fields: "product,qty,reorder_point" }) : Promise.resolve(null),
      left ? col("stock_lots").all({ filter: "qty_left > 0" + (b ? ` && branch = ${q(b)}` : ""), fields: "product,qty_left,unit_cost" }) : Promise.resolve([]),
    ]);
    const bmap = bs ? new Map(bs.map((x) => [x.product, x])) : null;
    const val = new Map();
    for (const l of lots) val.set(l.product, (val.get(l.product) || 0) + l.qty_left * l.unit_cost);
    rows = products.map((p) => {
      const x = bmap?.get(p.id);
      return { ...p, qty: bmap ? x?.qty || 0 : p.stock_qty, warn: bmap ? x?.reorder_point || 0 : p.reorder_point, value: val.get(p.id) || 0, group: p.expand?.group?.name || "" };
    });
    if (!left) rows = rows.filter((r) => r.warn > 0 && r.qty <= r.warn);
    $("#cnt").textContent = `${rows.length} รายการ`;
    $("#sum").textContent = left ? `มูลค่าคงเหลือ (ทุนไม่รวม VAT) = ${fm(rows.reduce((a, r) => a + r.value, 0))} · หมด ${rows.filter((r) => r.qty <= 0).length} รายการ` : "";
    const st = (r) => (r.active ? "" : "ไม่ใช้แล้ว");
    if (left)
      pagedTable($("#grid"), ["#ID", "Product Code", "Barcode", "Name (ชื่อสินค้า)", "#Number (จำนวนคงเหลือ)", "หน่วย", "ชื่อกลุ่มสินค้า", "Status", "#มูลค่า"],
        rows.map((r) => `<tr><td class="n">${r.legacy_pn || ""}</td><td>${esc(r.code)}</td><td>${esc(r.barcode)}</td><td>${esc(r.name)}</td><td class="n ${r.qty <= 0 ? "low" : ""}">${fq(r.qty)}</td><td>${esc(r.unit)}</td><td>${esc(r.group)}</td><td>${st(r)}</td><td class="n">${fm(r.value)}</td></tr>`), "ไม่พบสินค้า");
    else
      pagedTable($("#grid"), ["#ID", "Name (ชื่อสินค้า)", "#จำนวนที่เตือนเมื่อสินค้าใกล้หมด", "#Number (จำนวนคงเหลือ)", "หน่วย", "ชื่อกลุ่มสินค้า", "Status"],
        rows.map((r) => `<tr><td class="n">${r.legacy_pn || ""}</td><td>${esc(r.name)}</td><td class="n">${fq(r.warn)}</td><td class="n low">${fq(r.qty)}</td><td>${esc(r.unit)}</td><td>${esc(r.group)}</td><td>${st(r)}</td></tr>`), "ไม่มีสินค้าต่ำกว่าจุดเตือน (ตั้งจุดเตือนได้ที่หน้าข้อมูลสินค้า)");
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", go);
  ["#f_g", "#f_st", "#f_br"].forEach((x) => $(x).addEventListener("change", go));
  ["#f_id", "#f_n"].forEach((x) => $(x).addEventListener("keydown", (e) => e.key === "Enter" && go()));
  $("#b_csv").addEventListener("click", () => csvDownload(left ? "stock-left.csv" : "stock-min.csv", left
    ? [["ID", "Product Code", "Barcode", "Name", "Number", "หน่วย", "กลุ่ม", "Status", "มูลค่า"], ...rows.map((r) => [r.legacy_pn, r.code, r.barcode, r.name, r.qty, r.unit, r.group, st0(r), r.value.toFixed(2)])]
    : [["ID", "Name", "จุดเตือน", "Number", "หน่วย", "กลุ่ม", "Status"], ...rows.map((r) => [r.legacy_pn, r.name, r.warn, r.qty, r.unit, r.group, st0(r)])]));
  const st0 = (r) => (r.active ? "" : "ไม่ใช้แล้ว");
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await load();
}
export const renderStock = (app) => stockReport(app, "left");
export const renderReorder = (app) => stockReport(app, "min");

function rangePage(app, title, loader) {
  const first = new Date();
  first.setDate(first.getDate() - 7);
  app.innerHTML = `<h2>${title}</h2><div class="toolbar"><label>ตั้งแต่<input type="date" id="from" value="${ymd(first)}"></label><label>ถึง<input type="date" id="to" value="${ymd()}"></label><button id="go" class="p">แสดง</button></div><div id="list"></div>`;
  const load = async () => {
    const filter = `created >= ${q(utcStart($("#from").value))} && created < ${q(utcEnd($("#to").value))}`;
    const r = await loader(filter);
    pagedTable($("#list"), r.heads, r.rows);
  };
  $("#go").addEventListener("click", () => load().catch((e) => toast(e.message, "err")));
  return load();
}

export const renderRemoved = (app) =>
  rangePage(app, "การลบรายการในหน้าขาย", async (filter) => {
    const items = await col("pos_removed_lines").all({ filter, sort: "-created", expand: "user" });
    return { heads: ["เวลา", "พนักงาน", "สินค้า", "#จำนวน", "หน่วย", "#ราคา", "#จำนวนเงิน"], rows: items.map((i) => `<tr><td>${thDate(i.created)}</td><td>${esc(i.expand?.user?.name || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td></tr>`) };
  });

// branch list for SabuySoft report windows: own branch first, "ทุกสาขา" only with ViewOtherBranchReport
async function brOptions() {
  const list = await branches();
  const here = await workBranch();
  const other = auth.can("ViewOtherBranchReport");
  return { list, html: `${other ? '<option value="">- ทุกสาขา -</option>' : ""}${list.filter((b) => other || b.id === here?.id).map((b) => `<option value="${b.id}" ${b.id === here?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}` };
}
const VAT_COST = 1.07; // ทุนรวม VAT = ทุน (ไม่รวม VAT) × 1.07

// ---------- Report LogIn LogOut Time (รายงานเวลาเปิดปิดโปรแกรม), like SabuySoft ----------
export async function renderLogins(app) {
  app.className = "full";
  const br = await brOptions();
  const first = new Date();
  first.setDate(1);
  app.innerHTML = `<div class="bview rpview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane">
      <label>Start Date (LogIn ตั้งแต่วันที่)<input type="date" id="from" value="${ymd(first)}"></label>
      <label>End Date (LogIn ถึงวันที่)<input type="date" id="to" value="${ymd()}"></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label></div></div></div>
    <div class="vcap"><span>LogIn LogOut Time (รายการเวลา เปิด ปิด โปรแกรม)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div></div>`;
  const load = async () => {
    const parts = [`action = "login"`, `created >= ${q(utcStart($("#from").value))}`, `created < ${q(utcEnd($("#to").value))}`];
    if ($("#f_br").value) parts.push(`branch = ${q($("#f_br").value)}`);
    const items = await col("login_logs").all({ filter: parts.join(" && "), sort: "created" });
    $("#cnt").textContent = `${items.length} รายการ`;
    pagedTable($("#grid"), ["#ID", "เวลา Log In", "เวลา Log Out", "Officer Name", "Branch Name", "เครื่อง (IP)"],
      items.map((i, k) => `<tr><td class="n">${k + 1}</td><td>${thDate(i.created)}</td><td>${i.logout_at ? thDate(i.logout_at) : ""}</td><td>${esc(i.user_name)}</td><td>${esc(branchName(br.list, i.branch))}</td><td class="mut">${esc(i.ip)}</td></tr>`), "ไม่พบรายการในช่วงนี้");
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", go);
  ["#from", "#to", "#f_br"].forEach((x) => $(x).addEventListener("change", go));
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await load();
}

// ---------- Report Profit (รายงานกำไร เป็นช่วงเวลา), like SabuySoft ----------
export async function renderProfit(app) {
  const br = await brOptions();
  const first = new Date();
  first.setDate(1);
  app.innerHTML = `<div class="rpwin">
    <div class="rptitle">Report Profit (รายงาน กำไร เป็นช่วงเวลา)</div>
    <div class="rpfil"><label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${ymd(first)}"></label>
      <label>End Date (ถึงวันที่)<input type="date" id="to" value="${ymd()}"></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label></div>
    <div class="rpbig"><div><span>กำไร ก่อน หักภาษี</span><output id="p1">0.00</output></div><div><span>กำไร หลัง หักภาษีแล้ว</span><output id="p2">0.00</output></div></div>
    <p class="mut rpnote">ก่อนหักภาษี = ยอดขายรวม VAT − ทุนรวม VAT (ทุน × 1.07) · หลังหักภาษี = ยอดขายก่อน VAT − ทุน (ไม่รวม VAT) · นับเฉพาะบิลขายที่ใช้อยู่</p>
    <div class="rpbtn"><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div>
    <div class="rpbtn"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div></div>`;
  const load = async () => {
    const r = await api("/pos/reports/sales", { query: { from: $("#from").value, to: $("#to").value, branch: $("#f_br").value } });
    let total = 0, bv = 0, cost = 0;
    for (const d of r.by_day) { total += d.total; bv += d.before_vat; cost += d.cost; }
    $("#p1").textContent = fm(total - cost * VAT_COST);
    $("#p2").textContent = fm(bv - cost);
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", go);
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await load();
}

// ---------- Report Profit Daily, Monthly, Yearly (รายงานกำไร รายวัน, รายเดือน, รายปี), like SabuySoft ----------
const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
export async function renderProfitDMY(app) {
  app.className = "full";
  const br = await brOptions();
  const now = new Date();
  const y = now.getFullYear() + 543;
  app.innerHTML = `<div class="bview rpview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane rpdmy">
      <label>Report Type (เลือกรายงาน)<select id="f_t"><option value="d">Daily (รายวัน)</option><option value="m">Monthly (รายเดือน)</option><option value="y">Yearly (รายปี)</option></select></label>
      <label>Profit Type (ประเภทกำไร)<select id="f_p"><option value="a">กำไร หลัง หักภาษี</option><option value="b">กำไร ก่อน หักภาษี</option></select></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label>
      <label id="l_m">Month (เดือน)<select id="f_m">${TH_MONTHS.map((m, i) => `<option value="${i + 1}" ${i === now.getMonth() ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <label><span id="l_y">Year (ปี)</span><input type="number" id="f_y" value="${y}" min="2500" max="2700"></label>
      <label id="l_ey">End Year (ถึงปี)<input type="number" id="f_ey" value="${y}" min="2500" max="2700"></label></div></div></div>
    <div class="vcap"><span id="cap">Report Profit</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button><span class="sp"></span><button type="button" id="b_csv">ส่งออก Excel (CSV)</button><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div></div>`;
  let last = [];
  const showFields = () => {
    const t = $("#f_t").value;
    $("#l_m").style.display = t === "d" ? "" : "none";
    $("#l_ey").style.display = t === "d" ? "none" : "";
    $("#l_y").textContent = t === "y" ? "Start Year (ตั้งแต่ปี)" : "Year (ปี)";
  };
  const pad = (n) => String(n).padStart(2, "0");
  const load = async () => {
    const t = $("#f_t").value;
    const cy = Number($("#f_y").value) - 543, ey = Math.max(cy, Number($("#f_ey").value) - 543), m = Number($("#f_m").value);
    let from, to, keys, keyOf, label, head;
    if (t === "d") {
      const days = new Date(cy, m, 0).getDate();
      from = `${cy}-${pad(m)}-01`; to = `${cy}-${pad(m)}-${pad(days)}`;
      keys = Array.from({ length: days }, (_, i) => `${cy}-${pad(m)}-${pad(i + 1)}`);
      keyOf = (d) => d; label = (k) => k.slice(8); head = `วันที่ ( ${TH_MONTHS[m - 1]} / ${cy + 543} )`;
      $("#cap").textContent = `Profit Report Daily ${m} / ${cy + 543}`;
    } else if (t === "m") {
      const yy = cy;
      from = `${yy}-01-01`; to = `${yy}-12-31`;
      keys = Array.from({ length: 12 }, (_, i) => `${yy}-${pad(i + 1)}`);
      keyOf = (d) => d.slice(0, 7); label = (k) => `${k.slice(5)}. ${TH_MONTHS[Number(k.slice(5)) - 1]}`; head = `เดือน ( ${yy + 543} )`;
      $("#cap").textContent = `Profit Report Monthly ${yy + 543}`;
    } else {
      from = `${cy}-01-01`; to = `${ey}-12-31`;
      keys = Array.from({ length: ey - cy + 1 }, (_, i) => String(cy + i));
      keyOf = (d) => d.slice(0, 4); label = (k) => String(Number(k) + 543); head = `ปี ( ${cy + 543} - ${ey + 543} )`;
      $("#cap").textContent = `Profit Report Yearly ${cy + 543} - ${ey + 543}`;
    }
    const r = await api("/pos/reports/sales", { query: { from, to, branch: $("#f_br").value } });
    const map = new Map(keys.map((k) => [k, { k, total: 0, bv: 0, cost: 0 }]));
    for (const d of r.by_day) { const a = map.get(keyOf(d.day)); if (a) { a.total += d.total; a.bv += d.before_vat; a.cost += d.cost; } }
    const rows = [...map.values()].map((a) => ({ ...a, p1: a.total - a.cost * VAT_COST, p2: a.bv - a.cost }));
    const sum = rows.reduce((s, a) => ({ total: s.total + a.total, bv: s.bv + a.bv, cost: s.cost + a.cost, p1: s.p1 + a.p1, p2: s.p2 + a.p2 }), { total: 0, bv: 0, cost: 0, p1: 0, p2: 0 });
    const pct = (p, v) => (v ? fm((p / v) * 100) : "0.00");
    const cells = (a) => `<td class="n">${fm(a.total)}</td><td class="n">${fm(a.p1)}</td><td class="n">${pct(a.p1, a.total)}</td><td class="n">${fm(a.bv)}</td><td class="n">${fm(a.p2)}</td><td class="n">${pct(a.p2, a.bv)}</td>`;
    $("#cnt").textContent = `${rows.length + 1} รายการ`;
    $("#grid").innerHTML = `<div class="tw"><table class="rptab"><thead><tr><th>Date time detail</th><th colspan="3" class="c">ก่อน หักภาษี</th><th colspan="3" class="c">หลัง หักภาษี</th></tr>
      <tr><th>${esc(head)}</th><th class="n">ยอดขาย</th><th class="n">กำไร</th><th class="n">% กำไร</th><th class="n">ยอดขาย</th><th class="n">กำไร</th><th class="n">% กำไร</th></tr></thead>
      <tbody>${rows.map((a) => `<tr><td>${esc(label(a.k))}</td>${cells(a)}</tr>`).join("")}<tr class="rptot"><td>TOTAL ${t === "d" ? rows.length + " DAYS" : t === "m" ? "12 MONTHS" : rows.length + " YEARS"}</td>${cells(sum)}</tr></tbody></table></div>`;
    last = [[head, "ยอดขาย ก่อนหักภาษี", "กำไร ก่อนหักภาษี", "ยอดขาย หลังหักภาษี", "กำไร หลังหักภาษี"], ...rows.map((a) => [label(a.k), a.total.toFixed(2), a.p1.toFixed(2), a.bv.toFixed(2), a.p2.toFixed(2)])];
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#f_t").addEventListener("change", () => { showFields(); go(); });
  ["#f_br", "#f_m", "#f_y", "#f_ey"].forEach((x) => $(x).addEventListener("change", go));
  $("#b_search").addEventListener("click", go);
  $("#b_csv").addEventListener("click", () => last.length && csvDownload("profit.csv", last));
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  showFields();
  await load();
}

// print a report window: title + the given tables (SabuySoft "Print" buttons)
function printTables(title, ...tables) {
  const w = window.open("", "_blank");
  w.document.write(`<html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12px sans-serif}table{border-collapse:collapse;width:100%;margin-bottom:10px}td,th{border:1px solid #999;padding:2px 4px}.n{text-align:right}.pager{display:none}</style></head><body><h3>${esc(title)}</h3>${tables.map((t) => t?.outerHTML || "").join("")}</body></html>`);
  w.document.close();
  w.print();
}

// ---------- Report Vat Sell / Vat Buy (รายงานภาษีขาย / ภาษีซื้อ), like SabuySoft: one month, all bills ----------
async function vatReport(app, kind) {
  app.className = "full";
  const sell = kind === "sell";
  const br = await brOptions();
  const now = new Date();
  app.innerHTML = `<div class="bview rpview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane rpdmy">
      <label>View Type (รูปแบบการแสดง)<select id="f_v"><option value="vat">แสดงเฉพาะรายการที่มีภาษี</option><option value="free">แสดงเฉพาะรายการที่ยกเว้นภาษี</option><option value="">แสดงรายงาน${sell ? "ขาย" : "ซื้อ"}ทั้งหมด</option></select></label>
      <label>Month / Year (เดือน / ปี)<span class="row2"><select id="f_m">${TH_MONTHS.map((m, i) => `<option value="${i + 1}" ${i === now.getMonth() ? "selected" : ""}>${m}</option>`).join("")}</select><input type="number" id="f_y" value="${now.getFullYear() + 543}" min="2500" max="2700" style="width:90px"></span></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label></div></div></div>
    <div class="vcap"><span>${sell ? "Vat Sell (รายการภาษีขาย)" : "Vat Buy (รายการภาษีซื้อ)"}</span><b id="sum" class="dwsum"></b><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button><span class="sp"></span><button type="button" id="b_csv">ส่งออก Excel (CSV)</button><button type="button" id="b_print">🖨 <u>P</u>rint (พิมพ์)</button><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div></div>`;
  let rows = [];
  const pad = (n) => String(n).padStart(2, "0");
  const load = async () => {
    const y = Number($("#f_y").value) - 543, m = Number($("#f_m").value);
    const from = `${y}-${pad(m)}-01`, to = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    const parts = [`status = "active"`, `date >= ${q(utcStart(from))}`, `date < ${q(utcEnd(to))}`];
    if (sell) parts.push(`doc_type != "quote"`);
    if ($("#f_br").value) parts.push(`branch = ${q($("#f_br").value)}`);
    if ($("#f_v").value === "vat") parts.push(`vat_amt > 0`);
    if ($("#f_v").value === "free") parts.push(`vat_amt = 0`);
    const items = sell
      ? await col("sales").all({ filter: parts.join(" && "), sort: "date,doc_no", fields: "date,doc_no,customer_name,before_vat,vat_amt,total" })
      : await col("purchases").all({ filter: parts.join(" && "), sort: "date,doc_no", fields: "date,doc_no,supplier_doc_no,before_vat,vat_amt,total,expand.supplier.name", expand: "supplier" });
    rows = items.map((r) => ({ date: r.date, no: sell ? r.doc_no : r.supplier_doc_no || r.doc_no, name: sell ? r.customer_name : r.expand?.supplier?.name || "", bv: r.before_vat, vat: r.vat_amt, total: r.total }));
    const s = rows.reduce((a, r) => ({ bv: a.bv + r.bv, vat: a.vat + r.vat }), { bv: 0, vat: 0 });
    $("#cnt").textContent = `${rows.length} รายการ`;
    $("#sum").textContent = `(รวมก่อน VAT = ${fm(s.bv)}) , (รวม VAT = ${fm(s.vat)})`;
    pagedTable($("#grid"), ["#ลำดับ", "วันที่", "เลขที่ใบกำกับภาษี", sell ? "ชื่อลูกค้า (Customer Name)" : "ชื่อผู้ขาย (Supplier Name)", "#จำนวนเงินก่อน VAT", "#VAT"],
      rows.map((r, k) => `<tr><td class="n">${k + 1}</td><td>${thDate(r.date, false)}</td><td>${esc(r.no)}</td><td>${esc(r.name)}</td><td class="n">${fm(r.bv)}</td><td class="n">${fm(r.vat)}</td></tr>`), "ไม่พบรายการในเดือนนี้");
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", go);
  ["#f_v", "#f_m", "#f_y", "#f_br"].forEach((x) => $(x).addEventListener("change", go));
  $("#b_csv").addEventListener("click", () => csvDownload(`vat-${kind}.csv`, [["วันที่", "เลขที่ใบกำกับภาษี", sell ? "ชื่อลูกค้า" : "ชื่อผู้ขาย", "ก่อน VAT", "VAT"], ...rows.map((r) => [thDate(r.date, false), r.no, r.name, r.bv.toFixed(2), r.vat.toFixed(2)])]));
  $("#b_print").addEventListener("click", () => {
    const t = document.createElement("table");
    t.innerHTML = `<tr><th>ลำดับ</th><th>วันที่</th><th>เลขที่ใบกำกับภาษี</th><th>${sell ? "ชื่อลูกค้า" : "ชื่อผู้ขาย"}</th><th>ก่อน VAT</th><th>VAT</th></tr>${rows.map((r, k) => `<tr><td class="n">${k + 1}</td><td>${thDate(r.date, false)}</td><td>${esc(r.no)}</td><td>${esc(r.name)}</td><td class="n">${fm(r.bv)}</td><td class="n">${fm(r.vat)}</td></tr>`).join("")}<tr><td colspan="4"><b>รวม</b></td><td class="n"><b>${fm(rows.reduce((a, r) => a + r.bv, 0))}</b></td><td class="n"><b>${fm(rows.reduce((a, r) => a + r.vat, 0))}</b></td></tr>`;
    printTables(`รายงานภาษี${sell ? "ขาย" : "ซื้อ"} เดือน ${TH_MONTHS[Number($("#f_m").value) - 1]} ${$("#f_y").value} · ${$("#f_br").selectedOptions[0]?.textContent || ""}`, t);
  });
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await load();
}
export const renderVatSell = (app) => vatReport(app, "sell");
export const renderVatBuy = (app) => vatReport(app, "buy");

// ---------- Report Unpaid Customer / Supplier (ลูกหนี้ / เจ้าหนี้ ค้างชำระ), like SabuySoft ----------
async function unpaidReport(app, kind) {
  app.className = "full";
  const cus = kind === "customer";
  const br = await brOptions();
  app.innerHTML = `<div class="bview upview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane rpdmy">
      <label>${cus ? "Customer Name (ชื่อลูกหนี้ - ลูกค้า)" : "Supplier Name (ชื่อเจ้าหนี้ - ผู้จำหน่าย)"}<input id="f_n" style="width:280px"></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${br.html}</select></label></div></div></div>
    <div class="vcap"><span>${cus ? "Unpaid Customer (รายการลูกหนี้ ค้างชำระ)" : "Unpaid Supplier (รายการเจ้าหนี้ ค้างชำระ)"}</span><b id="sum" class="dwsum"></b><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><span class="sp"></span><button type="button" id="b_print">🖨 <u>P</u>rint Report (พิมพ์รายงาน)</button><button type="button" id="b_search" class="ic">🔍 <u>S</u>earch (ค้นหา)</button></div>
    <div class="vcap"><span>${cus ? "Unpaid Customer Detail (รายละเอียด ลูกหนี้ ค้างชำระ)" : "Unpaid Supplier Detail (รายละเอียด เจ้าหนี้ ค้างชำระ)"}</span><span id="cnt2">0 รายการ</span></div>
    <div class="vgrid" id="det"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div></div>`;
  let groups = [], sel = 0;
  const detail = () => {
    const g = groups[sel];
    const bills = g?.bills || [];
    $("#cnt2").textContent = `${bills.length} รายการ`;
    $("#det").innerHTML = table(["สาขา", cus ? "#Sell ID" : "#Buy ID", cus ? "เลขที่ใบกำกับ" : "เลขที่บิลผู้ขาย", "Doc No.", "วันที่", "#Credit (วัน)", "วันครบกำหนดชำระ", "#ยอดเงิน", "#ยอดชำระแล้ว", "#ยอดค้างชำระ"],
      bills.map((b) => `<tr class="${b.due && b.due < new Date().toISOString() ? "uplate" : ""}"><td>${esc(branchName(br.list, b.branch))}</td><td class="n">${b.legacy_id || ""}</td><td>${esc(b.inv)}</td><td>${esc(b.doc_no)}</td><td>${thDate(b.date, false)}</td><td class="n">${b.credit || 0}</td><td>${b.due ? thDate(b.due, false) : ""}</td><td class="n">${fm(b.total)}</td><td class="n">${fm(b.paid)}</td><td class="n">${fm(b.left)}</td></tr>`), " ");
  };
  const paint = () => {
    $("#cnt").textContent = `${groups.length} รายการ`;
    $("#sum").textContent = `(รวมยอดค้างชำระ = ${fm(groups.reduce((a, g) => a + g.left, 0))})`;
    $("#grid").innerHTML = table(["ชื่อสาขา", cus ? "ชื่อลูกค้า (Customer Name)" : "ชื่อผู้ขาย (Supplier Name)", "#จำนวนบิลค้างชำระ", "#ยอดค้างชำระ"],
      groups.map((g, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""}"><td>${esc(branchName(br.list, g.branch))}</td><td>${esc(g.name)}</td><td class="n">${g.bills.length}</td><td class="n">${fm(g.left)}</td></tr>`), "ไม่มียอดค้างชำระ");
    detail();
  };
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = Number(tr.dataset.i);
    $("#grid").querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
    tr.classList.add("sel");
    detail();
  });
  const load = async () => {
    const parts = [`status = "active"`, `paid = false`];
    if (cus) parts.push(`doc_type != "quote"`);
    if ($("#f_br").value) parts.push(`branch = ${q($("#f_br").value)}`);
    const n = $("#f_n").value.trim();
    if (n) parts.push(cus ? `(customer_name ~ ${q(n)} || customer.name ~ ${q(n)})` : `supplier.name ~ ${q(n)}`);
    const items = cus
      ? await col("sales").all({ filter: parts.join(" && "), sort: "date", fields: "id,legacy_id,branch,customer,customer_name,doc_no,doc_type,date,credit_days,due_date,total,paid_amt,expand.customer.name", expand: "customer" })
      : await col("purchases").all({ filter: parts.join(" && "), sort: "date", fields: "id,legacy_id,branch,supplier,doc_no,supplier_doc_no,date,credit_days,due_date,total,paid_amt,expand.supplier.name", expand: "supplier" });
    const map = new Map();
    for (const r of items) {
      const left = Math.round((r.total - (r.paid_amt || 0)) * 100) / 100;
      if (left <= 0) continue;
      const pid = cus ? r.customer || "name:" + r.customer_name : r.supplier;
      const name = cus ? r.expand?.customer?.name || r.customer_name || "-" : r.expand?.supplier?.name || "-";
      const key = r.branch + "|" + pid;
      const g = map.get(key) || { branch: r.branch, name, bills: [], left: 0 };
      g.bills.push({ branch: r.branch, legacy_id: r.legacy_id, inv: cus ? (r.doc_type === "sale_iv" ? r.doc_no : "") : r.supplier_doc_no, doc_no: r.doc_no, date: r.date, credit: r.credit_days, due: r.due_date, total: r.total, paid: r.paid_amt || 0, left });
      g.left += left;
      map.set(key, g);
    }
    groups = [...map.values()].sort((a, b) => b.left - a.left);
    sel = 0;
    paint();
  };
  const go = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", go);
  $("#f_br").addEventListener("change", go);
  $("#f_n").addEventListener("keydown", (e) => e.key === "Enter" && go());
  $("#b_print").addEventListener("click", () => {
    const t = document.createElement("table");
    t.innerHTML = `<tr><th>ชื่อสาขา</th><th>${cus ? "ลูกค้า" : "ผู้จำหน่าย"}</th><th>เลขที่</th><th>วันที่</th><th>ครบกำหนด</th><th>ยอดเงิน</th><th>ชำระแล้ว</th><th>ค้างชำระ</th></tr>` +
      groups.map((g) => g.bills.map((b) => `<tr><td>${esc(branchName(br.list, g.branch))}</td><td>${esc(g.name)}</td><td>${esc(b.inv || b.doc_no)}</td><td>${thDate(b.date, false)}</td><td>${b.due ? thDate(b.due, false) : ""}</td><td class="n">${fm(b.total)}</td><td class="n">${fm(b.paid)}</td><td class="n">${fm(b.left)}</td></tr>`).join("") + `<tr><td colspan="7"><b>รวม ${esc(g.name)} (${g.bills.length} บิล)</b></td><td class="n"><b>${fm(g.left)}</b></td></tr>`).join("") +
      `<tr><td colspan="7"><b>รวมทั้งหมด</b></td><td class="n"><b>${fm(groups.reduce((a, g) => a + g.left, 0))}</b></td></tr>`;
    printTables(`รายงาน${cus ? "ลูกหนี้" : "เจ้าหนี้"}ค้างชำระ · ${$("#f_br").selectedOptions[0]?.textContent || ""} · ${thDate(new Date().toISOString(), false)}`, t);
  });
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await load();
}
export const renderUnpaidCustomer = (app) => unpaidReport(app, "customer");
export const renderUnpaidSupplier = (app) => unpaidReport(app, "supplier");
