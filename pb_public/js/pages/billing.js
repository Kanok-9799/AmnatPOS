// Sell Billing Note (วางบิล) and Sell Billing Note View (รายการวางบิล), laid out like SabuySoft.
// A billing note lists a customer's unpaid sell bills, and their credit notes not used yet (as minus lines).
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, r2, thDate, ymd, table, pager, dialog, confirmBox, toast } from "../ui.js";
import { pickContact } from "../pick.js";
import { workBranch, branchSelect, branches, branchName } from "../branch.js";
import { getSettings, doPrint } from "../print.js";

const p2 = (x) => String(x).padStart(2, "0");
const localDay = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const KIND = { sale: "ใบขาย", cn: "ใบลดหนี้" };
const companyName = (blist, id, fallback) => (blist.find((b) => b.id === id)?.company_name || fallback || "").replace(/\s*\([^()]*\)\s*$/, "");

// how many active billing notes already hold each sale / credit note
async function billedCount(ids, exceptNote) {
  const out = {};
  for (let i = 0; i < ids.length; i += 40) {
    const part = ids.slice(i, i + 40);
    const f = `note.status = "active"${exceptNote ? ` && note != ${q(exceptNote)}` : ""} && (${part.map((id) => `sale = ${q(id)} || cn = ${q(id)}`).join(" || ")})`;
    const rows = await col("billing_note_items").all({ filter: f, fields: "sale,cn" });
    for (const r of rows) { const k = r.sale || r.cn; out[k] = (out[k] || 0) + 1; }
  }
  return out;
}

