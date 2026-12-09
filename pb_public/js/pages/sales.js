// Sell View and Sell Item View
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pagedTable, pager, dialog, toast, label, PAY_METHODS, VAT_TYPES } from "../ui.js";
import { printSale } from "../print.js";
import { branches, branchSelect, branchName } from "../branch.js";

function rangeBar(extra = "") {
  const today = ymd();
  return `<div class="toolbar">
    <label>ตั้งแต่<input type="date" id="from" value="${today}"></label>
    <label>ถึง<input type="date" id="to" value="${today}"></label>
    <label class="grow">ค้นหา<input id="qq" placeholder="เลขที่บิล / ลูกค้า"></label>${extra}
    <button id="go" class="p">แสดง</button></div>`;
}

export async function render(app) {
  const blist = await branches();
  const bsel = await branchSelect("สาขา", "b", undefined, { withAll: "ViewOtherBranchSell", any: "ViewOtherBranchSell", attrs: 'id="br"' });
  app.innerHTML = `<h2>รายการขาย</h2>${rangeBar(bsel + `<label>สถานะ<select id="st"><option value="active">ปกติ</option><option value="void">ยกเลิก</option><option value="quote">ใบเสนอราคา (ยังไม่เปิดบิล)</option><option value="quote_used">ใบเสนอราคา (เปิดบิลแล้ว)</option><option value="">ทั้งหมด</option></select></label>`)}
    <div class="stats" id="stats"></div><div id="list"></div>`;
  // Sell > Quotation View opens this list on quotations
  const stq = new URLSearchParams(location.hash.split("?")[1] || "").get("status");
  if (stq && $(`#st option[value="${stq}"]`)) $("#st").value = stq;
  let page = 1;
  const load = async () => {
    const parts = [`date >= ${q(utcStart($("#from").value))}`, `date < ${q(utcEnd($("#to").value))}`, `status != "replaced"`];
    const st = $("#st").value;
    if (st) parts.push(`status = ${q(st)}`);
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    const t = $("#qq").value.trim();
    if (t) parts.push(`(doc_no ~ ${q(t)} || customer_name ~ ${q(t)})`);
    const filter = parts.join(" && ");
    const r = await col("sales").list({ filter, sort: "-date", page, perPage: 100, expand: "user" });
    const all = await col("sales").all({ filter: filter + ' && status = "active"', fields: "total,vat_amt,profit,pay_method" });
    const sum = (k, f = () => true) => all.filter(f).reduce((a, x) => a + x[k], 0);
    $("#stats").innerHTML = `
      <div class="stat"><span>จำนวนบิล</span><b>${all.length}</b></div>
      <div class="stat"><span>ยอดขายรวม</span><b>${fm(sum("total"))}</b></div>
      <div class="stat"><span>เงินสด</span><b>${fm(sum("total", (x) => x.pay_method === "cash"))}</b></div>
      <div class="stat"><span>เงินเชื่อ</span><b>${fm(sum("total", (x) => x.pay_method === "credit"))}</b></div>
      <div class="stat"><span>VAT</span><b>${fm(sum("vat_amt"))}</b></div>
      ${auth.can("CanViewProfit") ? `<div class="stat"><span>กำไร</span><b>${fm(sum("profit"))}</b></div>` : ""}`;
    $("#list").innerHTML = table(
      ["วันที่", "เลขที่บิล", ...(blist.length > 1 ? ["สาขา"] : []), "ลูกค้า", "ชำระ", "VAT", "#รวม", ...(auth.can("CanViewProfit") ? ["#กำไร"] : []), "พนักงาน", "สถานะ"],
      r.items.map(
        (s) => `<tr class="click ${s.status === "void" ? "void" : ""}" data-id="${s.id}"><td>${thDate(s.date)}</td><td>${esc(s.doc_no)}${s.edit_count ? ` <span class="tag">แก้ไข ${s.edit_count}</span>` : ""}</td>${blist.length > 1 ? `<td>${esc(branchName(blist, s.branch))}</td>` : ""}<td>${esc(s.customer_name)}</td><td>${esc(label(PAY_METHODS, s.pay_method))}${s.pay_method === "credit" ? ` ${s.credit_days} วัน` : ""}</td><td>${esc(label(VAT_TYPES, s.vat_type))}</td><td class="n">${fm(s.total)}</td>${auth.can("CanViewProfit") ? `<td class="n">${fm(s.profit)}</td>` : ""}<td>${esc(s.expand?.user?.name || "")}</td><td>${s.status === "void" ? '<span class="tag void">ยกเลิก</span>' : s.status === "quote" ? '<span class="tag">ใบเสนอราคา</span>' : s.status === "quote_used" ? '<span class="tag">เสนอราคา: เปิดบิลแล้ว</span>' : s.doc_type === "sale_do" ? '<span class="tag">ใบส่งของ</span>' : ""}</td></tr>`
      )
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; return load(); }));
  };
  $("#go").addEventListener("click", () => { page = 1; load().catch((e) => toast(e.message, "err")); });
  $("#list").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) showSale(tr.dataset.id, load);
  });
  await load();
}

