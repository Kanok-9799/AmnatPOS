// Sell View (รายการขาย), Quotation View (รายการใบเสนอราคา) and Sell Item View (รายการขาย แยกตามสินค้า), laid out like SabuySoft.
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, table, pager, dialog, confirmBox, toast, label, PAY_METHODS, VAT_TYPES } from "../ui.js";
import { printSale, getSettings, doPrint } from "../print.js";
import { branches, branchSelect, branchName } from "../branch.js";
import { sortableHeads } from "../paging.js";

const RECV_METHODS = [["cash", "เงินสด"], ["transfer", "โอน"], ["cheque", "เช็ค"], ["card", "บัตร"]];
const DOC_KIND = { sale_abb: "ใบกำกับอย่างย่อ", sale_iv: "ใบกำกับภาษี", sale_cash: "บิลเงินสด", sale_do: "ใบส่งของ", quote: "ใบเสนอราคา" };
const dayStart = (d) => new Date(d + "T00:00:00").toISOString().replace("T", " ");
const dayEnd = (d) => new Date(new Date(d + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " ");
const left = (s) => (s.status === "active" && !s.paid ? r2(s.total - (s.paid_amt || 0)) : 0);
const isQuoteDoc = (s) => s.doc_type === "quote" || s.status === "quote" || s.status === "quote_used";

// Ask for a reason, then void the bill or quotation (stock goes back for a bill)
async function voidDoc(s, reload) {
  const quote = isQuoteDoc(s);
  if (s.status !== "active" && s.status !== "quote") return toast(quote ? "ใบเสนอราคานี้ใช้หรือยกเลิกไปแล้ว" : "บิลนี้ถูกยกเลิกไปแล้ว", "err");
  if (!auth.can(quote ? "CancelQuotation" : "CancelSell")) return toast(quote ? "ไม่มีสิทธิ์ยกเลิกใบเสนอราคา" : "ไม่มีสิทธิ์ยกเลิกบิลขาย", "err");
  const ok = await dialog({
    title: `Delete (ยกเลิก${quote ? "ใบเสนอราคา" : "บิลขาย"}) ${s.doc_no}`,
    body: `<p>${quote ? "ใบเสนอราคาจะถูกเก็บไว้ในสถานะ ยกเลิก" : "สินค้าในบิลจะถูกคืนเข้าสต็อก บิลยังเก็บไว้ในสถานะ ยกเลิก"}</p><label>เหตุผล<input name="reason" required autofocus></label>`,
    buttons: [{ label: "ไม่ยกเลิก", value: null }, { label: "ยืนยันยกเลิก", cls: "d", submit: true }],
    async onSubmit(dlg) {
      await api(`/pos/sales/${s.id}/void`, { method: "POST", body: { reason: $("[name=reason]", dlg).value } });
      return true;
    },
  });
  if (ok) { toast("ยกเลิกแล้ว"); reload(); }
}

// Product grid under a view (Item tab)
async function itemsGrid(s, box, cnt) {
  const items = await col("sale_items").all({ filter: `sale = ${q(s.id)}`, sort: "line", expand: "product" });
  const mgr = auth.can("CanViewCost");
  cnt.textContent = `${items.length} รายการ`;
  box.innerHTML = table(
    ["ลำดับ", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคาก่อนลด", "#ส่วนลด %", "#ส่วนลดเงิน", "#ราคาหลังลด", "#จำนวนเงิน", "VAT", ...(mgr ? ["#ทุน"] : []), "หมายเหตุ"],
    items.map((i) => `<tr><td class="n">${i.line}</td><td class="n">${i.expand?.product?.legacy_pn || ""}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.expand?.product?.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fm(i.disc_pct) : ""}</td><td class="n">${i.disc_amt ? fm(i.disc_amt) : ""}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td><td class="c">${i.vat === false ? "" : "✔"}</td>${mgr ? `<td class="n">${fm(i.cost)}</td>` : ""}<td>${esc(i.note || "")}</td></tr>`),
    "ไม่มีรายการ"
  );
  return items;
}

// The common frame of Sell View and Quotation View
function frame({ cls, tabs, panes, dates, cap, buttons, lowTabs, lowCap }) {
  return `<div class="bview ${cls} ss">
    <div class="vtop">
      <div class="vfilter">
        <div class="vtabs">${tabs.map((t, i) => `<button type="button" data-t="${i}" class="${i ? "" : "on"}">${t}</button>`).join("")}</div>
        ${panes.map((p, i) => `<div class="vpane wrap" data-p="${i}" ${i ? "hidden" : ""}>${p}</div>`).join("")}
      </div>
      <div class="vdate">
        <label><span class="dl">Start Date <select id="f_df">${dates.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></span><input type="date" id="from" value="${ymd()}"></label>
        <label>End Date (ถึงวันที่)<input type="date" id="to" value="${ymd()}"></label>
      </div>
    </div>
    <div class="vcap"><span>${cap}</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns">${buttons}<span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vtabs lo">${lowTabs}</div>
    <div class="vcap"><span>${lowCap}</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid lo" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
}

// Grid, paging, selection and the filter tabs shared by both views
function wire(app, { collection, cols, rowHtml, filter, expand, onPick, defSort = "-date,id" }) {
  $(".vtabs:not(.lo)").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-t]");
    if (!b) return;
    app.querySelectorAll(".vtabs:not(.lo) button").forEach((x) => x.classList.toggle("on", x === b));
    app.querySelectorAll(".vpane").forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
  });
  const st = { page: 1, sort: defSort, rows: [], selId: new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "" };
  const sorter = sortableHeads($("#grid"), () => cols.map((c) => c[1]), (s2) => { st.sort = s2 || defSort; st.page = 1; st.load(); });
  st.pick = (id) => {
    st.selId = id;
    app.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    const s = st.rows.find((x) => x.id === id);
    if (!s) { $("#items").innerHTML = ""; $("#icnt").textContent = "0 รายการ"; return; }
    onPick(s).catch((err) => toast(err.message, "err"));
  };
  st.load = async () => {
    const f = filter();
    const r = await col(collection).list({ filter: f, sort: st.sort, page: st.page, perPage: 100, expand });
    st.rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(cols.map((c) => c[0]), st.rows.map((s) => rowHtml(s, s.id === st.selId)), "ไม่พบเอกสารในช่วงนี้");
    sorter.mark();
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { st.page = n; return st.load(); }));
    if (!st.rows.some((s) => s.id === st.selId)) st.selId = st.rows[0]?.id || "";
    st.pick(st.selId);
    return f;
  };
  st.cur = () => {
    const s = st.rows.find((x) => x.id === st.selId);
    if (!s) toast("เลือกเอกสารก่อน", "err");
    return s;
  };
  st.run = (fn) => () => fn().catch((err) => toast(err.message, "err"));
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) st.pick(tr.dataset.id); });
  const search = () => { st.page = 1; st.load().catch((err) => toast(err.message, "err")); };
  $("#b_search").addEventListener("click", search);
  app.querySelector(".vtop").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  return st;
}

// filter parts used by both views
function commonParts() {
  const df = $("#f_df").value;
  const parts = [`${df} >= ${q(dayStart($("#from").value))}`, `${df} < ${q(dayEnd($("#to").value))}`, `status != "replaced"`];
  const v = (id) => ($(id)?.value || "").trim();
  if (v("#f_id")) parts.push(`legacy_id = ${Number(v("#f_id")) || 0}`);
  if (v("#f_doc")) parts.push(`doc_no ~ ${q(v("#f_doc"))}`);
  if (v("#f_cm")) parts.push(`comment ~ ${q(v("#f_cm"))}`);
  if (v("#f_cust")) parts.push(`customer_name ~ ${q(v("#f_cust"))}`);
  if (v("#f_ap")) parts.push(`approved = ${v("#f_ap") === "1"}`);
  if (v("#f_vt")) parts.push(`vat_type = ${q(v("#f_vt"))}`);
  if (v("#f_off")) parts.push(`user.name ~ ${q(v("#f_off"))}`);
  if (v("#f_prod")) { const t = q(v("#f_prod")); parts.push(`(sale_items_via_sale.name ?~ ${t} || sale_items_via_sale.product.code ?= ${t} || sale_items_via_sale.product.barcode ?= ${t})`); }
  if (v("#f_svc")) parts.push(`(sale_items_via_sale.kind ?= "text" && sale_items_via_sale.name ?~ ${q(v("#f_svc"))})`);
  if ($("#br")?.value) parts.push(`branch = ${q($("#br").value)}`);
  return { parts, v };
}

const apSel = `<label>Approve<select id="f_ap"><option value="">ทั้งหมด</option><option value="1">อนุมัติแล้ว</option><option value="0">ยังไม่อนุมัติ</option></select></label>`;
const vtSel = `<label>VAT Type<select id="f_vt"><option value="">ทั้งหมด</option>${VAT_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`;
const DATES = [["date", "Doc Date"], ["created", "Create Date"]];

// ---------------------------------------------------------------------------------------------------------
// Sell View (รายการขาย)
// ---------------------------------------------------------------------------------------------------------
export async function render(app) {
  if (!auth.can("SellDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการขาย</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch (สาขา)", "b", undefined, { withAll: "ViewOtherBranchSell", any: "ViewOtherBranchSell", attrs: 'id="br"' });
  const profit = auth.can("CanViewProfit");
  app.innerHTML = frame({
    cls: "sv",
    tabs: ["Sell 1", "Sell 2", "Customer (ลูกค้า)", "Product (สินค้า)", "Service (บริการ)", "Officer-Branch (พนักงาน-สาขา)"],
    panes: [
      `<label>Sell ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.(เลขที่เอกสาร)<input id="f_doc"></label><label>เลขที่ PO<input id="f_po"></label><label class="grow">Comment<input id="f_cm"></label>`,
      `<label>Paid Status (สถานะชำระเงิน)<select id="f_paid"><option value="">ทั้งหมด</option><option value="0">ยังไม่ชำระ</option><option value="1">ชำระแล้ว</option></select></label>
       <label>สถานะบิล<select id="f_st"><option value="active">ปกติ</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label>${apSel}${vtSel}
       <label>วิธีชำระเงิน<select id="f_pm"><option value="">ทั้งหมด</option>${PAY_METHODS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
       <label>ประเภทบิล<select id="f_dt"><option value="">ทั้งหมด</option>${Object.entries(DOC_KIND).filter(([k]) => k !== "quote").map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`,
      `<label class="grow">Customer Name (ชื่อลูกค้า)<input id="f_cust"></label>`,
      `<label class="grow">ชื่อสินค้า / รหัสสินค้า / บาร์โค้ด (บิลที่มีสินค้านี้)<input id="f_prod"></label>`,
      `<label class="grow">ชื่อบริการ / ข้อความในบิล<input id="f_svc"></label>`,
      `<label>Officer (พนักงานขาย)<input id="f_off"></label>${bsel}`,
    ],
    dates: DATES,
    cap: `Sell (รายการขาย) &nbsp; <span id="sum" class="mut"></span>`,
    buttons: `<button type="button" id="b_edit" class="ic"><i>✎</i> Edit</button>
      <button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete</button>
      <button type="button" id="b_recv" class="pinkbtn">Receive (เก็บเงิน)</button>
      <button type="button" id="b_unrecv" class="pinkbtn">Cancel Receive</button>
      <button type="button" id="b_print" class="gbtn">🖶 Print</button>
      <button type="button" id="b_report" class="gbtn">🖶 Print Report</button>
      <button type="button" id="b_label" class="bbtn">🖶 Print Shipping Label</button>
      <button type="button" id="b_clone" class="ic"><i class="g">⧉</i> Clone</button>
      ${profit ? `<button type="button" id="b_profit" class="ic"><i class="g">฿</i> Profit (กำไร)</button>` : ""}
      <button type="button" id="b_ap" class="apbtn" title="Approve: อนุมัติ / ยกเลิกอนุมัติ บิลที่เลือก">✔</button>`,
    lowTabs: `<button type="button" data-l="item" class="on">Item (รายการในบิล)</button><button type="button" data-l="recv">Receive Detail (ข้อมูลการรับเงิน)</button>
      <button type="button" disabled title="ยังไม่เปิดใช้">No Promotion</button><button type="button" disabled title="ยังไม่เปิดใช้">No Collect Point</button><button type="button" disabled title="ยังไม่เปิดใช้">No Coupon</button>`,
    lowCap: "Product (รายการสินค้า)",
  });
  const COLS = [
    ["Approve", "approved"], ["Branch (สาขา)", null], ["Company (บริษัท)", null], ["Sell ID", "legacy_id"], ["Doc No.", "doc_no"], ["Edit Count", "edit_count"], ["Customer (ลูกค้า)", "customer_name"],
    ["ประเภทบิล", "doc_type"], ["เลขที่ PO", "po_no"], ["#ราคาก่อน VAT", "before_vat"], ["VAT Type", "vat_type"], ["#VAT", "vat_amt"], ["#ราคาหลัง VAT", "total"], ["Doc Date (วันที่เอกสาร)", "date"],
    ["#Credit (วัน)", "credit_days"], ["Due Date (วันครบกำหนด)", "due_date"], ["Paid Status", "paid"], ["#ยอดค้างชำระ", null], ["วิธีชำระเงิน", "pay_method"],
    ...(profit ? [["#กำไร", "profit"]] : []), ["Officer (พนักงาน)", "user.name"], ["Comment (หมายเหตุ)", "comment"], ["สถานะ", "status"],
  ];
  const company = (id) => (blist.find((b) => b.id === id)?.company_name || "").replace(/\s*\([^()]*\)\s*$/, "");
  let lowTab = "item";
  const st = wire(app, {
    collection: "sales",
    cols: COLS,
    expand: "user",
    filter: () => {
      const { parts, v } = commonParts();
      parts.push(`doc_type != "quote"`);
      if (v("#f_po")) parts.push(`po_no ~ ${q(v("#f_po"))}`);
      if (v("#f_paid")) parts.push(`paid = ${v("#f_paid") === "1"}`);
      if (v("#f_st")) parts.push(`status = ${q(v("#f_st"))}`);
      if (v("#f_pm")) parts.push(`pay_method = ${q(v("#f_pm"))}`);
      if (v("#f_dt")) parts.push(`doc_type = ${q(v("#f_dt"))}`);
      return parts.join(" && ");
    },
    rowHtml: (s, sel) => `<tr data-id="${s.id}" class="click ${sel ? "sel" : ""} ${s.status === "void" ? "void" : ""}">
      <td class="c">${s.approved ? "✔" : ""}</td><td>${esc(branchName(blist, s.branch))}</td><td>${esc(company(s.branch))}</td><td class="n">${s.legacy_id || ""}</td><td>${esc(s.doc_no)}</td><td class="n">${s.edit_count || 0}</td>
      <td>${esc(s.customer_name)}</td><td>${esc(DOC_KIND[s.doc_type] || "")}</td><td>${esc(s.po_no || "")}</td><td class="n">${fm(s.before_vat)}</td><td>${esc(label(VAT_TYPES, s.vat_type))}</td><td class="n">${fm(s.vat_amt)}</td><td class="n">${fm(s.total)}</td>
      <td>${thDate(s.date)}</td><td class="n">${s.credit_days || 0}</td><td>${s.due_date ? thDate(s.due_date, false) : ""}</td><td>${s.paid ? "ชำระแล้ว" : "ยังไม่ชำระ"}</td><td class="n">${left(s) ? fm(left(s)) : ""}</td>
      <td>${esc(s.recv_method ? label(RECV_METHODS, s.recv_method) : label(PAY_METHODS, s.pay_method))}</td>${profit ? `<td class="n">${fm(s.profit)}</td>` : ""}<td>${esc(s.expand?.user?.name || "")}</td><td>${esc(s.comment || "")}</td>
      <td>${s.status === "void" ? '<span class="tag void">ยกเลิก</span>' : ""}</td></tr>`,
    onPick: async (s) => {
      if (lowTab === "item") return itemsGrid(s, $("#items"), $("#icnt"));
      const [uses, cns] = await Promise.all([
        col("customer_cn_uses").all({ filter: `sale = ${q(s.id)} && void = false`, expand: "cn" }).catch(() => []),
        col("customer_cns").all({ filter: `sale = ${q(s.id)} && status = "active"` }).catch(() => []),
      ]);
      if (st.selId !== s.id) return;
      $("#icnt").textContent = "";
      $("#items").innerHTML = `<table class="kv"><tr><td>Paid Status</td><td><b>${s.paid ? "ชำระแล้ว" : "ยังไม่ชำระ"}</b></td></tr>
        <tr><td>ยอดบิล</td><td>${fm(s.total)}</td></tr><tr><td>ชำระแล้ว</td><td>${fm(s.paid_amt)}</td></tr><tr><td>ยอดค้างชำระ</td><td>${fm(left(s))}</td></tr>
        <tr><td>วิธีชำระเงิน</td><td>${esc(s.recv_method ? label(RECV_METHODS, s.recv_method) + " (เก็บเงินภายหลัง)" : label(PAY_METHODS, s.pay_method))}</td></tr>
        <tr><td>วันที่รับเงิน</td><td>${s.recv_date ? thDate(s.recv_date, false) : ""}</td></tr><tr><td>หมายเหตุการรับเงิน</td><td>${esc(s.recv_note || "")}</td></tr>
        <tr><td>รับเงิน / ทอน</td><td>${s.cash_received ? `${fm(s.cash_received)} / ${fm(s.change)}` : ""}</td></tr>
        <tr><td>Approve</td><td>${s.approved ? `✔ ${esc(s.approved_by || "")}` : ""}</td></tr></table>
        ${uses.length ? `<p><b>หักจากใบลดหนี้ (Credit Use)</b></p>${table(["เลขที่ใบลดหนี้", "วันที่", "#จำนวนที่หัก"], uses.map((u) => `<tr><td>${esc(u.expand?.cn?.doc_no || "")}</td><td>${thDate(u.created, false)}</td><td class="n">${fm(u.amount)}</td></tr>`), "")}` : ""}
        ${cns.length ? `<p><b>ใบลดหนี้ / รับคืน ที่อ้างบิลนี้</b></p>${table(["เลขที่", "วันที่", "#ยอด"], cns.map((c) => `<tr><td>${esc(c.doc_no)}</td><td>${thDate(c.date, false)}</td><td class="n">${fm(c.total)}</td></tr>`), "")}` : ""}`;
    },
  });
  $(".vtabs.lo").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-l]");
    if (!b) return;
    lowTab = b.dataset.l;
    app.querySelectorAll(".vtabs.lo button[data-l]").forEach((x) => x.classList.toggle("on", x === b));
    st.pick(st.selId);
  });
  const doEdit = () => {
    const s = st.cur();
    if (!s) return;
    if (s.status !== "active") return toast("บิลนี้ถูกยกเลิกแล้ว", "err");
    if (!auth.can("EditSell")) return toast("ไม่มีสิทธิ์แก้ไขบิลขาย (Edit Sell)", "err");
    location.hash = `#/sell?edit=${s.id}`;
  };
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) doEdit(); });
  $("#b_edit").addEventListener("click", doEdit);
  $("#b_del").addEventListener("click", st.run(async () => { const s = st.cur(); if (s) await voidDoc(s, st.load); }));
  $("#b_recv").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    if (s.status !== "active") return toast("บิลนี้ถูกยกเลิกแล้ว", "err");
    if (s.paid) return toast("บิลนี้ชำระแล้ว", "err");
    if (!auth.can("ReceiveMoneyFromSell")) return toast("ไม่มีสิทธิ์เก็บเงิน (Receive Money From Sell)", "err");
    // this customer's credit notes kept to deduct, with money still left
    const cns = s.customer ? (await col("customer_cns").all({ filter: `customer = ${q(s.customer)} && status = "active" && return_type = "deduct"`, sort: "date" })).filter((c) => r2(c.total - (c.used_amt || 0)) > 0) : [];
    const cnBox = cns.length ? `<p><b>Credit Use (ใช้ใบลดหนี้หักหนี้)</b></p>${table(["เลขที่", "วันที่", "#ยอดใบลดหนี้", "#เหลือหักได้", "#หักบิลนี้"], cns.map((c, i) => `<tr><td>${esc(c.doc_no)}</td><td>${thDate(c.date, false)}</td><td class="n">${fm(c.total)}</td><td class="n">${fm(r2(c.total - (c.used_amt || 0)))}</td><td class="n"><input type="number" step="any" min="0" data-cn="${i}" value="0" style="width:110px"></td></tr>`), "")}
      <p>ยอดหักจากใบลดหนี้ <b id="cnUsed">0.00</b> · รับเงินจริง <b id="cnNet">${fm(left(s))}</b></p>` : "";
    const ok = await dialog({
      title: `Receive (เก็บเงิน) ${s.doc_no}`,
      wide: cns.length > 0,
      onOpen(dlg) {
        dlg.addEventListener("input", (ev) => {
          if (!ev.target.dataset.cn) return;
          const used = r2([...dlg.querySelectorAll("[data-cn]")].reduce((a, x) => a + (Number(x.value) || 0), 0));
          $("#cnUsed", dlg).textContent = fm(used);
          $("#cnNet", dlg).textContent = fm(r2(left(s) - used));
        });
      },
      body: `<p>ยอดค้างชำระ <b>${fm(left(s))}</b> บาท จาก ${esc(s.customer_name)}</p>${cnBox}
        <label>วิธีรับเงิน<select name="method">${RECV_METHODS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
        <label>วันที่รับเงิน<input name="date" type="date" value="${ymd()}"></label><label>หมายเหตุ (เลขที่เช็ค / บัญชี)<input name="note"></label>
        <p class="mut">รับเป็นเงินสด: ยอดจะเข้าลิ้นชักของกะที่เปิดอยู่</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึกการรับเงิน", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const d = $("[name=date]", dlg).value;
        const cn_uses = [...dlg.querySelectorAll("[data-cn]")].map((x) => ({ cn: cns[x.dataset.cn].id, amount: Number(x.value) || 0 })).filter((u) => u.amount > 0);
        await api(`/pos/sales/${s.id}/receive`, { method: "POST", body: { paid: true, method: $("[name=method]", dlg).value, date: d ? new Date(d + "T12:00:00").toISOString() : "", note: $("[name=note]", dlg).value, cn_uses } });
        return true;
      },
    });
    if (ok) { toast("บันทึกการรับเงินแล้ว", "ok"); st.load(); }
  }));
  $("#b_unrecv").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    if (!s.paid || !s.recv_method) return toast("บิลนี้ไม่ได้เก็บเงินจากปุ่ม Receive (บิลเงินสดยกเลิกการรับเงินไม่ได้)", "err");
    if (!(await confirmBox(`Cancel Receive: ยกเลิกการรับเงินบิล ${s.doc_no}?`, "ยกเลิกการรับเงิน"))) return;
    await api(`/pos/sales/${s.id}/receive`, { method: "POST", body: { paid: false } });
    toast("ยกเลิกการรับเงินแล้ว");
    st.load();
  }));
  $("#b_print").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    const how = await dialog({ title: `Print ${s.doc_no}`, body: "<p>เลือกแบบที่จะพิมพ์</p>", buttons: [{ label: "ปิด", value: null }, { label: "ใบเสร็จ (สลิป)", value: "receipt" }, { label: "A4 ใบกำกับภาษี / ใบส่งของ", value: "invoice", cls: "p" }] });
    if (how) await printSale(s.id, how);
  }));
  $("#b_report").addEventListener("click", st.run(async () => {
    const f = await st.load();
    const all = await col("sales").all({ filter: f, sort: st.sort });
    const act = all.filter((s) => s.status === "active");
    const sum = (k) => act.reduce((a, s) => a + (s[k] || 0), 0);
    const cfg = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(cfg.company_name || "")}</h2><h3>รายงานการขาย ${thDate($("#from").value, false)} - ${thDate($("#to").value, false)}</h3>
      ${table(["วันที่", "เลขที่", "ลูกค้า", "#ก่อน VAT", "#VAT", "#รวม", "#ค้างชำระ", "ชำระ", "สถานะ"], all.map((s) => `<tr><td>${thDate(s.date, false)}</td><td>${esc(s.doc_no)}</td><td>${esc(s.customer_name)}</td><td class="n">${fm(s.before_vat)}</td><td class="n">${fm(s.vat_amt)}</td><td class="n">${fm(s.total)}</td><td class="n">${left(s) ? fm(left(s)) : ""}</td><td>${esc(label(PAY_METHODS, s.pay_method))}</td><td>${s.status === "void" ? "ยกเลิก" : ""}</td></tr>`))}
      <p style="text-align:right">${act.length} บิล &nbsp; ก่อน VAT ${fm(sum("before_vat"))} &nbsp; VAT ${fm(sum("vat_amt"))} &nbsp; <b>รวม ${fm(sum("total"))}</b> &nbsp; ค้างชำระ ${fm(act.reduce((a, s) => a + left(s), 0))} (ไม่รวมบิลยกเลิก)</p></div>`);
  }));
  $("#b_label").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    const [full, cfg] = await Promise.all([col("sales").get(s.id, { expand: "customer,branch" }), getSettings()]);
    const c = full.expand?.customer || {};
    const addr = full.ship_address || c.address || full.bill_address || "";
    doPrint(`<div class="inv shiplabel" style="border:2px solid #000;padding:14px;max-width:520px;font-size:18px">
      <div style="font-size:14px">ผู้ส่ง: ${esc(full.expand?.branch?.company_name || cfg.company_name || "")} ${esc(full.expand?.branch?.tel || cfg.company_tel || "")}</div><hr>
      <div style="font-size:14px">ผู้รับ</div><div style="font-size:24px;font-weight:700">${esc(full.ship_contact || full.customer_name)}</div>
      <div style="white-space:pre-line">${esc(addr)}</div><div>โทร ${esc(full.ship_tel || c.mobile || c.tel || "")}</div><hr>
      <div style="font-size:14px">บิล ${esc(full.doc_no)} · ${thDate(full.date, false)}${full.ship_note ? ` · ${esc(full.ship_note)}` : ""}</div></div>`);
  }));
  $("#b_clone").addEventListener("click", () => {
    const s = st.cur();
    if (!s) return;
    if (!auth.can("Sell")) return toast("ไม่มีสิทธิ์ขาย", "err");
    location.hash = `#/sell?clone=${s.id}${s.doc_type === "sale_do" ? "&mode=delivery" : ""}`;
  });
  $("#b_profit")?.addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    const items = await col("sale_items").all({ filter: `sale = ${q(s.id)}`, sort: "line" });
    const net = s.vat_type === "include" ? (x) => x / (1 + (s.vat_rate || 7) / 100) : (x) => x;
    await dialog({
      title: `Profit (กำไร) ${s.doc_no}`,
      wide: true,
      body: `${table(["#", "สินค้า", "#จำนวน", "หน่วย", "#ขาย (ก่อน VAT)", "#ทุน", "#กำไร", "#%"], items.map((i) => { const sale = r2(net(i.amount)); const pf = r2(sale - (i.cost || 0)); return `<tr><td>${i.line}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(sale)}</td><td class="n">${fm(i.cost)}</td><td class="n">${fm(pf)}</td><td class="n">${sale ? fm((pf / sale) * 100) : ""}</td></tr>`; }))}
        <p style="text-align:right">ก่อน VAT ${fm(s.before_vat)} · ทุน ${fm(s.cost_total)} · <b>กำไร ${fm(s.profit)}</b>${s.before_vat ? ` (${fm((s.profit / s.before_vat) * 100)}%)` : ""}</p>`,
    });
  }));
  $("#b_ap").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    const r = await api(`/pos/sales/${s.id}/approve`, { method: "POST" });
    toast(r.approved ? `อนุมัติบิล ${s.doc_no} แล้ว` : `ยกเลิกอนุมัติบิล ${s.doc_no}`);
    st.load();
  }));
  // totals of the whole filter
  const baseLoad = st.load;
  st.load = async () => {
    const f = await baseLoad();
    const all = await col("sales").all({ filter: f + ' && status = "active"', fields: "total,paid,paid_amt,status" });
    $("#sum").textContent = `ยอดขาย ${fm(all.reduce((a, s) => a + s.total, 0))} · ค้างชำระ ${fm(all.reduce((a, s) => a + left(s), 0))}`;
    return f;
  };
  if (st.selId) {
    const s = await col("sales").get(st.selId).catch(() => null);
    if (s) { const d = ymd(new Date(s.date.replace(" ", "T"))); if (d < $("#from").value) $("#from").value = d; }
  }
  await st.load();
}