export async function render(app) {
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const editId = qs.get("edit");
  const editing = editId ? await col("billing_notes").get(editId, { expand: "customer" }) : null;
  if (!auth.can(editing ? "EditSellBillNote" : "SellBillNote")) return (app.innerHTML = `<p>ไม่มีสิทธิ์${editing ? "แก้ไขใบวางบิล" : "วางบิล"}</p>`);
  if (editing && editing.status !== "active") return (app.innerHTML = "<p>ใบวางบิลนี้ถูกยกเลิกหรือแก้ไขไปแล้ว</p>");
  app.className = "full";
  const [blist, settings] = await Promise.all([branches(), getSettings()]);
  const noteBranch = editing ? editing.branch : (await workBranch())?.id || "";
  let customer = editing?.expand?.customer || null;
  let lines = []; // { kind, rec, billed }
  let sel = -1;
  app.innerHTML = `<div class="cns ccn bn ss">
    <div class="bhead">
      <div class="hrow">
        <button type="button" id="custBtn" class="supbtn" ${editing ? "disabled" : ""}>Customer</button>
        <div class="f w-sup"><label>Customer (ลูกหนี้)</label><input id="cust" readonly placeholder="กดปุ่ม Customer เพื่อเลือกลูกค้า"></div>
        <div class="f w-bill"><label>Bill Number <span class="auto-chk"><input type="checkbox" id="autono" ${editing?.bill_no ? "" : "checked"}> Auto</span></label><input id="billno" value="${esc(editing?.bill_no || "")}" ${editing?.bill_no ? "" : "disabled"}></div>
        <div class="f w-dt"><label>Doc Date (วันที่เอกสาร)</label><input id="ddate" type="date" value="${localDay(editing?.date)}"></div>
        <div class="f w-ct"><label>Company (บริษัท)</label><select id="company"><option value="">- ใช้ข้อมูลสาขา -</option>${blist.map((b) => `<option value="${b.id}" ${editing?.company === b.id ? "selected" : ""}>${esc(companyName(blist, b.id, settings.company_name))} (${esc(b.name)})</option>`).join("")}</select></div>
        <div class="f w-cm"><label>Comment (หมายเหตุ)</label><input id="comment" value="${esc(editing?.comment || "")}"></div>
        <div class="f w-id"><label class="r">ID</label><input class="n" disabled value="${editing ? editing.legacy_id || 0 : 0}"></div>
        <div class="f w-id"><label class="r">Doc No.</label><input class="n" disabled value="${editing ? esc(editing.doc_no) : 0}"></div>
      </div>
    </div>
    <div class="vcap"><span>Sell Note (ใบขายที่ยังไม่ได้ชำระเงิน และ ใบลดหนี้ที่ยังไม่ได้ใช้)${editing ? ` · <b>แก้ไข ${esc(editing.doc_no)}</b>` : ""}</span><span id="count">0 รายการ</span></div>
    <div class="lines"><table><thead><tr><th>Item</th><th>ประเภท</th><th>Company</th><th>Bill ID</th><th>Doc No.</th><th>Invoice No.</th><th>เลขที่ PO</th><th>วันที่เอกสาร</th><th class="n">Credit</th><th>วันครบกำหนด</th><th class="n">จำนวนเงิน</th><th class="n">ยอดชำระแล้ว</th><th class="n">ยอดค้างชำระ</th><th class="n">เคยวางบิลไปแล้ว</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="cbtns"><button type="button" id="rmBtn" class="ic"><i class="r">✕</i> Remove From List (ลบออกจากรายการ)</button><span class="sp"></span><button type="button" id="searchBtn" class="ic">🔍 Search (ค้นหาบิลค้างชำระใหม่)</button></div>
    <div class="cbottom">
      <div class="cleft"><div class="bnsum" id="sumtext"></div><div class="banner">Sell Billing Note (วางบิล)</div></div>
      <div class="cright">
        <div class="csum"><span>ยอดใบขาย</span><span class="v" id="t_sale">0.00</span><span>ยอดใบลดหนี้</span><span class="v" id="t_cn">0.00</span><span>ชำระแล้ว</span><span class="v" id="t_paid">0.00</span><span class="grandlb">รวมยอดค้างชำระ</span><div class="grand" id="t_left">0.00</div></div>
        <div class="btns"><button type="button" id="saveBtn" class="okbtn">💾 [F9] OK (Save)</button><button type="button" id="closeBtn" class="cancelbtn">⏻ Close</button></div>
      </div>
    </div>
  </div>`;
  const rowsEl = $("#rows");
  const amt = (l) => (l.kind === "cn" ? -l.rec.total : l.rec.total);
  const paid = (l) => (l.kind === "cn" ? -(l.rec.used_amt || 0) : l.rec.paid ? l.rec.total : l.rec.paid_amt || 0);
  function paint() {
    rowsEl.innerHTML = lines.map((l, i) => {
      const r = l.rec;
      return `<tr data-row="${i}" class="${i === sel ? "sel" : ""} ${l.kind === "cn" ? "cnline" : ""}"><td class="n">${i + 1}</td><td>${KIND[l.kind]}</td><td>${esc(companyName(blist, r.branch, settings.company_name))}</td><td class="n">${r.legacy_id || ""}</td><td>${esc(r.doc_no)}</td>
        <td>${esc(l.kind === "cn" ? r.bill_no || "" : r.doc_type === "sale_iv" ? r.doc_no : "")}</td><td>${esc(r.po_no || "")}</td><td>${thDate(r.date, false)}</td><td class="n">${l.kind === "sale" ? r.credit_days || 0 : ""}</td><td>${r.due_date ? thDate(r.due_date, false) : ""}</td>
        <td class="n">${fm(amt(l))}</td><td class="n">${fm(paid(l))}</td><td class="n amt">${fm(r2(amt(l) - paid(l)))}</td><td class="n">${l.billed ? `${l.billed} ครั้ง` : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="14" class="mut">${customer ? "ไม่มีบิลค้างชำระของลูกค้านี้" : "เลือก Customer เพื่อแสดงบิลค้างชำระ"}</td></tr>`;
    const sales = lines.filter((l) => l.kind === "sale");
    const cns = lines.filter((l) => l.kind === "cn");
    const sum = (arr, f) => r2(arr.reduce((a, l) => a + f(l), 0));
    const left = sum(lines, (l) => amt(l) - paid(l));
    $("#count").textContent = `${lines.length} รายการ`;
    $("#t_sale").textContent = fm(sum(sales, amt));
    $("#t_cn").textContent = fm(sum(cns, amt));
    $("#t_paid").textContent = fm(sum(lines, paid));
    $("#t_left").textContent = fm(left);
    $("#sumtext").innerHTML = customer ? `ลูกค้า <b>${esc(customer.name)}</b> · ใบขาย ${sales.length} ใบ · ใบลดหนี้ ${cns.length} ใบ · รวมยอดค้างชำระ <b>${fm(left)}</b> บาท` : "";
    $("#cust").value = customer?.name || "";
  }
  async function loadOpen() {
    if (!customer) return;
    const [sales, cns] = await Promise.all([
      col("sales").all({ filter: `customer = ${q(customer.id)} && status = "active" && doc_type != "quote" && paid = false`, sort: "date" }),
      col("customer_cns").all({ filter: `customer = ${q(customer.id)} && status = "active" && return_type = "deduct"`, sort: "date" }),
    ]);
    const open = [...sales.map((rec) => ({ kind: "sale", rec })), ...cns.filter((c) => r2(c.total - (c.used_amt || 0)) > 0).map((rec) => ({ kind: "cn", rec }))];
    const cnt = await billedCount(open.map((l) => l.rec.id), editing?.id);
    for (const l of open) l.billed = cnt[l.rec.id] || 0;
    lines = open;
    sel = -1;
    paint();
  }
  if (editing) {
    const its = await col("billing_note_items").all({ filter: `note = ${q(editing.id)}`, sort: "line", expand: "sale,cn" });
    lines = its.filter((i) => i.expand?.sale || i.expand?.cn).map((i) => ({ kind: i.kind, rec: i.kind === "cn" ? i.expand.cn : i.expand.sale }));
    const cnt = await billedCount(lines.map((l) => l.rec.id), editing.id);
    for (const l of lines) l.billed = cnt[l.rec.id] || 0;
  }
  $("#custBtn").addEventListener("click", async () => {
    const c = await pickContact("customers", "เลือกลูกค้า (ลูกหนี้)");
    if (!c) return;
    customer = c;
    await loadOpen().catch((err) => toast(err.message, "err"));
  });
  $("#autono").addEventListener("change", (e) => { $("#billno").disabled = e.target.checked; if (!e.target.checked) $("#billno").focus(); });
  rowsEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (!tr) return;
    sel = +tr.dataset.row;
    rowsEl.querySelectorAll("tr").forEach((r) => r.classList.toggle("sel", r === tr));
  });
  $("#rmBtn").addEventListener("click", () => { if (sel < 0) return toast("เลือกรายการก่อน", "err"); lines.splice(sel, 1); sel = -1; paint(); });
  $("#searchBtn").addEventListener("click", async () => {
    if (!customer) return toast("เลือก Customer ก่อน", "err");
    if (lines.length && !(await confirmBox("ดึงบิลค้างชำระของลูกค้านี้ใหม่ทั้งหมด? (รายการที่ลบออกไปจะกลับมา)", "ดึงใหม่"))) return;
    loadOpen().catch((err) => toast(err.message, "err"));
  });
  async function save() {
    if (!customer) return toast("เลือก Customer (ลูกหนี้) ก่อน", "err");
    if (!lines.length) return toast("ไม่มีบิลที่จะวาง", "err");
    if (!(await confirmBox(`บันทึกใบวางบิล ${customer.name} ${lines.length} รายการ ยอดค้างชำระ ${$("#t_left").textContent} บาท?`, "บันทึก"))) return;
    const d = $("#ddate").value;
    const r = await api("/pos/billing-notes", {
      method: "POST",
      body: {
        replaces: editing?.id, branch: noteBranch, customer: customer.id, company: $("#company").value, bill_no: $("#autono").checked ? "" : $("#billno").value.trim(),
        date: d ? new Date(d + "T" + new Date().toTimeString().slice(0, 8)).toISOString() : undefined, comment: $("#comment").value,
        items: lines.map((l) => ({ kind: l.kind, id: l.rec.id })),
      },
    });
    toast(`บันทึกใบวางบิล ${r.doc_no} แล้ว`, "ok");
    location.hash = `#/billing-notes?id=${r.id}`;
  }
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  $("#closeBtn").addEventListener("click", () => (location.hash = editing ? "#/billing-notes" : "#/sell"));
  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F9") { e.preventDefault(); save().catch((err) => toast(err.message, "err")); }
  };
  document.addEventListener("keydown", onKey);
  paint();
  if (!editing) setTimeout(() => $("#custBtn").focus(), 0);
  return () => document.removeEventListener("keydown", onKey);
}