export async function showSale(id, reload) {
  const [s, items] = await Promise.all([col("sales").get(id, { expand: "user,customer,branch,ordered_from" }), col("sale_items").all({ filter: `sale = ${q(id)}`, sort: "line" })]);
  const mgr = auth.can("CanViewCost");
  const buttons = [{ label: "ปิด", value: null }, { label: "พิมพ์ใบเสร็จ", value: "receipt" }, { label: "พิมพ์ A4", value: "invoice" }];
  if (auth.can("EditSell") && s.status === "active") buttons.push({ label: "แก้ไขบิล", value: "edit" });
  if (s.status === "quote") buttons.push({ label: "แก้ไขใบเสนอราคา", value: "edit" }, { label: "เปิดเป็นบิล", value: "bill", cls: "p" });
  if (auth.can(s.status === "quote" ? "CancelQuotation" : "CancelSell") && (s.status === "active" || s.status === "quote")) buttons.push({ label: s.status === "quote" ? "ยกเลิกใบเสนอราคา" : "ยกเลิกบิล", value: "void", cls: "d" });
  const v = await dialog({
    title: `บิล ${s.doc_no}${s.status === "void" ? " (ยกเลิก)" : ""}`,
    wide: true,
    body: `<div class="g3"><div>วันที่ <b>${thDate(s.date)}</b></div><div>ลูกค้า <b>${esc(s.customer_name)}</b></div><div>พนักงาน <b>${esc(s.expand?.user?.name || "")}</b></div>${s.expand?.branch ? `<div>ร้าน/สาขา <b>${esc(s.expand.branch.name)}</b></div>` : ""}${s.expand?.ordered_from ? `<div>รับออเดอร์จาก <b>${esc(s.expand.ordered_from.name)}</b></div>` : ""}
      <div>ชำระ <b>${esc(label(PAY_METHODS, s.pay_method))}</b></div><div>VAT <b>${esc(label(VAT_TYPES, s.vat_type))}</b></div><div>PO <b>${esc(s.po_no)}</b></div></div>
      ${table(["#", "รายการ", "#จำนวน", "หน่วย", "#ราคา", "#ลด %", "#จำนวนเงิน", ...(mgr ? ["#ทุน"] : [])], items.map((i) => `<tr><td>${i.line}</td><td>${esc(i.name)}${i.note ? ` <small class="mut">${esc(i.note)}</small>` : ""}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fq(i.disc_pct) : ""}</td><td class="n">${fm(i.amount)}</td>${mgr ? `<td class="n">${fm(i.cost)}</td>` : ""}</tr>`))}
      <div class="g3"><div>รวม <b>${fm(s.subtotal)}</b></div><div>ส่วนลด <b>${fm(s.discount_amt)}</b></div><div>ก่อน VAT <b>${fm(s.before_vat)}</b></div>
      <div>VAT <b>${fm(s.vat_amt)}</b></div><div>รวมทั้งสิ้น <b>${fm(s.total)}</b></div>${auth.can("CanViewProfit") ? `<div>กำไร <b>${fm(s.profit)}</b></div>` : ""}</div>
      ${s.comment ? `<p>หมายเหตุ: ${esc(s.comment)}</p>` : ""}${s.void_reason ? `<p class="low">เหตุผลที่ยกเลิก: ${esc(s.void_reason)}</p>` : ""}`,
    buttons,
  });
  if (v === "receipt" || v === "invoice") return printSale(id, v);
  if (v === "bill") {
    location.hash = `#/sell?quote=${id}`;
    return;
  }
  if (v === "edit") {
    location.hash = `#/sell?edit=${id}`;
    return;
  }
  if (v === "void") {
    const reason = await dialog({
      title: `ยกเลิกบิล ${s.doc_no}`,
      body: `<p>สินค้าจะถูกคืนเข้าสต็อก</p><label>เหตุผล<input name="reason" required autofocus></label>`,
      buttons: [{ label: "ไม่ยกเลิก", value: null }, { label: "ยืนยันยกเลิกบิล", value: "ok", cls: "d", submit: true }],
      onSubmit: async (dlg) => {
        await api(`/pos/sales/${id}/void`, { method: "POST", body: { reason: $("[name=reason]", dlg).value } });
        return "ok";
      },
    });
    if (reason) {
      toast("ยกเลิกบิลแล้ว");
      reload?.();
    }
  }
}

export async function renderItems(app) {
  app.innerHTML = `<h2>รายการขาย แยกตามสินค้า</h2>${rangeBar()}<div id="list"></div>`;
  const load = async () => {
    const parts = [`sale.date >= ${q(utcStart($("#from").value))}`, `sale.date < ${q(utcEnd($("#to").value))}`, `sale.status = "active"`];
    const t = $("#qq").value.trim();
    if (t) parts.push(`(name ~ ${q(t)} || sale.doc_no ~ ${q(t)} || sale.customer_name ~ ${q(t)})`);
    const items = await col("sale_items").all({ filter: parts.join(" && "), sort: "-created", expand: "sale" });
    const mgr = auth.can("CanViewCost");
    pagedTable(
      $("#list"),
      ["วันที่", "เลขที่บิล", "ลูกค้า", "สินค้า", "#จำนวน", "หน่วย", "#ราคา", "#จำนวนเงิน", ...(mgr ? ["#ทุน (ไม่รวม VAT)"] : [])],
      items.map((i) => `<tr class="click" data-id="${i.sale}"><td>${thDate(i.expand?.sale?.date)}</td><td>${esc(i.expand?.sale?.doc_no)}</td><td>${esc(i.expand?.sale?.customer_name)}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td>${mgr ? `<td class="n">${fm(i.cost)}</td>` : ""}</tr>`),
      undefined,
      `<p class="mut">${items.length} รายการ รวม ${fm(items.reduce((a, i) => a + i.amount, 0))} บาท</p>`
    );
  };
  $("#go").addEventListener("click", () => load().catch((e) => toast(e.message, "err")));
  $("#list").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) showSale(tr.dataset.id, load);
  });
  await load();
}