// ---------------------------------------------------------------------------------------------------------
// Quotation View (รายการใบเสนอราคา)
// ---------------------------------------------------------------------------------------------------------
export async function renderQuotes(app) {
  if (!auth.can("QuotationDetail") && !auth.can("SellDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูใบเสนอราคา</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch (สาขา)", "b", undefined, { withAll: "ViewOtherBranchSell", any: "ViewOtherBranchSell", attrs: 'id="br"' });
  app.innerHTML = frame({
    cls: "qv",
    tabs: ["Quotation (ใบเสนอราคา)", "Customer (ลูกค้า)", "Product (สินค้า)", "Branch-Status (สาขา-สถานะ)"],
    panes: [
      `<label>Quotation ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.(เลขที่เอกสาร)<input id="f_doc"></label><label class="grow">Comment / Note<input id="f_cm"></label>`,
      `<label class="grow">Customer Name (ชื่อลูกค้า)<input id="f_cust"></label><label>Contact Name (ชื่อผู้ติดต่อ)<input id="f_ctn"></label>`,
      `<label class="grow">Product Name / Code / Barcode<input id="f_prod"></label>`,
      `${bsel}${apSel}<label>Status (สถานะ)<select id="f_st"><option value="quote">ยังไม่เปิดบิล</option><option value="quote_used">เปิดบิลแล้ว</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label>`,
    ],
    dates: DATES,
    cap: "Quotation (รายการใบเสนอราคา)",
    buttons: `<button type="button" id="b_edit" class="ic"><i>✎</i> Edit</button>
      <button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete</button>
      <button type="button" id="b_bill" class="pinkbtn">Open Sell Bill (เปิดบิลขาย)</button>
      <button type="button" id="b_do" class="pinkbtn">เปิดเป็นใบส่งของ</button>
      <button type="button" id="b_print" class="gbtn">🖶 Print</button>
      <button type="button" id="b_ap" class="apbtn" title="Approve: อนุมัติ / ยกเลิกอนุมัติ">✔</button>`,
    lowTabs: `<button type="button" data-l="item" class="on">Product (รายการสินค้า)</button>`,
    lowCap: "Product (รายการสินค้า)",
  });
  // quotations are often older than today: start from the 1st of the month
  $("#from").value = ymd().slice(0, 8) + "01";
  const COLS = [
    ["Approve", "approved"], ["Branch (สาขา)", null], ["ID", "legacy_id"], ["Doc No.", "doc_no"], ["Edit Count", "edit_count"], ["Customer (ลูกค้า)", "customer_name"], ["Contact Name", "contact_name"],
    ["#ราคาก่อน VAT", "before_vat"], ["VAT Type", "vat_type"], ["#ราคาหลัง VAT", "total"], ["Doc Date (วันที่เอกสาร)", "date"], ["#Credit (วัน)", "credit_days"], ["#ยืนราคา (วัน)", "quote_days"],
    ["กำหนดยืนราคา", "due_date"], ["Officer (ผู้เสนอราคา)", "user.name"], ["Comment", "comment"], ["Status (สถานะ)", "status"],
  ];
  const ST = { quote: "ยังไม่เปิดบิล", quote_used: "เปิดบิลแล้ว", void: "ยกเลิก" };
  const st = wire(app, {
    collection: "sales",
    cols: COLS,
    expand: "user",
    filter: () => {
      const { parts, v } = commonParts();
      parts.push(`doc_type = "quote"`);
      if (v("#f_ctn")) parts.push(`contact_name ~ ${q(v("#f_ctn"))}`);
      if (v("#f_st")) parts.push(`status = ${q(v("#f_st"))}`);
      return parts.join(" && ");
    },
    rowHtml: (s, sel) => {
      const expired = s.status === "quote" && s.due_date && new Date(s.due_date.replace(" ", "T")) < new Date();
      return `<tr data-id="${s.id}" class="click ${sel ? "sel" : ""} ${s.status === "void" ? "void" : ""}">
      <td class="c">${s.approved ? "✔" : ""}</td><td>${esc(branchName(blist, s.branch))}</td><td class="n">${s.legacy_id || ""}</td><td>${esc(s.doc_no)}</td><td class="n">${s.edit_count || 0}</td><td>${esc(s.customer_name)}</td><td>${esc(s.contact_name || "")}</td>
      <td class="n">${fm(s.before_vat)}</td><td>${esc(label(VAT_TYPES, s.vat_type))}</td><td class="n">${fm(s.total)}</td><td>${thDate(s.date)}</td><td class="n">${s.credit_days || 0}</td><td class="n">${s.quote_days || ""}</td>
      <td class="${expired ? "low" : ""}">${s.due_date ? thDate(s.due_date, false) : ""}${expired ? " (เลยกำหนด)" : ""}</td><td>${esc(s.expand?.user?.name || "")}</td><td>${esc(s.comment || "")}</td><td>${ST[s.status] || s.status}</td></tr>`;
    },
    onPick: (s) => itemsGrid(s, $("#items"), $("#icnt")),
  });
  const open = (how) => () => {
    const s = st.cur();
    if (!s) return;
    if (s.status !== "quote") return toast("ใบเสนอราคานี้เปิดบิลหรือยกเลิกไปแล้ว", "err");
    if (how === "edit" && !auth.can("EditQuotation") && !auth.can("Quotation")) return toast("ไม่มีสิทธิ์แก้ไขใบเสนอราคา", "err");
    location.hash = how === "edit" ? `#/sell?edit=${s.id}` : `#/sell?quote=${s.id}${how === "do" ? "&mode=delivery" : ""}`;
  };
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) open("edit")(); });
  $("#b_edit").addEventListener("click", open("edit"));
  $("#b_bill").addEventListener("click", open("bill"));
  $("#b_do").addEventListener("click", open("do"));
  $("#b_del").addEventListener("click", st.run(async () => { const s = st.cur(); if (s) await voidDoc(s, st.load); }));
  $("#b_print").addEventListener("click", st.run(async () => { const s = st.cur(); if (s) await printSale(s.id, "invoice"); }));
  $("#b_ap").addEventListener("click", st.run(async () => {
    const s = st.cur();
    if (!s) return;
    const r = await api(`/pos/sales/${s.id}/approve`, { method: "POST" });
    toast(r.approved ? `อนุมัติ ${s.doc_no} แล้ว` : `ยกเลิกอนุมัติ ${s.doc_no}`);
    st.load();
  }));
  await st.load();
}