// A4 ใบวางบิล / ใบแจ้งหนี้
export async function printNote(id) {
  const [n, items, st, blist] = await Promise.all([col("billing_notes").get(id, { expand: "customer,branch" }), col("billing_note_items").all({ filter: `note = ${q(id)}`, sort: "line" }), getSettings(), branches()]);
  const c = n.expand?.customer || {};
  const b = blist.find((x) => x.id === (n.company || n.branch)) || n.expand?.branch || {};
  doPrint(`<div class="inv"><div class="hdr"><img class="plogo" src="/img/logo.png" alt=""><div><h1>${esc(b.company_name || st.company_name || "")}</h1>${esc(b.address || st.company_address || "")}<br>${b.tax_id || st.company_tax_id ? `เลขประจำตัวผู้เสียภาษี ${esc(b.tax_id || st.company_tax_id)}` : ""} ${esc(b.tel || st.company_tel || "")}</div>
    <div style="text-align:right"><h2>ใบวางบิล / ใบแจ้งหนี้</h2>เลขที่ ${esc(n.doc_no)}${n.bill_no ? `<br>Bill No. ${esc(n.bill_no)}` : ""}<br>วันที่ ${thDate(n.date, false)}${n.status === "void" ? "<br><b>ยกเลิก</b>" : ""}</div></div>
    <p>ลูกค้า: <b>${esc(n.customer_name)}</b> ${c.tax_id ? `เลขผู้เสียภาษี ${esc(c.tax_id)}` : ""}<br>${esc([c.address, c.sub_district, c.district, c.province, c.zipcode].filter(Boolean).join(" "))}</p>
    ${table(["ลำดับ", "ประเภท", "เลขที่เอกสาร", "เลขที่ PO", "วันที่", "ครบกำหนด", "#จำนวนเงิน", "#ชำระแล้ว", "#ค้างชำระ"], items.map((i) => `<tr><td>${i.line}</td><td>${KIND[i.kind] || ""}</td><td>${esc(i.doc_no)}</td><td>${esc(i.po_no || "")}</td><td>${thDate(i.date, false)}</td><td>${i.due_date ? thDate(i.due_date, false) : ""}</td><td class="n">${fm(i.amount)}</td><td class="n">${fm(i.paid)}</td><td class="n">${fm(i.left)}</td></tr>`))}
    <table class="kv" style="margin-left:auto"><tr><td><b>รวมยอดค้างชำระ</b></td><td class="n"><b>${fm(n.total_left)}</b></td></tr></table>
    ${n.comment ? `<p>หมายเหตุ: ${esc(n.comment)}</p>` : ""}
    <p style="margin-top:50px">ผู้วางบิล ........................................ &nbsp; &nbsp; ผู้รับวางบิล ........................................ &nbsp; วันที่นัดรับเงิน ....................</p></div>`);
}

