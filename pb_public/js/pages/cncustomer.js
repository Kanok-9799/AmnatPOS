// Credit Note Customer (ลดหนี้, รับคืน [ลูกค้า]) and CN Customer View, laid out like SabuySoft.
// Without a sell bill picked (Sell Doc No.) it works like SabuySoft's no-refer version: any product, any price.
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, table, pager, dialog, confirmBox, toast, label, VAT_TYPES } from "../ui.js";
import { loadUnits, pickProduct, pickContact } from "../pick.js";
import { workBranch, branchSelect, branches, branchName } from "../branch.js";
import { getSettings, doPrint } from "../print.js";

export const CN_TYPES = [["return", "รับคืนสินค้า"], ["discount", "ลดราคาสินค้า (ไม่คืนของ)"], ["other", "อื่นๆ (ไม่คืนของ)"]];
export const RETURN_TYPES = [["deduct", "เก็บไว้ใช้หักหนี้กับใบขายที่ยังไม่ได้ชำระเงิน"], ["cash", "คืนเงินสด (หักจากลิ้นชัก)"], ["transfer", "คืนเงินโอน"]];
const VAT_KIND = [["exclude", "ราคาสินค้า ยังไม่รวมภาษี (แยกนอก)"], ["include", "ราคาสินค้า รวมภาษีแล้ว (รวมใน)"]];
const p2 = (x) => String(x).padStart(2, "0");
const localDay = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
async function negRetry(call) {
  try {
    return await call(false);
  } catch (err) {
    if (!/^NEGSTOCK/.test(err.message || "")) throw err;
    if (!(await confirmBox(`${err.message.replace(/^NEGSTOCK\s*/, "").replace(/\.$/, "")} บันทึกต่อไหม? (ตรวจนับแล้วปรับสต็อกภายหลังได้)`, "บันทึกต่อ"))) return null;
    return call(true);
  }
}

