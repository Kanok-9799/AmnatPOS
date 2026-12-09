// Reports: sales & profit, stock left, reorder point, removed lines, login times
import { api, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pagedTable, toast, select } from "../ui.js";
import { branchSelect } from "../branch.js";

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

export async function renderStock(app) {
  app.innerHTML = `<h2>สินค้าคงเหลือ และมูลค่า</h2><p class="mut">มูลค่าคิดจากล็อตที่ยังเหลือ (ทุนไม่รวม VAT, เข้าก่อนออกก่อน)</p><div class="toolbar">${await branchSelect("สาขา", "b", undefined, { withAll: "ViewOtherBranchReport", any: "ViewOtherBranchReport", attrs: 'id="br"' })}<button id="csv">ส่งออก Excel (CSV)</button></div><div id="list">กำลังคำนวณ...</div>`;
  let rows = [];
  const load = async () => {
    $("#list").textContent = "กำลังคำนวณ...";
    const br = $("#br").value;
    const [products, lots, bs] = await Promise.all([
      col("products").all({ filter: "active = true", sort: "name", fields: "id,code,name,unit,stock_qty" }),
      col("stock_lots").all({ filter: "qty_left > 0" + (br ? ` && branch = ${q(br)}` : ""), fields: "product,qty_left,unit_cost" }),
      br ? col("branch_stock").all({ filter: `branch = ${q(br)} && qty != 0`, fields: "product,qty" }) : Promise.resolve(null),
    ]);
    const val = new Map();
    for (const l of lots) val.set(l.product, (val.get(l.product) || 0) + l.qty_left * l.unit_cost);
    const qty = bs ? new Map(bs.map((x) => [x.product, x.qty])) : null;
    rows = products.map((p) => ({ ...p, qty: qty ? qty.get(p.id) || 0 : p.stock_qty, value: val.get(p.id) || 0 })).filter((r) => r.qty !== 0);
    const total = rows.reduce((a, r) => a + r.value, 0);
    pagedTable($("#list"), ["รหัส", "สินค้า", "#คงเหลือ", "หน่วย", "#มูลค่า"], rows.map((r) => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td class="n ${r.qty < 0 ? "low" : ""}">${fq(r.qty)}</td><td>${esc(r.unit)}</td><td class="n">${fm(r.value)}</td></tr>`), undefined,
      `<div class="stats"><div class="stat"><span>รายการที่มีสต็อก</span><b>${rows.length}</b></div><div class="stat"><span>มูลค่าสต็อกรวม</span><b>${fm(total)}</b></div></div>`);
  };
  $("#br").addEventListener("change", () => load().catch((e) => toast(e.message, "err")));
  $("#csv").addEventListener("click", () => csvDownload("stock.csv", [["รหัส", "สินค้า", "คงเหลือ", "หน่วย", "มูลค่า"], ...rows.map((r) => [r.code, r.name, r.qty, r.unit, r.value.toFixed(2)])]));
  await load();
}

export async function renderReorder(app) {
  app.innerHTML = `<h2>จุดสั่งซื้อ / สินค้าใกล้หมด</h2><p class="mut">สินค้าที่คงเหลือไม่เกินจุดสั่งซื้อ (ตั้งจุดสั่งซื้อได้ที่หน้าข้อมูลสินค้า) เลือกสาขาเพื่อดูว่าสาขาไหนของใกล้หมด</p>
    <div class="toolbar">${await branchSelect("สาขา", "b", undefined, { withAll: "ViewOtherBranchReport", any: "ViewOtherBranchReport", attrs: 'id="br"' })}</div><div id="list"></div>`;
  const load = async () => {
    const br = $("#br").value;
    let items;
    if (br) {
      // this branch's own reorder points (Set Reorder Point per branch), not the total over all branches
      const bs = await col("branch_stock").all({ filter: `branch = ${q(br)} && reorder_point > 0 && qty <= reorder_point && product.active = true`, sort: "product.name", expand: "product.main_supplier" });
      items = bs.map((x) => ({ ...x.expand.product, qty: x.qty, reorder_point: x.reorder_point }));
    } else {
      items = (await col("products").all({ filter: "active = true && reorder_point > 0 && stock_qty <= reorder_point", sort: "name", expand: "main_supplier" })).map((p) => ({ ...p, qty: p.stock_qty }));
    }
    pagedTable($("#list"), ["รหัส", "สินค้า", "#คงเหลือ", "#จุดสั่งซื้อ", "หน่วย", "ผู้จำหน่ายหลัก"], items.map((p) => `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}</td><td class="n low">${fq(p.qty)}</td><td class="n">${fq(p.reorder_point)}</td><td>${esc(p.unit)}</td><td>${esc(p.expand?.main_supplier?.name || "")}</td></tr>`), "ไม่มีสินค้าต่ำกว่าจุดสั่งซื้อ");
  };
  $("#br").addEventListener("change", () => load().catch((e) => toast(e.message, "err")));
  await load();
}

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

export const renderLogins = (app) =>
  rangePage(app, "เวลาเข้าใช้งานโปรแกรม", async (filter) => {
    const items = await col("login_logs").all({ filter, sort: "-created" });
    return { heads: ["เวลา", "ผู้ใช้", "เครื่อง (IP)", "โปรแกรม"], rows: items.map((i) => `<tr><td>${thDate(i.created)}</td><td>${esc(i.user_name)}</td><td>${esc(i.ip)}</td><td class="mut">${esc(i.agent.slice(0, 80))}</td></tr>`) };
  });