// ---------------------------------------------------------------------------------------------------------
// Sell Item View (รายการขาย แยกตามสินค้า)
// ---------------------------------------------------------------------------------------------------------
export async function renderItems(app) {
  if (!auth.can("SellItemDetail") && !auth.can("SellDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการขาย</p>");
  app.className = "full";
  const [groups, brands, sups] = await Promise.all([
    col("product_groups").all({ sort: "name" }).catch(() => []),
    col("brands").all({ sort: "name" }).catch(() => []),
    col("suppliers").all({ sort: "name", fields: "id,name" }).catch(() => []),
  ]);
  const blist = await branches();
  const bsel = await branchSelect("Branch (สาขา)", "b", undefined, { withAll: "ViewOtherBranchSell", any: "ViewOtherBranchSell", attrs: 'id="br"' });
  const opt = (list, none) => `<option value="">${none}</option>` + list.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
  const ck = (k, t, ctl) => `<label class="ck"><span><input type="checkbox" id="c_${k}"> ${t}</span>${ctl}</label>`;
  app.innerHTML = `<div class="bview sitems ss">
    <div class="vtop">
      <div class="vfilter">
        <div class="vtabs">${["Product (สินค้า)", "Sell (ขาย)", "Customer (ลูกค้า)", "Branch-Company-Officer", "Buy (ซื้อ)"].map((t, i) => `<button type="button" data-t="${i}" class="${i ? "" : "on"}">${t}</button>`).join("")}</div>
        <div class="vpane wrap" data-p="0"><label>Product Name<input id="f_name"></label><label>Code<input id="f_code"></label><label>Barcode<input id="f_bc"></label><label>Serial Number<input disabled title="ยังไม่ใช้ Serial"></label>
          <span class="br"></span>${ck("sup", "Main Supplier (ผู้จำหน่ายหลัก)", `<select id="f_sup" disabled>${opt(sups, "ไม่ระบุ")}</select>`)}${ck("grp", "Product Group (กลุ่มสินค้า)", `<select id="f_grp" disabled>${opt(groups, "ไม่ระบุกลุ่มสินค้า")}</select>`)}${ck("brand", "Brand (ยี่ห้อ)", `<select id="f_brand" disabled>${opt(brands, "ไม่ระบุยี่ห้อ")}</select>`)}<label class="grow">Product Comment<input id="f_pcm"></label></div>
        <div class="vpane wrap" data-p="1" hidden><label>Sell ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.<input id="f_doc"></label><label>ประเภทบิล<select id="f_dt"><option value="">ทั้งหมด</option>${Object.entries(DOC_KIND).filter(([k]) => k !== "quote").map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label></div>
        <div class="vpane wrap" data-p="2" hidden><label class="grow">Customer Name (ชื่อลูกค้า)<input id="f_cust"></label></div>
        <div class="vpane wrap" data-p="3" hidden>${bsel}<label>Officer (พนักงาน)<input id="f_off"></label></div>
        <div class="vpane wrap" data-p="4" hidden><p class="mut">ทุนที่แสดงเป็นทุน FIFO ตอนขาย (ไม่รวม VAT) ต้องมีสิทธิ์ Can View Cost</p></div>
      </div>
      <div class="vdate">
        <label><span class="dl">Start Date <select id="f_df">${DATES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></span><input type="date" id="from" value="${ymd()}"></label>
        <label>End Date (ถึงวันที่)<input type="date" id="to" value="${ymd()}"></label>
      </div>
    </div>
    <div class="vcap"><span>Sell Item (รายการขาย แยกตามสินค้า) &nbsp; <label class="chk"><input type="checkbox" id="c_exp"> Expand Group (ขยายกลุ่ม)</label></span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid big" id="list"></div>
    <div class="vbtns"><button type="button" id="b_print" class="gbtn">🖶 Print</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  $(".vtabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-t]");
    if (!b) return;
    app.querySelectorAll(".vtabs button").forEach((x) => x.classList.toggle("on", x === b));
    app.querySelectorAll(".vpane").forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
  });
  for (const k of ["grp", "brand", "sup"]) $("#c_" + k).addEventListener("change", (e) => { $("#f_" + k).disabled = !e.target.checked; });
  const mgr = auth.can("CanViewCost");
  let items = [];
  const heads = ["Doc Date", "Doc No.", "Sell ID", "Branch (สาขา)", "Customer (ลูกค้า)", "รหัสสินค้า", "Barcode", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคาก่อนลด", "#ส่วนลด %", "#ราคาหลังลด", "#จำนวนเงิน", ...(mgr ? ["#ทุน", "#กำไร"] : []), "Officer"];
  const row = (i) => {
    const s = i.expand?.sale || {};
    const p = i.expand?.product || {};
    return `<tr class="click" data-sid="${i.sale}"><td>${thDate(s.date, false)}</td><td>${esc(s.doc_no || "")}</td><td class="n">${s.legacy_id || ""}</td><td>${esc(branchName(blist, s.branch))}</td><td>${esc(s.customer_name || "")}</td><td>${esc(p.code || "")}</td><td>${esc(p.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fm(i.disc_pct) : ""}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td>${mgr ? `<td class="n">${fm(i.cost)}</td><td class="n">${fm(r2((s.vat_type === "include" ? i.amount / (1 + (s.vat_rate || 7) / 100) : i.amount) - (i.cost || 0)))}</td>` : ""}<td>${esc(s.expand?.user?.name || "")}</td></tr>`;
  };
  const draw = () => {
    $("#cnt").textContent = `${items.length} รายการ`;
    const total = items.reduce((a, i) => a + i.amount, 0);
    let rows;
    if ($("#c_exp").checked) {
      const by = new Map();
      for (const i of items) { const k = i.product || "t:" + i.name; if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
      rows = [];
      for (const list of by.values()) {
        const q2 = list.reduce((a, i) => a + i.qty, 0);
        rows.push(`<tr class="grp"><td colspan="7"></td><td><b>${esc(list[0].name)}</b></td><td class="n"><b>${fq(q2)}</b></td><td>${esc(list[0].unit)}</td><td colspan="3"></td><td class="n"><b>${fm(list.reduce((a, i) => a + i.amount, 0))}</b></td>${mgr ? `<td class="n">${fm(list.reduce((a, i) => a + (i.cost || 0), 0))}</td><td></td>` : ""}<td></td></tr>`, ...list.map(row));
      }
    } else rows = items.map(row);
    $("#list").innerHTML = table(heads, rows, "ไม่พบรายการขายในช่วงนี้") + `<p class="mut" style="padding:4px 8px">${items.length} รายการ รวม ${fm(total)} บาท</p>`;
  };
  const load = async () => {
    const df = $("#f_df").value;
    const parts = [`sale.${df} >= ${q(dayStart($("#from").value))}`, `sale.${df} < ${q(dayEnd($("#to").value))}`, `sale.status = "active"`, `sale.doc_type != "quote"`];
    const v = (id) => ($(id)?.value || "").trim();
    if (v("#f_name")) parts.push(`name ~ ${q(v("#f_name"))}`);
    if (v("#f_code")) parts.push(`product.code ~ ${q(v("#f_code"))}`);
    if (v("#f_bc")) parts.push(`product.barcode ~ ${q(v("#f_bc"))}`);
    if (v("#f_pcm")) parts.push(`product.comment ~ ${q(v("#f_pcm"))}`);
    if ($("#c_grp").checked) parts.push(`product.group = ${q(v("#f_grp"))}`);
    if ($("#c_brand").checked) parts.push(`product.brand = ${q(v("#f_brand"))}`);
    if ($("#c_sup").checked) parts.push(`product.main_supplier = ${q(v("#f_sup"))}`);
    if (v("#f_id")) parts.push(`sale.legacy_id = ${Number(v("#f_id")) || 0}`);
    if (v("#f_doc")) parts.push(`sale.doc_no ~ ${q(v("#f_doc"))}`);
    if (v("#f_dt")) parts.push(`sale.doc_type = ${q(v("#f_dt"))}`);
    if (v("#f_cust")) parts.push(`sale.customer_name ~ ${q(v("#f_cust"))}`);
    if (v("#f_off")) parts.push(`sale.user.name ~ ${q(v("#f_off"))}`);
    if ($("#br").value) parts.push(`sale.branch = ${q($("#br").value)}`);
    items = await col("sale_items").all({ filter: parts.join(" && "), sort: "-sale.date,line", expand: "sale,sale.user,product" });
    draw();
  };
  const run = () => load().catch((e) => toast(e.message, "err"));
  $("#b_search").addEventListener("click", run);
  app.querySelector(".vtop").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(); } });
  $("#c_exp").addEventListener("change", draw);
  $("#list").addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-sid]"); if (tr) location.hash = `#/sales?id=${tr.dataset.sid}`; });
  $("#b_print").addEventListener("click", async () => {
    const cfg = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(cfg.company_name || "")}</h2><h3>รายการขาย แยกตามสินค้า ${thDate($("#from").value, false)} - ${thDate($("#to").value, false)}</h3>${$("#list").innerHTML}</div>`);
  });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