// ---------- Sell Billing Note View (รายการวางบิล) ----------
export async function renderList(app) {
  if (!auth.can("SellBillNoteDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการวางบิล</p>");
  app.className = "full";
  const [blist, settings] = await Promise.all([branches(), getSettings()]);
  const bsel = await branchSelect("Branch (สาขา)", "b", undefined, { withAll: "ViewOtherBranchSell", any: "ViewOtherBranchSell", attrs: 'id="br"' });
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  const today = ymd();
  app.innerHTML = `<div class="bview cnv ccv bnv ss">
    <div class="vpane wrap">
      <label>Customer (ลูกค้า)<input id="f_cust"></label><label>ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.<input id="f_doc"></label><label>Bill Number<input id="f_bill"></label>
      ${bsel}<label>Company (บริษัท)<select id="f_co"><option value="">- ทั้งหมด -</option>${blist.map((b) => `<option value="${b.id}">${esc(companyName(blist, b.id, settings.company_name))} (${esc(b.name)})</option>`).join("")}</select></label>
      <span class="br"></span>
      <label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today.slice(0, 8)}01"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label>
    </div>
    <div class="vcap"><span>Sell Billing Note (รายการวางบิล)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete (ยกเลิก)</button><button type="button" id="b_print" class="gbtn">🖶 Print (พิมพ์)</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vtabs lo"><button type="button" class="on">More Detail (รายละเอียด)</button></div>
    <div class="vcap gbar"><span>Sell Note (ใบขาย / ใบลดหนี้ ในใบวางบิล)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid lo gbox" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  if (selId) {
    const n = await col("billing_notes").get(selId).catch(() => null);
    if (n && localDay(n.date) < $("#from").value) $("#from").value = localDay(n.date);
  }
  const filter = () => {
    const parts = [`date >= ${q(new Date($("#from").value + "T00:00:00").toISOString().replace("T", " "))}`, `date < ${q(new Date(new Date($("#to").value + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " "))}`, `status != "replaced"`];
    const v = (id) => $(id).value.trim();
    if (v("#f_cust")) parts.push(`customer_name ~ ${q(v("#f_cust"))}`);
    if (v("#f_id")) parts.push(`legacy_id = ${Number(v("#f_id")) || 0}`);
    if (v("#f_doc")) parts.push(`doc_no ~ ${q(v("#f_doc"))}`);
    if (v("#f_bill")) parts.push(`bill_no ~ ${q(v("#f_bill"))}`);
    if (v("#f_co")) parts.push(`company = ${q(v("#f_co"))}`);
    if (v("#f_st")) parts.push(`status = ${q(v("#f_st"))}`);
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    return parts.join(" && ");
  };
  let page = 1;
  let rows = [];
  async function load() {
    const r = await col("billing_notes").list({ filter: filter(), sort: "-date,id", page, perPage: 100, expand: "user,created_by" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(
      ["Branch (สาขา)", "Company (บริษัท)", "ID", "Doc No.", "Edit Count", "Customer (ลูกค้า)", "เลขที่บิล", "Doc Date (วันที่เอกสาร)", "#รวมยอดค้างชำระ", "Status", "Comment", "Create Officer", "Create Time", "Update Officer", "Update Time"],
      rows.map((n) => `<tr data-id="${n.id}" class="click ${n.id === selId ? "sel" : ""} ${n.status === "void" ? "void" : ""}"><td>${esc(branchName(blist, n.branch))}</td><td>${esc(companyName(blist, n.company || n.branch, settings.company_name))}</td><td class="n">${n.legacy_id || ""}</td><td>${esc(n.doc_no)}</td><td class="n">${n.edit_count || 0}</td>
        <td>${esc(n.customer_name)}</td><td>${esc(n.bill_no || "")}</td><td>${thDate(n.date, false)}</td><td class="n">${fm(n.total_left)}</td><td>${n.status === "void" ? '<span class="tag void">ยกเลิก</span>' : "ใช้อยู่"}</td><td>${esc(n.comment || "")}</td>
        <td>${esc(n.expand?.created_by?.name || n.expand?.user?.name || "")}</td><td>${thDate(n.first_at || n.created)}</td><td>${esc(n.expand?.user?.name || "")}</td><td>${thDate(n.updated)}</td></tr>`),
      "ไม่พบใบวางบิลในช่วงนี้"
    );
    $("#grid").appendChild(pager(r.page, r.totalPages, (x) => { page = x; return load(); }));
    if (!rows.some((n) => n.id === selId)) selId = rows[0]?.id || "";
    pick(selId);
  }
  async function pick(id) {
    selId = id;
    document.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    if (!id) { $("#items").innerHTML = ""; $("#icnt").textContent = "0 รายการ"; return; }
    const its = await col("billing_note_items").all({ filter: `note = ${q(id)}`, sort: "line", expand: "sale" });
    if (selId !== id) return;
    $("#icnt").textContent = `${its.length} รายการ`;
    $("#items").innerHTML = table(
      ["Item", "ประเภท", "Company", "Doc No.", "Invoice No.", "เลขที่ PO", "วันที่เอกสาร", "#Credit", "วันครบกำหนด", "#จำนวนเงิน", "#ยอดชำระแล้ว", "#ยอดค้างชำระ", "สถานะบิลตอนนี้"],
      its.map((i) => `<tr><td class="n">${i.line}</td><td>${KIND[i.kind] || ""}</td><td>${esc(companyName(blist, i.company, settings.company_name))}</td><td>${esc(i.doc_no)}</td><td>${esc(i.inv_no || "")}</td><td>${esc(i.po_no || "")}</td><td>${thDate(i.date, false)}</td><td class="n">${i.kind === "sale" ? i.credit_days || 0 : ""}</td><td>${i.due_date ? thDate(i.due_date, false) : ""}</td><td class="n">${fm(i.amount)}</td><td class="n">${fm(i.paid)}</td><td class="n">${fm(i.left)}</td><td>${i.expand?.sale ? (i.expand.sale.status !== "active" ? "ยกเลิก/แก้ไข" : i.expand.sale.paid ? "ชำระแล้ว" : "ค้างชำระ") : ""}</td></tr>`),
      "ไม่มีรายการ"
    );
  }
  const cur = () => { const n = rows.find((x) => x.id === selId); if (!n) toast("เลือกใบวางบิลก่อน", "err"); return n; };
  const run = (fn) => () => fn().catch((err) => toast(err.message, "err"));
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  const doEdit = () => {
    const n = cur();
    if (!n) return;
    if (n.status !== "active") return toast("ใบวางบิลนี้ถูกยกเลิกแล้ว", "err");
    if (!auth.can("EditSellBillNote")) return toast("ไม่มีสิทธิ์แก้ไขใบวางบิล", "err");
    location.hash = `#/billing-note?edit=${n.id}`;
  };
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) doEdit(); });
  $("#b_edit").addEventListener("click", doEdit);
  $("#b_del").addEventListener("click", run(async () => {
    const n = cur();
    if (!n) return;
    if (n.status !== "active") return toast("ใบวางบิลนี้ถูกยกเลิกไปแล้ว", "err");
    if (!(await confirmBox(`Delete: ยกเลิกใบวางบิล ${n.doc_no} ของ ${n.customer_name}? (บิลขายไม่เปลี่ยน)`, "ยกเลิกใบวางบิล"))) return;
    await api(`/pos/billing-notes/${n.id}/void`, { method: "POST" });
    toast("ยกเลิกใบวางบิลแล้ว");
    load();
  }));
  $("#b_print").addEventListener("click", run(async () => { const n = cur(); if (n) await printNote(n.id); }));
  const search = () => { page = 1; load().catch((err) => toast(err.message, "err")); };
  $("#b_search").addEventListener("click", search);
  app.querySelector(".vpane").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