export async function render(app) {
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const editId = qs.get("edit");
  let editing = editId ? await col("customer_cns").get(editId, { expand: "customer,sale" }) : null;
  const noRef = () => !s.sale; // no sell bill picked: any product, any price (SabuySoft's no-refer)
  if (!auth.can("CNCustomer") && !editing) return (app.innerHTML = "<p>ไม่มีสิทธิ์ลดหนี้ลูกค้า</p>");
  app.className = "full";
  const settings = await getSettings();
  const rate = settings.vat_rate ?? 7;
  let s = { customer: null, sale: null, cn_type: "return", return_type: "deduct", tax: "none", vat_kind: "exclude", lines: [] };
  let billItems = []; // the sell bill's lines with how much is left to return
  let already = 0; // credit notes already made from this sell bill (before VAT)
  const cnBranch = editing ? editing.branch : (await workBranch())?.id || "";

  async function loadBill(sale) {
    s.sale = sale;
    s.customer = { id: sale.customer || "", name: sale.customer_name || "" };
    s.tax = sale.vat_type === "none" ? "none" : "vat";
    s.vat_kind = sale.vat_type === "include" ? "include" : "exclude";
    const [items, cns] = await Promise.all([
      col("sale_items").all({ filter: `sale = ${q(sale.id)} && kind = "product"`, sort: "line", expand: "product" }),
      col("customer_cns").all({ filter: `sale = ${q(sale.id)} && status = "active"${editing ? ` && id != ${q(editing.id)}` : ""}` }),
    ]);
    already = r2(cns.reduce((a, c) => a + c.diff, 0));
    const used = {};
    if (cns.length) {
      const cit = await col("customer_cn_items").all({ filter: cns.map((c) => `cn = ${q(c.id)}`).join(" || "), expand: "cn" });
      for (const it of cit) if (it.sale_item && it.expand?.cn?.cn_type === "return") used[it.sale_item] = (used[it.sale_item] || 0) + it.base_qty;
    }
    billItems = items.map((i) => ({ ...i, left: r2((i.base_qty - (used[i.id] || 0)) / (i.factor || 1)) }));
  }
  if (editing) {
    s.cn_type = editing.cn_type;
    s.return_type = editing.return_type;
    s.tax = editing.vat_type === "none" ? "none" : "vat";
    s.vat_kind = editing.vat_type === "include" ? "include" : "exclude";
    s.customer = { id: editing.customer || "", name: editing.customer_name || "" };
    if (editing.sale) await loadBill(await col("sales").get(editing.sale));
    const items = await col("customer_cn_items").all({ filter: `cn = ${q(editing.id)}`, sort: "line", expand: "product" });
    for (const it of items) {
      if (!it.expand?.product) continue;
      const units = await loadUnits(it.product);
      if (it.unit !== it.expand.product.unit && !units.some((u) => u.name === it.unit)) units.push({ name: it.unit, factor: it.factor || 1 });
      const bi = billItems.find((b) => b.id === it.sale_item);
      s.lines.push({ product: it.expand.product, units, unit: it.unit, qty: it.qty, price: it.price, sale_item: it.sale_item || "", left: bi ? bi.left : null, dec: !!it.expand.product.allow_decimal || it.qty % 1 !== 0 });
    }
  }
  const vatType = () => (s.tax === "none" ? "none" : s.vat_kind);

  app.innerHTML = `<div class="cns ccn ss">
    <div class="bhead">
      <div class="hrow">
        <button type="button" id="supBtn" class="supbtn" ${editing ? "disabled" : ""}>Customer</button>
        <div class="f w-sup"><label>ลูกค้า</label><input id="sup" placeholder="เงินสด / พิมพ์ชื่อลูกค้า" ${editing ? "disabled" : ""}></div>
        <div class="f w-bill"><label>Bill Number (เลขที่บิล)</label><input id="sdoc" value="${esc(editing?.bill_no || "")}" placeholder="เลขที่ใบลดหนี้ (ถ้ามี)"></div>
        <div class="f w-dt"><label>DateTime (วันที่เอกสาร)</label><input id="cdate" type="date" value="${localDay(editing?.date)}"></div>
        <div class="f w-ct"><label>CN Type (ประเภทใบลดหนี้)</label><select id="ctype">${CN_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <div class="f w-cm"><label>Comment (เหตุผลการลดหนี้)</label><input id="comment" value="${esc(editing?.comment || "")}"></div>
        <div class="f w-id"><label class="r">ID</label><input class="n" disabled value="${editing ? editing.legacy_id || 0 : 0}"></div>
      </div>
      <div class="hrow">
        <div class="f w-rt"><label>Return Type (วิธีคืนเงิน)</label><select id="rtype">${RETURN_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <div class="f w-bd"><label>Sell Doc No.</label><div class="pick"><input id="bdoc" class="n" readonly placeholder="เลือกบิลขาย"><button type="button" id="billBtn" ${editing ? "disabled" : ""}>…</button></div></div>
        <div class="f w-bi"><label>Sell Invoice No.</label><input id="binv" disabled></div>
        <div class="f w-bdt"><label>Sell DateTime (วันที่ขาย)</label><input id="bdate" disabled></div>
        <div class="f w-tax"><label>Tax (ภาษี)</label><select id="tax"><option value="none">ยกเว้นภาษี</option><option value="vat">คิดภาษี</option></select></div>
        <div class="f w-vt"><label>VAT Type (ลักษณะภาษี)</label><select id="vkind">${VAT_KIND.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <span class="sp"></span>
        <div class="f w-id"><label class="r">Doc No.</label><input class="n" disabled value="${editing ? esc(editing.doc_no) : 0}"></div>
      </div>
    </div>
    <div class="vcap"><span>Product (รายการสินค้า)<b id="norefTag"></b>${editing ? ` · <b>แก้ไข ${esc(editing.doc_no)}</b>` : ""}</span><span id="count">0 รายการ</span></div>
    <div class="lines"><table><thead><tr><th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode</th><th>ชื่อสินค้า</th><th class="n">จำนวนที่ใช้ได้</th><th>หน่วย</th><th class="n">จำนวน</th><th>หน่วย</th><th class="n">ราคา</th><th class="n">จำนวนเงิน</th><th>จำนวนสินค้าเป็นทศนิยมได้</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="cbtns"><button type="button" id="addBtn" class="ic"><i class="g">+</i> Add (เพิ่มสินค้า)</button><button type="button" id="editBtn" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="delBtn" class="ic"><i class="r">✕</i> Delete (ลบ)</button><span class="sp"></span><button type="button" id="refBtn" class="rbtn">Refresh Row</button></div>
    <div class="cbottom">
      <div class="cleft">
        <div class="hist"><span>จำนวนเงินที่เคยลดหนี้ จากใบขายใบนี้ไปแล้ว</span><span class="v" id="t_already">0.00</span><span>จำนวนเงินที่เหลือให้ลดหนี้ได้</span><span class="v" id="t_left">0.00</span></div>
        <div class="banner">ลดหนี้,รับคืน [ลูกค้า]</div>
        <div class="note">การทำลดหนี้ ลูกค้า แบบคืนเงินสด จะทำให้จำนวนเงินที่มีอยู่ในลิ้นชัก ถูกหักออกไป เท่ากับจำนวนเงินที่ลดหนี้</div>
      </div>
      <div class="cright">
        <div class="csum"><span>มูลค่าตามเอกสารเดิม</span><span class="v" id="t_orig">0.00</span><span>มูลค่าที่ถูกต้อง</span><span class="v" id="t_correct">0.00</span><span>ผลต่าง</span><span class="v" id="t_diff">0.00</span>
          <span>VAT <input id="t_rate" class="n pct" disabled> %</span><span class="v" id="t_vat">0.00</span><span class="grandlb">รวมทั้งสิ้น</span><div class="grand" id="t_total">0.00</div></div>
        <div class="btns"><button type="button" id="saveBtn" class="okbtn">💾 [F9] OK (Save)</button><button type="button" id="cancelBtn" class="cancelbtn">✕ Cancel</button></div>
      </div>
    </div>
  </div>`;
  const rowsEl = $("#rows");
  let sel = -1;
  const factorOf = (l) => (!l.unit || l.unit === l.product.unit ? 1 : l.units.find((u) => u.name === l.unit)?.factor || 1);
  function totals() {
    const sum = r2(s.lines.reduce((a, l) => a + r2((Number(l.qty) || 0) * (Number(l.price) || 0)), 0));
    let diff = sum, vat = 0, total = sum;
    if (vatType() === "exclude") { vat = r2((sum * rate) / 100); total = r2(sum + vat); }
    else if (vatType() === "include") { vat = r2((sum * rate) / (100 + rate)); diff = r2(sum - vat); }
    return { diff, vat, total };
  }
  function paint() {
    rowsEl.innerHTML = s.lines.map((l, i) => `<tr data-row="${i}" class="${i === sel ? "sel" : ""}"><td class="n">${i + 1}</td><td class="n">${l.product.legacy_pn || ""}</td><td>${esc(l.product.code || "")}</td><td>${esc(l.product.barcode || "")}</td><td class="nm">${esc(l.product.name)}</td>
      <td class="n">${l.left == null ? "" : fq(l.left)}</td><td>${l.left == null ? "" : esc(l.bunit || l.unit)}</td>
      <td class="n"><input type="number" step="${l.dec ? "any" : "1"}" min="0" data-f="qty" data-i="${i}" value="${l.qty}" style="width:80px"></td>
      <td><select data-f="unit" data-i="${i}" ${l.sale_item ? "disabled" : ""}>${[{ name: l.product.unit }, ...l.units].map((u) => `<option ${u.name === l.unit ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></td>
      <td class="n"><input type="number" step="any" min="0" data-f="price" data-i="${i}" value="${l.price}" style="width:96px"></td><td class="n amt">${fm(r2(l.qty * l.price))}</td>
      <td class="c"><input type="checkbox" data-f="dec" data-i="${i}" ${l.dec ? "checked" : ""}></td></tr>`).join("");
    const t = totals();
    const orig = s.sale ? s.sale.before_vat : 0;
    $("#count").textContent = `${s.lines.length} รายการ`;
    $("#t_already").textContent = fm(already);
    $("#t_left").textContent = fm(s.sale ? r2(orig - already) : 0);
    $("#t_orig").textContent = fm(orig);
    $("#t_correct").textContent = fm(s.sale ? r2(orig - already - t.diff) : 0);
    $("#t_diff").textContent = fm(t.diff);
    $("#t_rate").value = vatType() === "none" ? "0.00" : fm(rate);
    $("#t_vat").textContent = fm(t.vat);
    $("#t_total").textContent = fm(t.total);
  }
  function paintHeader() {
    $("#sup").value = s.customer?.name || "";
    $("#norefTag").textContent = noRef() ? " · ไม่อ้างอิงบิลขาย" : "";
    $("#tax").disabled = !noRef();
    $("#ctype").value = s.cn_type;
    $("#rtype").value = s.return_type;
    $("#tax").value = s.tax;
    $("#vkind").value = s.vat_kind;
    $("#vkind").disabled = !noRef() || s.tax === "none";
    {
      $("#bdoc").value = s.sale ? s.sale.doc_no : "";
      $("#binv").value = s.sale?.doc_no || "";
      $("#bdate").value = s.sale ? thDate(s.sale.date, false) : "";
    }
  }
  async function chooseBill() {
    let rows = [];
    const supF = s.customer?.id ? ` && customer = ${q(s.customer.id)}` : "";
    const find = async (t) => {
      const f = [`status = "active" && doc_type != "quote"${supF}`];
      if (t) f.push(`(doc_no ~ ${q(t)} || po_no ~ ${q(t)} || customer_name ~ ${q(t)})`);
      rows = (await col("sales").list({ filter: f.join(" && "), sort: "-date", perPage: 50 })).items;
      return table(["วันที่", "เลขที่", "PO", "ลูกค้า", "#ก่อน VAT", "#รวม"], rows.map((p, i) => `<tr class="click" data-k="${i}"><td>${thDate(p.date, false)}</td><td>${esc(p.doc_no)}</td><td>${esc(p.po_no)}</td><td>${esc(p.customer_name)}</td><td class="n">${fm(p.before_vat)}</td><td class="n">${fm(p.total)}</td></tr>`), "ไม่พบบิลขาย");
    };
    let picked = null;
    await dialog({
      title: "เลือกบิลขายที่จะลดหนี้ / รับคืนสินค้า",
      wide: true,
      body: `<label>ค้นหา (เลขที่บิล / PO / ชื่อลูกค้า)<input id="bq" autocomplete="off"></label><div id="bl">${await find("")}</div>`,
      onOpen(dlg) {
        let tm;
        $("#bq", dlg).addEventListener("input", (e) => { clearTimeout(tm); tm = setTimeout(async () => ($("#bl", dlg).innerHTML = await find(e.target.value.trim())), 300); });
        $("#bl", dlg).addEventListener("click", (e) => {
          const tr = e.target.closest("tr[data-k]");
          if (!tr) return;
          picked = rows[+tr.dataset.k];
          dlg.querySelector(".dlg-btns button").click();
        });
      },
    });
    if (!picked) return;
    await loadBill(picked);
    s.lines = [];
    paintHeader();
    paint();
  }
  async function add() {
    if (noRef()) {
      if (!s.customer?.name && !$("#sup").value.trim()) return toast("เลือก Customer หรือพิมพ์ชื่อลูกค้าก่อน", "err");
      const p = await pickProduct("", { showCost: true });
      if (!p) return;
      s.lines.push({ product: p, units: await loadUnits(p.id), unit: p.unit, qty: 1, price: r2(p.price1 || 0), sale_item: "", left: null, dec: !!p.allow_decimal });
      sel = s.lines.length - 1;
      return paint();
    }
    if (!s.sale) return toast("เลือกบิลขาย (Sell Doc No.) ก่อน", "err");
    const free = billItems.filter((b) => !s.lines.some((l) => l.sale_item === b.id));
    let picked = null;
    await dialog({
      title: `รายการในบิลขาย ${s.sale.doc_no}`,
      wide: true,
      body: `<p class="mut">กดแถวเพื่อเพิ่ม หรือกด "เพิ่มทั้งหมด"</p>${table(["ลำดับ", "ชื่อสินค้า", "#จำนวนขาย", "#รับคืนได้อีก", "หน่วย", "#ราคาหลังลด"], free.map((b, i) => `<tr class="click" data-k="${i}"><td>${b.line}</td><td>${esc(b.name)}</td><td class="n">${fq(b.qty)}</td><td class="n">${fq(b.left)}</td><td>${esc(b.unit)}</td><td class="n">${fm(b.price)}</td></tr>`), "เพิ่มครบทุกรายการแล้ว")}`,
      buttons: [{ label: "ปิด", value: null }, { label: "เพิ่มทั้งหมด", value: "all", cls: "p" }],
      onOpen(dlg) {
        dlg.querySelector(".dlg-body").addEventListener("click", (e) => {
          const tr = e.target.closest("tr[data-k]");
          if (!tr) return;
          picked = [free[+tr.dataset.k]];
          dlg.querySelector(".dlg-btns button").click();
        });
      },
    }).then((v) => { if (v === "all") picked = free; });
    if (!picked) return;
    for (const b of picked) {
      if (!b.expand?.product) continue;
      const units = await loadUnits(b.product);
      if (b.unit !== b.expand.product.unit && !units.some((u) => u.name === b.unit)) units.push({ name: b.unit, factor: b.factor || 1 });
      s.lines.push({ product: b.expand.product, units, unit: b.unit, bunit: b.unit, qty: s.cn_type === "return" ? b.left : b.qty, price: b.price, sale_item: b.id, left: b.left, dec: !!b.expand.product.allow_decimal || b.qty % 1 !== 0 });
    }
    sel = s.lines.length - 1;
    paint();
  }
  rowsEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (!tr) return;
    sel = +tr.dataset.row;
    rowsEl.querySelectorAll("tr").forEach((r) => r.classList.toggle("sel", r === tr));
  });
  rowsEl.addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    const l = s.lines[+i];
    const f = e.target.dataset.f;
    if (f === "dec") l.dec = e.target.checked;
    else if (f === "unit") { const o = factorOf(l); l.unit = e.target.value; l.price = r2((l.price / o) * factorOf(l)); }
    else {
      let v = Number(e.target.value) || 0;
      if (f === "qty" && l.left != null && s.cn_type === "return" && v > l.left) { v = l.left; toast(`คืนได้ไม่เกิน ${fq(l.left)} ${l.unit}`, "err"); }
      if (f === "qty" && !l.dec && v % 1 !== 0) { v = Math.round(v); toast('ติ๊ก "จำนวนสินค้าเป็นทศนิยมได้" ก่อนใส่เศษ', "err"); }
      l[f] = v;
    }
    setTimeout(paint); // never re-render inside the blur that fired this change
  });
  $("#addBtn").addEventListener("click", () => add().catch((err) => toast(err.message, "err")));
  $("#editBtn").addEventListener("click", () => (sel < 0 ? toast("เลือกรายการก่อน", "err") : rowsEl.querySelector(`[data-i="${sel}"][data-f=qty]`)?.select()));
  $("#delBtn").addEventListener("click", () => { if (sel < 0) return toast("เลือกรายการก่อน", "err"); s.lines.splice(sel, 1); sel = -1; paint(); });
  $("#refBtn").addEventListener("click", async () => { if (s.sale) { await loadBill(s.sale); for (const l of s.lines) { const b = billItems.find((x) => x.id === l.sale_item); if (b) l.left = b.left; } } paint(); });
  $("#supBtn").addEventListener("click", async () => {
    const c = await pickContact("customers", "เลือกลูกค้า");
    if (!c) return;
    s.customer = { id: c.id, name: c.name };
    if (s.sale && s.sale.customer !== c.id) { s.sale = null; s.lines = []; billItems = []; already = 0; }
    paintHeader();
    paint();
    if (!s.sale) chooseBill().catch((err) => toast(err.message, "err"));
  });
  $("#billBtn")?.addEventListener("click", () => chooseBill().catch((err) => toast(err.message, "err")));
  $("#bdoc")?.addEventListener("click", () => !editing && chooseBill().catch((err) => toast(err.message, "err")));
  $("#ctype").addEventListener("change", (e) => { s.cn_type = e.target.value; paint(); });
  $("#rtype").addEventListener("change", (e) => (s.return_type = e.target.value));
  $("#tax").addEventListener("change", (e) => { s.tax = e.target.value; paintHeader(); paint(); });
  $("#vkind").addEventListener("change", (e) => { s.vat_kind = e.target.value; paint(); });
  async function save() {
    const cname = s.customer?.name || $("#sup").value.trim();
    if (!cname) return toast("เลือก Customer หรือพิมพ์ชื่อลูกค้าก่อน", "err");
    if (!s.lines.length) return toast("ยังไม่มีรายการสินค้า", "err");
    const t = totals();
    if (!(await confirmBox(`บันทึกใบลดหนี้ ${cname} ยอด ${fm(t.total)} บาท (${label(CN_TYPES, s.cn_type)})?`, "บันทึก"))) return;
    const d = $("#cdate").value;
    const body = {
      replaces: editing?.id, branch: cnBranch, customer: s.customer?.id || "", customer_name: cname, sale: s.sale?.id || "", bill_no: $("#sdoc").value.trim(),
      date: d ? new Date(d + "T" + new Date().toTimeString().slice(0, 8)).toISOString() : undefined,
      cn_type: s.cn_type, return_type: s.return_type, vat_type: vatType(), comment: $("#comment").value,
      lines: s.lines.map((l) => ({ product: l.product.id, unit: l.unit, qty: Number(l.qty), price: Number(l.price) || 0, sale_item: l.sale_item || "" })),
    };
    const r = await negRetry((force) => api("/pos/cn-customer", { method: "POST", body: { ...body, force } }));
    if (!r) return;
    toast(`บันทึกใบลดหนี้ ${r.doc_no} ยอด ${fm(r.total)} แล้ว`, "ok");
    location.hash = `#/cn-customers?id=${r.id}`;
  }
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  $("#cancelBtn").addEventListener("click", async () => {
    if (editing) { location.hash = "#/cn-customers"; return; }
    if (s.lines.length && !(await confirmBox("ล้างใบลดหนี้นี้?", "ล้าง"))) return;
    s.lines = [];
    paint();
  });
  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F9") { e.preventDefault(); save().catch((err) => toast(err.message, "err")); }
  };
  document.addEventListener("keydown", onKey);
  paintHeader();
  paint();
  $("#sup").addEventListener("input", (e) => { if (s.customer?.id) s.customer = null; if (!s.sale) s.customer = { id: "", name: e.target.value.trim() }; });
  if (!editing) setTimeout(() => $("#supBtn").focus(), 0);
  return () => document.removeEventListener("keydown", onKey);
}

// ---------- CN Customer View (รายการ ลดหนี้, รับคืน [ลูกค้า]) ----------
export async function renderList(app) {
  if (!auth.can("CNCustomerDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการลดหนี้ลูกค้า</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch Name (ชื่อสาขา)", "b", undefined, { withAll: "ViewOtherBranchCNCustomer", any: "ViewOtherBranchCNCustomer", attrs: 'id="br"' });
  const today = ymd();
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  app.innerHTML = `<div class="bview cnv ccv ss">
    <div class="vpane wrap">
      <label>Customer Name (ชื่อลูกค้า)<input id="f_sup"></label><label>CN ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.<input id="f_doc"></label><label>Bill Number<input id="f_bill"></label><label>Product Code<input id="f_code"></label><label>Product Name<input id="f_prod"></label><label>Serial Number<input disabled></label>
      <label>Return Type (วิธีการคืนเงินให้ลูกค้า)<select id="f_rt"><option value="">- ไม่ระบุ วิธีการรับเงินคืน -</option>${RETURN_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
      <span class="br"></span>
      <label>Return Money Status<select id="f_rm"><option value="">- ไม่ระบุ -</option><option value="done">คืนเงินครบแล้ว</option><option value="left">ยังเหลือให้หักหนี้</option></select></label>
      <label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today}"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>${bsel}
      <label>Approve<select id="f_ap"><option value="">- ไม่ระบุ -</option><option value="1">อนุมัติแล้ว</option><option value="0">ยังไม่อนุมัติ</option></select></label>
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label>
    </div>
    <div class="vcap"><span>CN Customer (รายการ ลดหนี้, รับคืน [ลูกค้า])</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete (ยกเลิก)</button><button type="button" id="b_print" class="ic">🖶 Print (พิมพ์)</button><button type="button" id="b_report" class="bbtn">🖶 Print Report</button><button type="button" id="b_ap" class="apbtn" title="Approve">✔</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vtabs lo"><button type="button" data-l="item" class="on">Item (รายการในใบลดหนี้)</button><button type="button" data-l="use">Credit Use (ข้อมูลการใช้หักหนี้กับใบขาย)</button></div>
    <div class="vcap gbar"><span>Product (รายการสินค้า)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid lo gbox" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  if (selId) {
    const c = await col("customer_cns").get(selId).catch(() => null);
    if (c && localDay(c.date) < $("#from").value) $("#from").value = localDay(c.date);
  }
  let rows = [];
  let page = 1;
  let lowTab = "item";
  const filter = () => {
    const v = (id) => $(id).value.trim();
    const parts = [`date >= ${q(new Date(v("#from") + "T00:00:00").toISOString().replace("T", " "))}`, `date < ${q(new Date(new Date(v("#to") + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " "))}`];
    parts.push(v("#f_st") ? `status = ${q(v("#f_st"))}` : `status != "replaced"`);
    if (v("#f_sup")) parts.push(`customer_name ~ ${q(v("#f_sup"))}`);
    if (v("#f_code")) parts.push(`customer_cn_items_via_cn.product.code ?~ ${q(v("#f_code"))}`);
    if (v("#f_id")) parts.push(`legacy_id = ${Number(v("#f_id")) || 0}`);
    if (v("#f_doc")) parts.push(`doc_no ~ ${q(v("#f_doc"))}`);
    if (v("#f_bill")) parts.push(`bill_no ~ ${q(v("#f_bill"))}`);
    if (v("#f_prod")) parts.push(`customer_cn_items_via_cn.name ?~ ${q(v("#f_prod"))}`);
    if (v("#f_rt")) parts.push(`return_type = ${q(v("#f_rt"))}`);
    if (v("#f_rm") === "done") parts.push(`(return_type != "deduct" || used_amt >= total)`);
    if (v("#f_rm") === "left") parts.push(`return_type = "deduct" && used_amt < total`);
    if (v("#f_ap")) parts.push(`approved = ${v("#f_ap") === "1"}`);
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    return parts.join(" && ");
  };
  const leftOf = (c) => (c.return_type === "deduct" ? r2(c.total - c.used_amt) : 0);
  async function load() {
    const r = await col("customer_cns").list({ filter: filter(), sort: "-date", page, perPage: 100, expand: "sale" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(["Approve", "ไม่อ้างอิงใบขาย", "Branch (สาขา)", "CN ID", "Doc No.", "#Edit Count", "Customer Name (ชื่อลูกค้า)", "เลขที่ใบกำกับใบลดหนี้", "CNType", "#ราคาก่อน VAT", "#ราคาหลัง VAT", "Doc Date", "วิธีลดหนี้", "#จำนวนเงินที่คืนไปแล้ว", "#จำนวนเงินที่ยังสามารถใช้หักหนี้ได้", "คืนเงินครบแล้ว", "อ้างอิงบิลขาย", "Comment", "Status"],
      rows.map((c) => `<tr data-id="${c.id}" class="click ${c.id === selId ? "sel" : ""} ${c.status === "void" ? "void" : ""}"><td class="c">${c.approved ? "✔" : ""}</td><td class="c">${c.no_refer ? "✔" : ""}</td><td>${esc(branchName(blist, c.branch))}</td><td class="n">${c.legacy_id || ""}</td><td>${esc(c.doc_no)}</td><td class="n">${c.edit_count || 0}</td>
        <td>${esc(c.customer_name)}</td><td>${esc(c.bill_no)}</td><td>${esc(label(CN_TYPES, c.cn_type))}</td><td class="n">${fm(c.diff)}</td><td class="n">${fm(c.total)}</td><td>${thDate(c.date, false)}</td><td>${esc(label(RETURN_TYPES, c.return_type))}</td>
        <td class="n">${fm(c.return_type === "deduct" ? c.used_amt : c.refund_amt)}</td><td class="n">${fm(leftOf(c))}</td><td class="c">${leftOf(c) <= 0.005 ? "✔" : ""}</td><td>${esc(c.expand?.sale?.doc_no || "")}</td><td>${esc(c.comment)}</td><td>${c.status === "void" ? '<span class="tag void">ยกเลิก</span>' : ""}</td></tr>`),
      "ไม่พบใบลดหนี้ในช่วงนี้");
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
    if (!rows.some((c) => c.id === selId)) selId = rows[0]?.id || "";
    pick(selId);
  }
  async function pick(id) {
    selId = id;
    document.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    if (!id) { $("#items").innerHTML = ""; $("#icnt").textContent = "0 รายการ"; return; }
    if (lowTab === "use") {
      const uses = await col("customer_cn_uses").all({ filter: `cn = ${q(id)}`, sort: "created", expand: "sale,user" });
      $("#icnt").textContent = `${uses.length} รายการ`;
      $("#items").innerHTML = table(["วันที่ใช้", "บิลขาย", "PO", "#จำนวนเงินที่หัก", "ผู้ทำ", "สถานะ"], uses.map((u) => `<tr class="${u.void ? "void" : ""}"><td>${thDate(u.created)}</td><td>${esc(u.expand?.sale?.doc_no || "")}</td><td>${esc(u.expand?.sale?.po_no || "")}</td><td class="n">${fm(u.amount)}</td><td>${esc(u.expand?.user?.name || "")}</td><td>${u.void ? "ยกเลิกการรับเงินแล้ว" : ""}</td></tr>`), "ยังไม่ได้ใช้หักหนี้กับบิลขาย");
      return;
    }
    const items = await col("customer_cn_items").all({ filter: `cn = ${q(id)}`, sort: "line", expand: "product" });
    $("#icnt").textContent = `${items.length} รายการ`;
    $("#items").innerHTML = table(["ลำดับ", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคา", "#จำนวนเงิน"], items.map((i) => `<tr><td class="n">${i.line}</td><td class="n">${i.expand?.product?.legacy_pn || ""}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.expand?.product?.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td></tr>`), "ไม่มีรายการ");
  }
  $(".ccv .vtabs.lo").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-l]");
    if (!b) return;
    lowTab = b.dataset.l;
    document.querySelectorAll(".ccv .vtabs.lo button").forEach((x) => x.classList.toggle("on", x === b));
    pick(selId);
  });
  const cur = () => rows.find((c) => c.id === selId) || (toast("เลือกใบลดหนี้ก่อน", "err"), null);
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  $("#grid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-id]")) $("#b_edit").click(); });
  $("#b_edit").addEventListener("click", () => {
    const c = cur();
    if (!c) return;
    if (c.status !== "active") return toast("ใบลดหนี้นี้ถูกยกเลิกแล้ว", "err");
    if (!auth.can("EditCancelCNCustomer")) return toast("ไม่มีสิทธิ์แก้ไขใบลดหนี้ลูกค้า", "err");
    location.hash = `#/cn-customer?edit=${c.id}`;
  });
  $("#b_del").addEventListener("click", async () => {
    const c = cur();
    if (!c) return;
    if (c.status !== "active") return toast("ใบลดหนี้นี้ถูกยกเลิกไปแล้ว", "err");
    const ok = await dialog({
      title: `Delete (ยกเลิก) ใบลดหนี้ ${c.doc_no}`,
      body: `<p>${c.cn_type === "return" ? "สินค้าที่รับคืนจะออกจากสต็อก " : ""}${c.return_type === "cash" ? "เงินที่คืนลูกค้าจะกลับเข้าลิ้นชัก " : ""}ใบลดหนี้ยังเก็บไว้ในสถานะ "ยกเลิก"</p><label>เหตุผล<input name="reason" required autofocus></label>`,
      buttons: [{ label: "ไม่ยกเลิก", value: null }, { label: "ยืนยันยกเลิก", cls: "d", submit: true }],
      async onSubmit(dlg) {
        const r = await negRetry((force) => api(`/pos/cn-customer/${c.id}/void`, { method: "POST", body: { reason: $("[name=reason]", dlg).value, force } }));
        return r ? true : false;
      },
    });
    if (ok) { toast("ยกเลิกใบลดหนี้แล้ว"); load(); }
  });
  $("#b_ap").addEventListener("click", async () => {
    const c = cur();
    if (!c) return;
    try {
      const r = await api(`/pos/cn-customer/${c.id}/approve`, { method: "POST" });
      toast(r.approved ? `อนุมัติ ${c.doc_no} แล้ว` : `ยกเลิกอนุมัติ ${c.doc_no}`);
      load();
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_print").addEventListener("click", async () => {
    const c = cur();
    if (!c) return;
    const [items, st] = await Promise.all([col("customer_cn_items").all({ filter: `cn = ${q(c.id)}`, sort: "line", expand: "product" }), getSettings()]);
    doPrint(`<div class="inv"><div class="hdr"><img class="plogo" src="/img/logo.png" alt=""><div><h1>${esc(st.company_name || "")}</h1>${esc(branchName(blist, c.branch))}</div>
      <div style="text-align:right"><h2>ใบลดหนี้ / ใบรับคืนสินค้า</h2>เลขที่ ${esc(c.doc_no)}<br>วันที่ ${thDate(c.date, false)}${c.status === "void" ? "<br><b>ยกเลิก</b>" : ""}</div></div>
      <p>ลูกค้า: <b>${esc(c.customer_name)}</b><br>${c.expand?.sale ? `อ้างอิงบิลขาย ${esc(c.expand.sale.doc_no)} วันที่ ${thDate(c.expand.sale.date, false)} · ` : ""}${esc(label(CN_TYPES, c.cn_type))} · ${esc(label(RETURN_TYPES, c.return_type))}</p>
      ${table(["ลำดับ", "รหัสสินค้า", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคา", "#จำนวนเงิน"], items.map((i) => `<tr><td>${i.line}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td></tr>`))}
      <table class="kv" style="margin-left:auto">${c.sale ? `<tr><td>มูลค่าตามเอกสารเดิม</td><td class="n">${fm(c.orig_value)}</td></tr><tr><td>มูลค่าที่ถูกต้อง</td><td class="n">${fm(c.correct_value)}</td></tr>` : ""}<tr><td>ผลต่าง</td><td class="n">${fm(c.diff)}</td></tr><tr><td>VAT</td><td class="n">${fm(c.vat_amt)}</td></tr><tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${fm(c.total)}</b></td></tr></table>
      ${c.comment ? `<p>เหตุผล: ${esc(c.comment)}</p>` : ""}<p style="margin-top:40px">ผู้คืนสินค้า (ลูกค้า) ........................................ &nbsp; &nbsp; ผู้รับคืน ........................................</p></div>`);
  });
  $("#b_report").addEventListener("click", async () => {
    const all = await col("customer_cns").all({ filter: filter(), sort: "-date" });
    const st = await getSettings();
    const act = all.filter((c) => c.status === "active");
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>รายงานลดหนี้ / รับคืนสินค้า ลูกค้า ${thDate($("#from").value, false)} - ${thDate($("#to").value, false)}</h3>
      ${table(["วันที่", "เลขที่", "ลูกค้า", "ประเภท", "วิธีลดหนี้", "#ก่อน VAT", "#รวม", "สถานะ"], all.map((c) => `<tr><td>${thDate(c.date, false)}</td><td>${esc(c.doc_no)}</td><td>${esc(c.customer_name)}</td><td>${esc(label(CN_TYPES, c.cn_type))}</td><td>${esc(label(RETURN_TYPES, c.return_type))}</td><td class="n">${fm(c.diff)}</td><td class="n">${fm(c.total)}</td><td>${c.status === "void" ? "ยกเลิก" : ""}</td></tr>`))}
      <p style="text-align:right">${act.length} ใบ รวม ${fm(act.reduce((a, c) => a + c.total, 0))} บาท (ไม่รวมที่ยกเลิก)</p></div>`);
  });
  $("#b_search").addEventListener("click", () => { page = 1; load().catch((err) => toast(err.message, "err")); });
  app.querySelector(".vpane").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); page = 1; load(); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
