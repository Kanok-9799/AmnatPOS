// Stock View, Stock Adjustment / Inventory Count, Stock Card
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pager, dialog, toast, select, debounce } from "../ui.js";
import { pickProduct } from "../pick.js";
import { branches, myBranch, branchSelect, branchName, stockByBranch } from "../branch.js";
import { imageUrl } from "../product-image.js";
import { editSellPrice } from "../sellprice.js";
import { getSettings, doPrint } from "../print.js";

const MOVE_TYPES = {
  opening: "ยอดยกมา", sale: "ขาย", sale_void: "ยกเลิกขาย", purchase: "ซื้อ", purchase_void: "ยกเลิกซื้อ",
  adjust: "ปรับปรุง", count: "ตรวจนับ", produce_in: "ผลิตได้", produce_out: "ใช้ผลิต", return_in: "รับคืน", return_out: "ส่งคืน",
  transfer_in: "รับโอน", transfer_out: "โอนออก",
  loan_out: "ให้ยืม", loan_in: "รับของยืม", loan_back_out: "คืนของยืม", loan_back_in: "รับคืนของยืม",
};

// ---------- Stock View (คลังสินค้า), laid out like SabuySoft ----------
const SRC = { purchase: "ซื้อ", import: "ยอดยกมา", opening: "ยอดยกมา", transfer: "รับโอน", loan: "ยืม", return: "รับคืน", adjust: "ปรับปรุง", produce: "ผลิต" };
export async function render(app) {
  app.className = "full";
  const mgr = auth.can("StockAdjustment") || auth.can("InventoryCount");
  const list = await branches();
  const mine = await myBranch();
  const [groups, brands] = await Promise.all([col("product_groups").all({ sort: "name" }).catch(() => []), col("brands").all({ sort: "name" }).catch(() => [])]);
  const opt = (l, none) => `<option value="">${none}</option>` + l.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
  const bsel = await branchSelect("Branch Name (ชื่อสาขา)", "b", undefined, { withAll: "ViewOtherBranchStock", any: "ViewOtherBranchStock", attrs: 'id="br"' });
  app.innerHTML = `<div class="sview ss">
    <div class="vtabs"><button type="button" data-t="1" class="on">Condition 1</button><button type="button" data-t="2">Condition 2</button></div>
    <div class="spane" data-p="1"><label>Product Name (ชื่อสินค้า)<input id="f_name" autofocus></label><label>Product Code<input id="f_code"></label><label>Barcode หลัก<input id="f_bc"></label>
      <label>Product Group (กลุ่มสินค้า)<select id="f_grp">${opt(groups, "- ไม่ระบุกลุ่มสินค้า -")}</select></label><label>Brand (ยี่ห้อสินค้า)<select id="f_brand">${opt(brands, "- ไม่ระบุยี่ห้อสินค้า -")}</select></label>${bsel}</div>
    <div class="spane" data-p="2" hidden><label>แสดงสินค้า<select id="f_show"><option value="">ทั้งหมด</option><option value="has">มีของ (มากกว่า 0)</option><option value="zero">เป็น 0</option><option value="neg">ติดลบ</option><option value="low">ต่ำกว่าจุดสั่งซื้อ</option></select></label>
      <label>เรียงตาม<select id="f_sort"><option value="grp">กลุ่มสินค้า, ชื่อสินค้า</option><option value="name">ชื่อสินค้า</option><option value="code">รหัสสินค้า</option><option value="qty">จำนวน</option><option value="branch">สาขา</option></select></label></div>
    <div class="vcap"><span>Stock Detail (รายการสินค้าในคลังสินค้า) <label class="chk"><input type="checkbox" id="c_exp"> Expand Group (ขยายกลุ่ม)</label></span><span id="cnt">0 รายการ</span></div>
    <div class="gwrap"><div class="vgrid" id="grid"></div><div id="pg"></div></div>
    <div class="vbtns"><span class="spl"></span>
      <button type="button" id="b_price" class="ic"><i>✎</i> Edit Sell Price (แก้ราคาขาย)</button>
      <button type="button" id="b_print" class="ic">🖶 Print (พิมพ์)</button>
      <button type="button" class="ybtn" disabled title="ยังไม่เปิดใช้">🖶 Print Barcode Product</button>
      <button type="button" id="b_group" class="cbtn">Group View (ดูในกลุ่มสินค้า)</button>
      ${mgr ? `<button type="button" id="b_adj" class="ic" title="ตรวจนับ / ปรับปรุงจำนวน สินค้าที่เลือก (ดับเบิลคลิกแถวก็ได้)">± ตรวจนับ / ปรับปรุง</button>` : ""}
      <button type="button" id="b_card" class="ic">Stock Card</button>
      <span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="sbottom">
      <div class="sleft"><div class="spic" id="pic"></div><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
      <div class="sright"><div class="vcap"><span>More Detail (รายละเอียดเพิ่มเติม)</span><span id="mcnt">0 รายการ</span></div><div class="vgrid" id="more"></div></div>
    </div>
  </div>`;
  document.querySelectorAll(".sview .vtabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".sview .vtabs button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".sview .spane").forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
  }));
  let page = 1;
  let data = null;
  let sel = null; // { id, branch }
  const qs = () => {
    const u = new URLSearchParams({ branch: $("#br").value, name: $("#f_name").value.trim(), code: $("#f_code").value.trim(), barcode: $("#f_bc").value.trim(), group: $("#f_grp").value, brand: $("#f_brand").value, show: $("#f_show").value, sort: $("#f_sort").value, page });
    return u.toString();
  };
  // 125 ชิ้น with กล่อง = 12: "10 กล่อง 5 ชิ้น"
  const allUnits = (x) => {
    const us = data.units[x.id] || [];
    if (!us.length || !x.qty) return "";
    let left = Math.abs(x.qty);
    const parts = [];
    for (const u of us) {
      const n = Math.floor(left / u.factor + 1e-9);
      if (n) { parts.push(`${fq(n)} ${u.name}`); left = Math.round((left - n * u.factor) * 10000) / 10000; }
    }
    if (left) parts.push(`${fq(left)} ${x.unit}`);
    return (x.qty < 0 ? "-" : "") + parts.join(" ");
  };
  function draw() {
    const c = data.showCost;
    const heads = ["สาขา", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวน", "หน่วยเล็กที่สุด", "จำนวน (ทุกหน่วย)", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3",
      ...(c ? ["#ทุนเฉลี่ยก่อน VAT", "#รวมทุนก่อน VAT", "#%VAT เฉลี่ย", "#ทุนเฉลี่ยหลัง VAT", "#รวมทุนหลัง VAT"] : []), "#มูลค่า (คิดจาก ราคาขาย 1)", ...(c ? ["#ประมาณกำไร (ราคาขาย 1)"] : [])];
    const row = (x) => `<tr data-id="${x.id}" data-b="${x.branch}" class="click ${sel && sel.id === x.id && sel.branch === x.branch ? "sel" : ""}"><td>${esc(x.bname)}</td><td class="n">${x.pn || ""}</td><td>${esc(x.code)}</td><td>${esc(x.barcode)}</td><td>${esc(x.name)}</td>
      <td class="n ${x.qty < 0 ? "neg" : ""}">${fm(x.qty)}</td><td>${esc(x.unit)}</td><td>${esc(allUnits(x))}</td><td class="n pk">${fm(x.p1)}</td><td class="n pk">${fm(x.p2)}</td><td class="n pk">${fm(x.p3)}</td>
      ${c ? `<td class="n gr">${fm(x.avg, 4)}</td><td class="n">${fm(x.cost)}</td><td class="n">${fm(x.vat)}</td><td class="n gr">${fm(x.after, 4)}</td><td class="n">${fm(x.cost_vat)}</td>` : ""}<td class="n or">${fm(x.value)}</td>${c ? `<td class="n pu">${fm(x.profit)}</td>` : ""}</tr>`;
    const span = heads.length;
    let body = "";
    if ($("#c_exp").checked) {
      const gsum = Object.fromEntries(data.groups.map((g) => [g.grp, g]));
      let last = null;
      for (const x of data.items) {
        if (x.grp !== last) {
          last = x.grp;
          const g = gsum[x.grp] || {};
          body += `<tr class="grp"><td colspan="${span}">กลุ่มสินค้า: <b>${esc(x.grp || "(ไม่ระบุกลุ่ม)")}</b> · ${g.n || 0} รายการ · มูลค่า ${fm(g.value)}${c ? ` · ทุนหลัง VAT ${fm(g.cost_vat)}` : ""}</td></tr>`;
        }
        body += row(x);
      }
    } else body = data.items.map(row).join("");
    const t = data.totals;
    const foot = `<tr class="tot"><td colspan="5"></td><td class="n">${fm(t.qty)}</td><td colspan="5"></td>${c ? `<td></td><td class="n">${fm(t.cost)}</td><td></td><td></td><td class="n">${fm(t.cost_vat)}</td>` : ""}<td class="n">${fm(t.value)}</td>${c ? `<td class="n">${fm(t.profit)}</td>` : ""}</tr>`;
    $("#grid").innerHTML = `<table><thead><tr>${heads.map((h) => (h.startsWith("#") ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join("")}</tr></thead><tbody>${body || `<tr><td colspan="${span}" class="mut">ไม่พบสินค้าตามเงื่อนไข</td></tr>`}</tbody><tfoot>${foot}</tfoot></table>`;
    const pg = pager(data.page, data.totalPages, (n) => { page = n; return load(); });
    $("#pg").replaceChildren(...(data.totalPages > 1 ? [pg] : []));
    $("#cnt").textContent = `${data.totalItems} รายการ`;
  }
  async function load() {
    data = await api("/pos/stock/view?" + qs());
    if (!data.items.some((x) => sel && x.id === sel.id && x.branch === sel.branch)) sel = data.items[0] ? { id: data.items[0].id, branch: data.items[0].branch } : null;
    draw();
    more();
  }
  async function more() {
    const x = sel && data.items.find((i) => i.id === sel.id && i.branch === sel.branch);
    $("#pic").innerHTML = x && x.image ? `<img src="${imageUrl({ id: x.id, image: x.image })}" alt="">` : `<span class="mut">${x ? "ไม่มีรูปสินค้า" : ""}</span>`;
    if (!x) { $("#more").innerHTML = ""; $("#mcnt").textContent = "0 รายการ"; return; }
    const lots = await api(`/pos/stock/lots?product=${encodeURIComponent(x.id)}&branch=${encodeURIComponent(x.branch)}`);
    const c = data.showCost;
    $("#mcnt").textContent = `${lots.length} รายการ`;
    $("#more").innerHTML = table(
      ["ประเภทบิล", "Bill ID", "เลขที่ใบกำกับ", "#จำนวน", ...(c ? ["#ทุน ก่อน Vat", "#%VAT", "#ทุน หลัง Vat"] : []), "สาขา", "วันที่สินค้าเข้าระบบ"],
      lots.map((l) => `<tr><td>${esc(SRC[l.source] || l.source)}</td><td>${esc(l.legacy ? String(l.legacy) : l.doc_no)}</td><td>${esc(l.sup_doc)}</td><td class="n">${fm(l.qty)}</td>${c ? `<td class="n">${fm(l.cost, 4)}</td><td class="n">${fm(l.vat)}</td><td class="n">${fm(l.after, 4)}</td>` : ""}<td>${esc(l.branch)}</td><td>${thDate(l.date, false)}</td></tr>`),
      "ไม่มีล็อตสินค้าคงเหลือ"
    );
  }
  const search = () => { page = 1; load().catch((err) => toast(err.message, "err")); };
  app.querySelector(".sview").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest(".spane")) { e.preventDefault(); search(); } });
  ["#f_grp", "#f_brand", "#br", "#f_show", "#f_sort"].forEach((id) => $(id).addEventListener("change", search));
  $("#c_exp").addEventListener("change", () => data && draw());
  $("#b_search").addEventListener("click", search);
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    sel = { id: tr.dataset.id, branch: tr.dataset.b };
    document.querySelectorAll("#grid tr[data-id]").forEach((r) => r.classList.toggle("sel", r === tr));
    more();
  });
  const need = () => (sel ? true : (toast("เลือกสินค้าก่อน", "err"), false));
  const adjust = async () => {
    if (!need()) return;
    if (!mgr) return toast("ไม่มีสิทธิ์ตรวจนับ / ปรับปรุงสต็อก", "err");
    const p = await col("products").get(sel.id);
    const sb = (await stockByBranch([p.id]))[p.id] || {};
    const v = await dialog({
      title: p.name,
      body: `<p>คงเหลือในระบบ ${list.map((b) => `${esc(b.name)} <b>${fq(sb[b.id] || 0)}</b>`).join(" · ")} ${esc(p.unit)}</p>
        ${await branchSelect("สาขาที่ตรวจนับ / ปรับปรุง", "branch", sel.branch || mine?.id, { attrs: 'id="ab"' })}
        ${select("ทำรายการ", "mode", [["set", "ตรวจนับ: ใส่จำนวนที่นับได้จริง"], ["delta", "ปรับปรุง: เพิ่ม (+) หรือลด (-) จำนวน"]], "set", 'id="mode"')}
        <label>จำนวน (${esc(p.unit)})<input id="aq" type="number" step="any" required autofocus></label>
        <label>หมายเหตุ<input id="an" placeholder="เช่น ของเสีย, นับสต็อกสิ้นเดือน"></label>`,
      buttons: [{ label: "ปิด", value: null }, { label: "บันทึก", value: "ok", cls: "p", submit: true }],
      async onSubmit(dlg) {
        // saved as a Stock Adjustment document, so it shows in Stock Adjustment View and can be edited or cancelled there
        const b = $("#ab", dlg).value;
        const before = sb[b] || 0;
        const qty = Number($("#aq", dlg).value) || 0;
        const delta = Math.round(($("#mode", dlg).value === "set" ? qty - before : qty) * 10000) / 10000;
        if (!delta) { toast("จำนวนเท่าเดิม ไม่ต้องปรับ"); return "ok"; }
        const r = await api("/pos/stock-adjust", { method: "POST", body: { branch: b, comment: $("#an", dlg).value, force: $("#mode", dlg).value === "set", lines: [{ product: p.id, unit: p.unit, delta, comment: $("#an", dlg).value }] } });
        toast(`${r.doc_no} ${branchName(list, b)}: ${fq(before)} → ${fq(before + delta)}`);
        return "ok";
      },
    });
    if (v === "ok") load();
  };
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) adjust(); });
  $("#b_adj")?.addEventListener("click", adjust);
  $("#b_card").addEventListener("click", () => need() && (location.hash = `#/moves?product=${sel.id}`));
  $("#b_price").addEventListener("click", async () => { if (need() && (await editSellPrice(sel.id))) load(); });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  $("#b_group").addEventListener("click", () => {
    if (!data) return;
    const c = data.showCost;
    dialog({
      title: "Group View (ดูในกลุ่มสินค้า)",
      wide: true,
      body: table(["กลุ่มสินค้า", "#รายการ", "#จำนวน", ...(c ? ["#รวมทุนก่อน VAT", "#รวมทุนหลัง VAT"] : []), "#มูลค่า (ราคาขาย 1)", ...(c ? ["#ประมาณกำไร"] : [])],
        data.groups.map((g) => `<tr><td>${esc(g.grp || "(ไม่ระบุกลุ่ม)")}</td><td class="n">${g.n}</td><td class="n">${fm(g.qty)}</td>${c ? `<td class="n">${fm(g.cost)}</td><td class="n">${fm(g.cost_vat)}</td>` : ""}<td class="n">${fm(g.value)}</td>${c ? `<td class="n">${fm(g.profit)}</td>` : ""}</tr>`)),
    });
  });
  $("#b_print").addEventListener("click", async () => {
    const all = [];
    for (let p = 1; ; p++) {
      const r = await api("/pos/stock/view?" + qs().replace(/page=\d+/, "page=" + p));
      all.push(...r.items);
      if (p >= r.totalPages || p >= 50) break;
    }
    const c = data.showCost;
    const st = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>รายงานสินค้าคงเหลือ ${esc($("#br").selectedOptions[0]?.text || "")} ณ ${thDate(new Date().toISOString())}</h3>
      ${table(["รหัสสินค้า", "ชื่อสินค้า", "#จำนวน", "หน่วย", ...(c ? ["#ทุนเฉลี่ยก่อน VAT", "#รวมทุนก่อน VAT"] : []), "#ราคาขาย 1", "#มูลค่า"], all.map((x) => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td class="n">${fm(x.qty)}</td><td>${esc(x.unit)}</td>${c ? `<td class="n">${fm(x.avg, 2)}</td><td class="n">${fm(x.cost)}</td>` : ""}<td class="n">${fm(x.p1)}</td><td class="n">${fm(x.value)}</td></tr>`))}
      <p style="text-align:right">${all.length} รายการ${c ? ` · รวมทุนก่อน VAT ${fm(data.totals.cost)}` : ""} · มูลค่า ${fm(data.totals.value)}</p></div>`);
  });
  await load();
  $("#f_name").focus();
}

// ---------- transfer between branches ----------
export async function renderTransfer(app) {
  const list = await branches();
  const mine = await myBranch();
  if (list.length < 2) {
    app.innerHTML = `<h2>โอนสินค้าระหว่างสาขา</h2><p>ต้องมีอย่างน้อย 2 สาขาก่อน ${auth.can("EditBranch") ? '<a href="#/branches">เพิ่มสาขา</a>' : "(ให้ผู้ดูแลเพิ่มสาขา)"}</p>`;
    return;
  }
  const lines = [];
  app.innerHTML = `<h2>โอนสินค้าระหว่างสาขา</h2><div class="toolbar">
    ${await branchSelect("จากสาขา", "from", mine?.id, { attrs: 'id="from"' })}
    ${await branchSelect("ไปสาขา", "to", list.find((b) => b.id !== mine?.id)?.id, { any: true, attrs: 'id="to"' })}
    <label class="grow">หมายเหตุ<input id="note" placeholder="เช่น ส่งของไปหน้าร้าน 2"></label></div>
    <div class="toolbar"><button id="add" class="auto">+ เพิ่มสินค้า (F3)</button><span class="grow"></span><button id="save" class="p auto">บันทึกโอน</button></div>
    <div id="lines"></div><h3>การโอนล่าสุด</h3><div id="hist"></div>`;
  const draw = async () => {
    const from = $("#from").value;
    const sb = await stockByBranch(lines.map((l) => l.product.id));
    $("#lines").innerHTML = table(
      ["รหัส", "สินค้า", "#คงเหลือต้นทาง", "#จำนวนโอน", "หน่วย", ""],
      lines.map((l, i) => `<tr><td>${esc(l.product.code)}</td><td>${esc(l.product.name)}</td><td class="n">${fq(sb[l.product.id]?.[from] || 0)}</td><td class="n"><input type="number" step="any" min="0" data-i="${i}" value="${l.qty}" style="width:90px"></td><td>${esc(l.product.unit)}</td><td><button class="auto" data-del="${i}">ลบ</button></td></tr>`),
      "กด + เพิ่มสินค้า เพื่อเลือกสินค้าที่จะโอน"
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
  const hist = async () => {
    const rows = await col("stock_moves").list({ filter: `type = "transfer_out"`, sort: "-created", perPage: 200, expand: "product,branch,user" });
    const docs = new Map();
    for (const m of rows.items) {
      const d = docs.get(m.doc_no) || { doc_no: m.doc_no, created: m.created, from: m.expand?.branch?.name || "", user: m.expand?.user?.name || "", note: m.note, items: new Map() };
      const nm = m.expand?.product?.name || "";
      d.items.set(nm, (d.items.get(nm) || 0) - m.qty);
      docs.set(m.doc_no, d);
    }
    const ins = await col("stock_moves").list({ filter: [...docs.keys()].slice(0, 30).map((d) => `(type = "transfer_in" && doc_no = ${q(d)})`).join(" || ") || "id = ''", perPage: 200, fields: "doc_no,branch" });
    const to = Object.fromEntries(ins.items.map((m) => [m.doc_no, branchName(list, m.branch)]));
    $("#hist").innerHTML = table(
      ["วันที่", "เลขที่", "จาก", "ไป", "สินค้า", "ผู้ทำ", "หมายเหตุ"],
      [...docs.values()].slice(0, 30).map((d) => `<tr><td>${thDate(d.created)}</td><td>${esc(d.doc_no)}</td><td>${esc(d.from)}</td><td>${esc(to[d.doc_no] || "")}</td><td>${[...d.items].map(([n, qn]) => `${esc(n)} × ${fq(qn)}`).join("<br>")}</td><td>${esc(d.user)}</td><td>${esc(d.note)}</td></tr>`),
      "ยังไม่มีการโอน"
    );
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
  const onKey = (e) => {
    if (!document.body.contains($("#add"))) return document.removeEventListener("keydown", onKey);
    if (e.key === "F3") { e.preventDefault(); add(); }
  };
  document.addEventListener("keydown", onKey);
  $("#save").addEventListener("click", async () => {
    const use = lines.filter((l) => l.qty > 0);
    if (!use.length) return toast("ยังไม่มีสินค้าที่จะโอน", "err");
    if ($("#from").value === $("#to").value) return toast("สาขาต้นทางและปลายทางต้องไม่ซ้ำกัน", "err");
    try {
      const r = await api("/pos/stock/transfer", { method: "POST", body: { from_branch: $("#from").value, to_branch: $("#to").value, note: $("#note").value, lines: use.map((l) => ({ product: l.product.id, qty: l.qty })) } });
      toast(`บันทึกโอน ${r.doc_no} แล้ว`);
      lines.length = 0;
      $("#note").value = "";
      draw();
      hist();
    } catch (err) {
      toast(err.message, "err");
    }
  });
  draw();
  hist();
}

// ---------- Report Stock Card (รายงานความเคลื่อนไหวของสินค้าและวัตถุดิบ), like SabuySoft ----------
export async function renderMoves(app) {
  const pid = new URLSearchParams(location.hash.split("?")[1] || "").get("product");
  app.className = "full";
  const list = await branches();
  const here = await myBranch();
  const other = auth.can("ViewOtherBranchReport");
  const groups = await col("product_groups").all({ sort: "name", fields: "id,name" }).catch(() => []);
  const first = new Date();
  first.setMonth(first.getMonth() - 1);
  app.innerHTML = `<div class="scard ss">
    <div class="scl">
      <div class="vpane scf"><label>Product Status<select id="f_st"><option value="1">ดูเฉพาะที่ใช้อยู่</option><option value="0">ดูเฉพาะที่ไม่ใช้แล้ว</option><option value="">ดูทั้งที่ใช้อยู่และไม่ได้ใช้แล้ว</option></select></label>
        <label>Product Group (กลุ่มสินค้า)<select id="f_g"><option value="">ไม่ระบุกลุ่มสินค้า</option>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
        <div class="row2"><label>Product ID<input id="f_id" type="number" min="0"></label><label class="grow">Product Name (ชื่อสินค้า)<input id="f_n"></label></div></div>
      <div class="vcap"><span>Product (รายการสินค้า) <span class="mut">คลิกเลือก · Ctrl+คลิก เลือกหลายตัว</span></span><span id="pcnt">0 รายการ</span></div>
      <div class="vgrid" id="pgrid"></div>
      <div class="scb"><button type="button" id="b_sp" class="ic">🔍 <u>S</u>earch Product (ค้นหาสินค้า)</button></div>
    </div>
    <div class="scr">
      <div class="vpane scf"><label>Branch Name (ชื่อสาขา)<select id="f_br">${list.filter((b) => other || b.id === here?.id).map((b) => `<option value="${b.id}" ${b.id === here?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
        <div class="row2"><label>Start Date (วันที่เริ่มต้นค้นหา)<input type="date" id="from" value="${ymd(first)}"></label><label>End Date (วันที่สิ้นสุดการค้นหา)<input type="date" id="to" value="${ymd()}"></label></div></div>
      <div class="vcap"><span>Stock Report (รายงานการเคลื่อนไหวของสินค้า)</span><span id="cnt">0 รายการ</span></div>
      <div class="vgrid" id="grid"></div>
      <div class="scb"><button type="button" id="b_print">🖨 <u>P</u>rint (พิมพ์)</button><span class="sp"></span><button type="button" id="b_sr" class="ic">🔍 Search Stock <u>R</u>eport (ค้นหา)</button></div>
      <div class="scb"><span class="sp"></span><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div>
    </div></div>`;
  let pidShown = false, prods = [], ppage = 1, chosen = new Set(pid ? [pid] : []), lines = [], page = 1;
  const PER = 100;
  const paintProducts = () => {
    const pages = Math.max(1, Math.ceil(prods.length / PER));
    const part = prods.slice((ppage - 1) * PER, ppage * PER);
    $("#pcnt").textContent = `${prods.length} รายการ`;
    $("#pgrid").innerHTML = table(["Name (ชื่อสินค้า)", "#PN", "กลุ่มสินค้า", "Status"],
      part.map((p) => `<tr data-id="${p.id}" class="${chosen.has(p.id) ? "sel" : ""}"><td>${esc(p.name)}</td><td class="n">${p.legacy_pn || ""}</td><td>${esc(p.expand?.group?.name || "")}</td><td>${p.active ? "ใช้อยู่" : "ไม่ใช้แล้ว"}</td></tr>`), "ไม่พบสินค้า");
    $("#pgrid").appendChild(pager(ppage, pages, (n) => { ppage = n; paintProducts(); }));
  };
  const loadProducts = async () => {
    const parts = [];
    if ($("#f_st").value) parts.push(`active = ${$("#f_st").value === "1"}`);
    if ($("#f_g").value) parts.push(`group = ${q($("#f_g").value)}`);
    if ($("#f_id").value) parts.push(`legacy_pn = ${Number($("#f_id").value)}`);
    const n = $("#f_n").value.trim();
    if (n) parts.push(`(name ~ ${q(n)} || code ~ ${q(n)} || barcode = ${q(n)})`);
    // opened from the Stock page with ?product=: show just that product first
    const only = pid && !pidShown;
    pidShown = true;
    prods = await col("products").all({ filter: only ? `id = ${q(pid)}` : parts.join(" && "), sort: "name", fields: "id,name,legacy_pn,active,group,expand.group.name", expand: "group" });
    ppage = 1;
    paintProducts();
  };
  $("#pgrid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    if (!(e.ctrlKey || e.metaKey)) { chosen.clear(); $("#pgrid").querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel")); }
    if (chosen.has(tr.dataset.id)) { chosen.delete(tr.dataset.id); tr.classList.remove("sel"); } else { chosen.add(tr.dataset.id); tr.classList.add("sel"); }
  });
  $("#pgrid").addEventListener("dblclick", () => loadMoves().catch((err) => toast(err.message, "err")));
  const paint = () => {
    const pages = Math.max(1, Math.ceil(lines.length / PER));
    const part = lines.slice((page - 1) * PER, page * PER);
    let lastP = null;
    const body = [];
    for (const l of part) {
      if (l.product !== lastP) { lastP = l.product; body.push(`<tr class="grp"><td colspan="8">▸ Name (ชื่อสินค้า): <b>${esc(l.name)}</b> &nbsp; ID: ${l.pn || ""}</td></tr>`); }
      body.push(`<tr><td class="n">${l.line}</td><td>${thDate(l.created)}</td><td>${esc(l.type)}</td><td>${esc(l.doc_no)}</td><td>${esc(l.tax_no || "")}</td><td class="n">${l.qty > 0 ? fq(l.qty) : `<span class="mut">0</span>`}</td><td class="n">${l.qty < 0 ? fq(-l.qty) : `<span class="mut">0</span>`}</td><td class="n ${l.balance < 0 ? "low" : ""}">${fq(l.balance)}</td></tr>`);
    }
    $("#cnt").textContent = `${lines.length} รายการ`;
    $("#grid").innerHTML = table(["#Line", "วันที่", "ประเภทบิล", "Doc No.", "เลขที่ใบกำกับ", "#จำนวนเข้า", "#จำนวนออก", "#คงเหลือ"], body, "เลือกสินค้าทางซ้าย แล้วกด Search Stock Report");
    $("#grid").appendChild(pager(page, pages, (n) => { page = n; paint(); }));
  };
  async function loadMoves() {
    const ids = [...new Set([...chosen, ...[...$("#pgrid").querySelectorAll("tr.csel[data-id]")].map((t) => t.dataset.id)])];
    if (!ids.length) return toast("เลือกสินค้าในตาราง Product ก่อน", "err");
    if (ids.length > 300) return toast("เลือกได้ครั้งละไม่เกิน 300 สินค้า", "err");
    const info = new Map(prods.map((p) => [p.id, p]));
    const moves = [];
    for (let i = 0; i < ids.length; i += 40) {
      const part = ids.slice(i, i + 40);
      const filter = `branch = ${q($("#f_br").value)} && created >= ${q(utcStart($("#from").value))} && created < ${q(utcEnd($("#to").value))} && (${part.map((x) => `product = ${q(x)}`).join(" || ")})`;
      moves.push(...(await col("stock_moves").all({ filter, sort: "created", fields: "product,type,qty,balance_after,doc_no,ref_id,created" })));
    }
    // one line per document: a sale taken from several lots is several moves
    const byP = new Map();
    for (const m of moves) {
      const arr = byP.get(m.product) || [];
      const prev = arr[arr.length - 1];
      if (prev && m.ref_id && prev.ref_id === m.ref_id && prev.rawType === m.type) { prev.qty += m.qty; prev.balance = m.balance_after; }
      else arr.push({ product: m.product, rawType: m.type, type: MOVE_TYPES[m.type] || m.type, qty: m.qty, balance: m.balance_after, doc_no: m.doc_no, ref_id: m.ref_id, created: m.created });
      byP.set(m.product, arr);
    }
    lines = [];
    for (const id of ids) {
      const p = info.get(id) || (await col("products").get(id).catch(() => null)) || { name: id };
      (byP.get(id) || []).forEach((l, k) => lines.push({ ...l, line: k + 1, name: p.name, pn: p.legacy_pn }));
    }
    page = 1;
    paint();
  }
  const goP = () => loadProducts().catch((err) => toast(err.message, "err"));
  $("#b_sp").addEventListener("click", goP);
  ["#f_st", "#f_g"].forEach((x) => $(x).addEventListener("change", goP));
  ["#f_id", "#f_n"].forEach((x) => $(x).addEventListener("keydown", (e) => e.key === "Enter" && goP()));
  $("#b_sr").addEventListener("click", () => loadMoves().catch((err) => toast(err.message, "err")));
  $("#b_print").addEventListener("click", () => {
    if (!lines.length) return toast("ยังไม่มีรายงาน กด Search Stock Report ก่อน", "err");
    const w = window.open("", "_blank");
    w.document.write(`<html><head><meta charset="utf-8"><title>Report Stock Card</title><style>body{font:12px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:2px 4px}.n{text-align:right}.grp td{background:#eee;font-weight:700}</style></head><body><h3>รายงานความเคลื่อนไหวของสินค้า · ${esc(branchName(list, $("#f_br").value))} · ${thDate($("#from").value, false)} - ${thDate($("#to").value, false)}</h3>${$("#grid table").outerHTML.replace(/<tr class="sel"/g, "<tr")}</body></html>`);
    w.document.close();
    w.print();
  });
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  await loadProducts();
  if (pid) await loadMoves();
}
