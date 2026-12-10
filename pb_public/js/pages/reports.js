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
