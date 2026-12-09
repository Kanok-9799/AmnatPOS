// Borrowing goods between shops / branches (ยืมสินค้า): list, new loan, return, settle
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, table, pager, dialog, toast, field, select } from "../ui.js";
import { pickProduct } from "../pick.js";
import { branches, myBranch, branchSelect, branchName, stockByBranch } from "../branch.js";

const r4 = (x) => Math.round((Number(x) + Number.EPSILON) * 10000) / 10000;
const openOf = (it) => r4(it.qty - it.qty_returned - it.qty_settled);

export async function render(app) {
  const list = await branches();
  const mine = await myBranch();
  if (list.length < 2) {
    app.innerHTML = `<h2>ยืมสินค้าข้ามร้าน/สาขา</h2><p>ต้องมีอย่างน้อย 2 ร้าน/สาขาก่อน ${auth.can("EditBranch") ? '<a href="#/branches">เพิ่มสาขา</a>' : "(ให้ผู้ดูแลเพิ่มสาขา)"}</p>`;
    return;
  }
  app.innerHTML = `<h2>ยืมสินค้าข้ามร้าน/สาขา</h2><div class="toolbar">
    ${select("สถานะ", "st", [["open", "ค้างคืน"], ["closed", "ปิดแล้ว"], ["", "ทั้งหมด"]], "open", 'id="st"')}
    ${await branchSelect("ร้าน/สาขา (ให้ยืมหรือยืม)", "b", undefined, { withAll: "ViewOtherBranchStock", any: true, attrs: 'id="br"' })}
    <span class="grow"></span><button id="new" class="p auto">+ ให้ยืมสินค้า</button></div>
    <p class="mut">ให้ยืม = ย้ายของจากร้านเราไปอีกร้าน (ตัดสต็อกร้านเรา เพิ่มสต็อกร้านที่ยืม) เมื่อคืนของ ร้านที่ยืมกด "คืนของ" ส่วนที่ไม่คืน ผู้จัดการ "ปิดยอด" พร้อมหมายเหตุ เช่น เลขที่บิลที่ออกให้</p>
    <div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const parts = [];
    if ($("#st").value) parts.push(`status = ${q($("#st").value)}`);
    const br = $("#br").value;
    if (br) parts.push(`(from_branch = ${q(br)} || to_branch = ${q(br)})`);
    const r = await col("loans").list({ filter: parts.join(" && "), sort: "-date", page, perPage: 100, expand: "user" });
    const today = new Date().toISOString();
    $("#list").innerHTML = table(
      ["วันที่", "เลขที่", "ร้านที่ให้ยืม", "ร้านที่ยืม", "ผู้มายืม", "ครบกำหนดคืน", "#ทุนที่ยังค้าง", "ผู้ทำ", "สถานะ"],
      r.items.map(
        (l) => `<tr class="click" data-id="${l.id}"><td>${thDate(l.date)}</td><td>${esc(l.doc_no)}</td><td>${esc(branchName(list, l.from_branch))}</td><td>${esc(branchName(list, l.to_branch))}</td><td>${esc(l.borrower_name)}</td><td class="${l.status === "open" && l.due_date && l.due_date < today ? "low" : ""}">${l.due_date ? thDate(l.due_date, false) : ""}</td><td class="n">${fm(l.cost_open)}</td><td>${esc(l.expand?.user?.name || "")}</td><td>${l.status === "open" ? '<span class="tag">ค้างคืน</span>' : "ปิดแล้ว"}</td></tr>`
      ),
      "ไม่มีใบยืม"
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; return load(); }));
  };
  $("#st").addEventListener("change", () => { page = 1; load(); });
  $("#br").addEventListener("change", () => { page = 1; load(); });
  $("#new").addEventListener("click", () => (location.hash = "#/loan-new"));
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr && (await showLoan(tr.dataset.id, list))) load();
  });
  await load();
}

async function showLoan(id, list) {
  const [l, items] = await Promise.all([col("loans").get(id, { expand: "user" }), col("loan_items").all({ filter: `loan = ${q(id)}` })]);
  const isOpen = l.status === "open";
  const mine = await myBranch();
  const canReturn = isOpen && auth.can("StockLoan") && (auth.isAdmin || mine?.id === l.to_branch);
  const buttons = [{ label: "ปิด", value: null }];
  if (isOpen && auth.can("StockLoanSettle")) buttons.push({ label: "ปิดยอดส่วนที่ไม่คืน", value: "settle", cls: "d" });
  if (canReturn) buttons.push({ label: "บันทึกคืนของ", value: "ok", cls: "p", submit: true });
  const v = await dialog({
    title: `ใบยืม ${l.doc_no}${isOpen ? "" : " (ปิดแล้ว)"}`,
    wide: true,
    body: `<div class="g3"><div>วันที่ <b>${thDate(l.date)}</b></div><div>จาก <b>${esc(branchName(list, l.from_branch))}</b> ไป <b>${esc(branchName(list, l.to_branch))}</b></div><div>ผู้มายืม <b>${esc(l.borrower_name || "-")}</b></div></div>
      ${l.note ? `<p class="mut" style="white-space:pre-line">${esc(l.note)}</p>` : ""}
      ${table(
        ["สินค้า", "#ยืม", "#คืนแล้ว", "#ปิดยอด", "#ค้าง", "หน่วย", "#ทุน/หน่วย", ...(canReturn ? ["#คืนครั้งนี้"] : [])],
        items.map((it) => `<tr><td>${esc(it.name)}</td><td class="n">${fq(it.qty)}</td><td class="n">${fq(it.qty_returned)}</td><td class="n">${fq(it.qty_settled)}</td><td class="n ${openOf(it) > 0 ? "low" : ""}">${fq(openOf(it))}</td><td>${esc(it.unit)}</td><td class="n">${fm(it.unit_cost, 4)}</td>${canReturn ? `<td class="n">${openOf(it) > 0 ? `<input type="number" step="any" min="0" max="${openOf(it)}" data-item="${it.id}" style="width:90px">` : ""}</td>` : ""}</tr>`)
      )}
      ${canReturn ? field("หมายเหตุการคืน", "rnote", "") : ""}`,
    buttons,
    async onSubmit(dlg) {
      const lines = [...dlg.querySelectorAll("input[data-item]")].map((i) => ({ item: i.dataset.item, qty: Number(i.value) || 0 })).filter((x) => x.qty > 0);
      if (!lines.length) { toast("ใส่จำนวนที่คืน", "err"); return false; }
      const r = await api(`/pos/loans/${l.id}/return`, { method: "POST", body: { lines, note: $("[name=rnote]", dlg).value } });
      toast(r.status === "closed" ? "คืนครบแล้ว ใบยืมปิดแล้ว" : `บันทึกคืนแล้ว ทุนที่ยังค้าง ${fm(r.cost_open)}`);
      return "ok";
    },
  });
  if (v === "settle") {
    const ok = await dialog({
      title: `ปิดยอดใบยืม ${l.doc_no}`,
      body: `<p>ของที่ยังไม่คืนจะถือว่าจบแล้ว สต็อกไม่เปลี่ยน (ของอยู่ที่ร้านที่ยืม)</p>${field("หมายเหตุ เช่น ออกบิลขายให้ร้านที่ยืม เลขที่ ...", "snote", "", "required autofocus")}`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ปิดยอด", value: true, cls: "d", submit: true }],
      async onSubmit(dlg) {
        await api(`/pos/loans/${l.id}/settle`, { method: "POST", body: { note: $("[name=snote]", dlg).value } });
        toast("ปิดยอดแล้ว");
      },
    });
    return !!ok;
  }
  return v === "ok";
}

export async function renderNew(app) {
  const list = await branches();
  const mine = await myBranch();
  const lines = [];
  app.innerHTML = `<h2>ให้ยืมสินค้า</h2><div class="toolbar">
    ${await branchSelect("ร้านที่ให้ยืม", "from", mine?.id, { attrs: 'id="from"' })}
    ${await branchSelect("ร้าน/สาขาที่ยืม", "to", list.find((b) => b.id !== mine?.id)?.id, { any: true, attrs: 'id="to"' })}
    <label>ผู้มายืม<input id="borrower" placeholder="ชื่อคนมารับของ"></label>
    <label>ครบกำหนดคืน<input id="due" type="date"></label>
    <label class="grow">หมายเหตุ<input id="note"></label></div>
    <div class="toolbar"><button id="back" class="auto">← รายการยืม</button><button id="add" class="auto">+ เพิ่มสินค้า (F3)</button><span class="grow"></span><button id="save" class="p auto">บันทึกให้ยืม</button></div>
    <div id="lines"></div>`;
  const draw = async () => {
    const from = $("#from").value;
    const sb = await stockByBranch(lines.map((l) => l.product.id));
    $("#lines").innerHTML = table(
      ["รหัส", "สินค้า", "#คงเหลือร้านที่ให้ยืม", "#จำนวน", "หน่วย", ""],
      lines.map((l, i) => `<tr><td>${esc(l.product.code)}</td><td>${esc(l.product.name)}</td><td class="n">${fq(sb[l.product.id]?.[from] || 0)}</td><td class="n"><input type="number" step="any" min="0" data-i="${i}" value="${l.qty}" style="width:90px"></td><td>${esc(l.product.unit)}</td><td><button class="auto" data-del="${i}">ลบ</button></td></tr>`),
      "กด + เพิ่มสินค้า เพื่อเลือกสินค้าที่จะให้ยืม"
    );
  };
  const add = async () => {
    const p = await pickProduct("");
    if (!p) return;
    const ex = lines.find((l) => l.product.id === p.id);
    if (ex) ex.qty += 1;
    else lines.push({ product: p, qty: 1 });
    draw();
  };
  $("#lines").addEventListener("input", (e) => {
    const i = e.target.dataset.i;
    if (i !== undefined) lines[i].qty = Number(e.target.value) || 0;
  });
  $("#lines").addEventListener("click", (e) => {
    const i = e.target.dataset.del;
    if (i !== undefined) { lines.splice(Number(i), 1); draw(); }
  });
  $("#from").addEventListener("change", draw);
  $("#add").addEventListener("click", add);
  $("#back").addEventListener("click", () => (location.hash = "#/loans"));
  const onKey = (e) => {
    if (!document.body.contains($("#add"))) return document.removeEventListener("keydown", onKey);
    if (e.key === "F3") { e.preventDefault(); add(); }
  };
  document.addEventListener("keydown", onKey);
  $("#save").addEventListener("click", async () => {
    const use = lines.filter((l) => l.qty > 0);
    if (!use.length) return toast("ยังไม่มีสินค้า", "err");
    if ($("#from").value === $("#to").value) return toast("ร้านที่ให้ยืมและร้านที่ยืมต้องไม่ซ้ำกัน", "err");
    try {
      const r = await api("/pos/loans", {
        method: "POST",
        body: { from_branch: $("#from").value, to_branch: $("#to").value, borrower_name: $("#borrower").value, due_date: $("#due").value ? $("#due").value + "T00:00:00+07:00" : "", note: $("#note").value, lines: use.map((l) => ({ product: l.product.id, qty: l.qty })) },
      });
      toast(`บันทึกใบยืม ${r.doc_no} แล้ว`);
      location.hash = "#/loans";
    } catch (err) {
      toast(err.message, "err");
    }
  });
  draw();
}
