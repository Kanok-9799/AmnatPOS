// Buy (ซื้อสินค้า), Buy View (รายการซื้อสินค้า) and Buy Item View (รายการซื้อ แยกตามสินค้า), laid out like SabuySoft.
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, table, pagedTable, pager, dialog, confirmBox, toast, label, VAT_TYPES } from "../ui.js";
import { loadUnits, pickProduct, pickContact, findByCode } from "../pick.js";
import { branches, workBranch, branchSelect, branchName, branchQty } from "../branch.js";
import { getSettings, doPrint } from "../print.js";
import { sortableHeads } from "../paging.js";
import { editSellPrice as sellPriceDialog } from "../sellprice.js";

const DRAFT_KEY = "amnatpos.buy.draft";
const p2 = (x) => String(x).padStart(2, "0");
// ISO -> <input type="datetime-local"> value in local time
const localDT = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return isNaN(d) ? "" : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
const localMonth = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return isNaN(d) ? "" : `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
};
// Fixing a bill whose goods were partly sold can push the stock below zero: ask, then save anyway (force)
async function negRetry(call) {
  try {
    return await call(false);
  } catch (err) {
    if (!/^NEGSTOCK/.test(err.message || "")) throw err;
    const msg = err.message.replace(/^NEGSTOCK\s*/, "").replace(/\.$/, "");
    if (!(await confirmBox(`${msg}\nเพราะของจากบิลนี้ขายออกไปแล้วบางส่วน บันทึกต่อไหม? (ตรวจนับแล้วปรับสต็อกภายหลังได้)`, "บันทึกต่อ"))) return null;
    return call(true);
  }
}
const PAY_BUY = [["cash", "เงินสด"], ["transfer", "โอน"], ["cheque", "เช็ค"], ["card", "บัตร"]];
const VAT_KIND = [["exclude", "ราคาสินค้า ยังไม่รวมภาษี (แยกนอก)"], ["include", "ราคาสินค้า รวมภาษีแล้ว (รวมใน)"]];

// ---------------------------------------------------------------------------------------------------------
// Buy (ซื้อสินค้า)
// ---------------------------------------------------------------------------------------------------------
export async function render(app) {
  if (!auth.can("Buy")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ซื้อสินค้า</p>");
  app.className = "full";
  const settings = await getSettings();
  const rate = settings.vat_rate ?? 7;
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const editId = qs.get("edit") || qs.get("price");
  const priceOnly = !!qs.get("price") || (!!editId && !auth.can("EditBuy"));

  const blank = () => ({ supplier: null, supplier_doc_no: "", tax: "none", vat_kind: "exclude", credit_days: 0, comment: "", discount_pct: 0, discount_cash: 0, hidden_cost: 0, hidden_disc: 0, hidden_mode: "price", lines: [] });
  let s = blank();
  let editing = null;
  if (editId) {
    editing = await col("purchases").get(editId, { expand: "supplier" });
    if (editing.status !== "active") {
      toast("บิลนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้", "err");
      location.hash = "#/purchases";
      return;
    }
    const items = await col("purchase_items").all({ filter: `purchase = ${q(editId)}`, sort: "line", expand: "product" });
    s = Object.assign(blank(), {
      supplier: editing.expand?.supplier || null,
      supplier_doc_no: editing.supplier_doc_no,
      tax: editing.vat_type === "none" ? "none" : "vat",
      vat_kind: editing.vat_type === "include" ? "include" : "exclude",
      credit_days: editing.credit_days,
      comment: editing.comment,
      discount_pct: editing.discount_pct,
      discount_cash: r2(editing.discount_amt - (editing.subtotal * editing.discount_pct) / 100),
      hidden_cost: editing.hidden_cost || 0,
      hidden_disc: editing.hidden_disc || 0,
      hidden_mode: editing.hidden_mode || "price",
    });
    for (const it of items) {
      if (!it.expand?.product) continue;
      const units = await loadUnits(it.product);
      // a unit the product no longer has (old SabuySoft bill): keep it with the bill's own unit size
      if (it.unit !== it.expand.product.unit && !units.some((u) => u.name === it.unit)) units.push({ name: it.unit, factor: it.factor || 1 });
      s.lines.push({ product: it.expand.product, units, unit: it.unit, qty: it.qty, price: it.price_before_disc, disc_pct: it.disc_pct, dec: !!it.expand.product.allow_decimal || it.qty % 1 !== 0 });
    }
  } else {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (d && d.lines?.length) s = Object.assign(blank(), d);
    } catch {}
  }
  const vatType = () => (s.tax === "none" ? "none" : s.vat_kind);
  const saveDraft = () => !editing && localStorage.setItem(DRAFT_KEY, JSON.stringify(s));
  const buyBranch = editing ? editing.branch : (await workBranch())?.id || "";
  const canDate = auth.can("ChangeBuyDate");

  app.innerHTML = `<div class="sell buy ss">
    <div class="bhead">
      <div class="hrow">
        <button type="button" id="supBtn" class="supbtn" title="เลือกผู้จำหน่าย">Supplier</button>
        <div class="f w-sup"><label>ผู้จำหน่าย (เจ้าหนี้)</label><input id="sup" readonly placeholder="กด Supplier เพื่อเลือก"></div>
        <div class="f w-bill"><label>Bill Number (เลขที่บิล)</label><input id="sdoc"></div>
        <div class="f w-dt"><label>DateTime (วันที่)</label><input id="bdate" type="datetime-local" ${canDate ? "" : 'disabled title="ไม่มีสิทธิ์เปลี่ยนวันที่บิลซื้อ (Change Buy Date)"'}></div>
        <div class="f w-po"><label>จากใบสั่งซื้อ ID</label><input class="n" value="0" disabled title="ใบสั่งซื้อ (PO) ยังไม่เปิดใช้"></div>
        <div class="f w-tm"><label>เดือน/ปี ที่ยื่นภาษี</label><input id="taxm" type="month"></div>
        <span class="sp"></span>
        <div class="f w-id"><label class="r">ID</label><input id="rid" class="n" disabled value="${editing ? editing.legacy_id || 0 : 0}"></div>
      </div>
      <div class="hrow">
        <div class="f w-tax"><label>Tax (ภาษี)</label><select id="tax"><option value="none">ยกเว้นภาษี</option><option value="vat">คิดภาษี</option></select></div>
        <div class="f w-cr"><label>Credit (วัน)</label><input id="credit" class="n" type="number" min="0"></div>
        <div class="f w-vt"><label>VAT Type (ลักษณะภาษี)</label><select id="vkind">${VAT_KIND.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <div class="f w-cur"><label>Currency (สกุลเงิน)</label><select disabled><option>บาท</option></select></div>
        <div class="f w-ex"><label>Exchange Rate (อัตราแลกเปลี่ยน)</label><input class="n" value="1.0000000" disabled></div>
        <div class="f w-cm"><label>Comment (หมายเหตุ)</label><input id="comment"></div>
        <div class="f w-id"><label class="r">Doc No.</label><input id="rdoc" class="n" disabled value="${editing ? esc(editing.doc_no) : 0}"></div>
      </div>
    </div>
    <div class="scan">
      <span>Product (รายการสินค้า)</span>
      <b>[F2] Auto Input =&gt;</b>
      <input id="auto" class="auto" autocomplete="off" title="สแกนบาร์โค้ด หรือพิมพ์ชื่อ/รหัสสินค้า แล้ว Enter (พิมพ์ 5*รหัส = 5 ชิ้น)">
      <button type="button" id="qtyBtn" class="brown">x [F3]จำนวน</button>
      <input id="qty" class="qty n" type="number" step="any" value="1.00">
      <span class="count-sp"></span>
      <button type="button" id="plusBtn" class="pm">+</button>
      <button type="button" id="minusBtn" class="pm">-</button>
      <span class="count" id="count">0 รายการ</span>
    </div>
    <div class="lines"><table><thead><tr>
      <th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode</th><th>ชื่อสินค้า</th><th class="n">จำนวน</th><th>หน่วย</th>
      <th class="n">ราคาทุนก่อนลด</th><th class="n">ส่วนลด %</th><th class="n">ราคาทุนหลังลด</th><th class="n">จำนวนเงิน</th><th>จำนวนสินค้าเป็นทศนิยมได้</th>
    </tr></thead><tbody id="rows"></tbody></table></div>
    <div class="bottom">
      <div class="left">
        <div class="btnrow">
          <button type="button" id="addBtn" class="ic"><i class="g">+</i> Add (เพิ่มสินค้า)</button>
          <button type="button" id="codeBtn" class="ic"><i class="g">+</i> [F4] เพิ่มโดยใช้รหัสสินค้า</button>
          <button type="button" id="xlsBtn" class="ic"><i class="g">+</i> Add From Excel</button>
          <button type="button" class="ic" disabled title="ยังไม่เปิดใช้"><i class="g">+</i> Add From Mobile</button>
          <button type="button" class="ic" disabled title="ซื้อบริการยังไม่เปิดใช้"><i class="g">+</i> Add Service</button>
          <button type="button" id="editBtn" class="ic"><i>✎</i> Edit</button>
          <button type="button" id="delBtn" class="ic"><i class="r">✕</i> Delete</button>
        </div>
        <div class="btnrow">
          <button type="button" id="lastBuy" class="pinkbtn">Last Buy Price</button>
          <button type="button" id="sellPrice" class="ybtn">Edit Sell Price</button>
          <span class="box" id="units">0 Unit</span>
        </div>
        <div class="banner">${editing ? (priceOnly ? "EDIT PRICE (แก้ราคาซื้อ)" : "EDIT BUY (แก้ไขบิลซื้อ)") : "BUY (ซื้อสินค้า)"}</div>
      </div>
      <div class="right">
        <div class="sum bsum">
          <select id="hmode" class="hm"><option value="price">[F11]ต้นทุนแฝง(เฉลี่ยตามราคา)</option><option value="qty">[F11]ต้นทุนแฝง(เฉลี่ยตามจำนวน)</option></select><input id="hcost" class="n" type="number" step="any" min="0" title="ค่าขนส่ง ฯลฯ ที่ไม่อยู่ในบิล เฉลี่ยเข้าต้นทุนสินค้า">
          <span class="hm" id="hdlb">[F10]ส่วนลดแฝง(เฉลี่ยตามราคา)</span><input id="hdisc" class="n" type="number" step="any" min="0" title="ส่วนลดที่ไม่อยู่ในบิล เฉลี่ยลดต้นทุนสินค้า">
          <span class="k">จำนวนเงิน</span><span class="v" id="t_sub">0.00</span>
          <span class="k">9) ส่วนลด <input id="dpct" class="n pct" type="number" step="any" min="0" max="100"> %</span><span class="v" id="t_dpct">0.00</span>
          <span class="k">0) ส่วนลดเงินสด</span><input id="dcash" class="n" type="number" step="any" min="0">
          <span class="k">รวมเป็นเงิน</span><span class="v" id="t_bv">0.00</span>
          <span class="k">Z) VAT <input id="t_rate" class="n pct" disabled> %</span><span class="v" id="t_vat">0.00</span>
          <span class="grandlb">รวมทั้งสิ้น</span><div class="grand" id="t_total">0.00</div>
        </div>
      </div>
    </div>
    <div class="foot">
      <div class="status" id="status"></div>
      <button type="button" id="saveBtn" class="okbtn">💾 [F9] OK (Save)</button>
      <button type="button" id="cancelBtn" class="cancelbtn">✕ Cancel</button>
    </div>
  </div>`;

  const rowsEl = $("#rows");
  const autoEl = $("#auto");
  const qtyEl = $("#qty");
  const status = (t) => ($("#status").textContent = t);
  const factorOf = (l) => (!l.unit || l.unit === l.product.unit ? 1 : l.units.find((u) => u.name === l.unit)?.factor || 1);
  const lineCalc = (l) => {
    const price = (Number(l.price) || 0) * (1 - (Number(l.disc_pct) || 0) / 100);
    return { price, amount: r2((Number(l.qty) || 0) * price) };
  };
  // cost suggested for a new line: last cost (ex VAT, smallest unit) x unit size, with VAT when prices include it
  const suggest = (l) => r2((l.product.last_buy_cost || 0) * factorOf(l) * (vatType() === "include" ? 1 + rate / 100 : 1));

  function totals() {
    const subtotal = r2(s.lines.reduce((a, l) => a + lineCalc(l).amount, 0));
    const dpctAmt = r2((subtotal * (Number(s.discount_pct) || 0)) / 100);
    const gross = r2(subtotal - dpctAmt - (Number(s.discount_cash) || 0));
    let vat = 0, before = gross, total = gross;
    if (vatType() === "exclude") { vat = r2((gross * rate) / 100); total = r2(gross + vat); }
    else if (vatType() === "include") { vat = r2((gross * rate) / (100 + rate)); before = r2(gross - vat); }
    return { subtotal, dpctAmt, before, vat, total };
  }
  function paintTotals() {
    const t = totals();
    $("#t_sub").textContent = fm(t.subtotal);
    $("#t_dpct").textContent = fm(t.dpctAmt);
    $("#t_bv").textContent = fm(t.before);
    $("#t_vat").textContent = fm(t.vat);
    $("#t_rate").value = vatType() === "none" ? "0.00" : fm(rate);
    $("#t_total").textContent = fm(t.total);
    $("#count").textContent = `${s.lines.length} รายการ`;
    $("#units").textContent = `${fq(s.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0))} Unit`;
    saveDraft();
  }
  let selIdx = -1;
  function paintRows(focusIndex) {
    if (selIdx >= s.lines.length) selIdx = s.lines.length - 1;
    rowsEl.innerHTML = s.lines
      .map((l, i) => {
        const c = lineCalc(l);
        const u = l.unit !== l.product.unit ? l.units.find((x) => x.name === l.unit) : null;
        return `<tr data-row="${i}" class="${i === selIdx ? "sel" : ""}">
          <td class="n">${i + 1}</td>
          <td class="n">${l.product.legacy_pn ? l.product.legacy_pn.toLocaleString("en-US") : ""}</td>
          <td>${esc(l.product.code || "")}</td>
          <td>${esc((u && u.barcode) || l.product.barcode || "")}</td>
          <td class="nm">${esc(l.product.name)}</td>
          <td class="n"><input type="number" step="${l.dec ? "any" : "1"}" min="0" data-f="qty" data-i="${i}" value="${Number(l.qty).toFixed(2)}" style="width:80px" ${priceOnly ? "disabled" : ""}></td>
          <td><select data-f="unit" data-i="${i}" ${priceOnly ? "disabled" : ""}>${[{ name: l.product.unit }, ...l.units].map((x) => `<option ${x.name === l.unit ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></td>
          <td class="n"><input type="number" step="any" min="0" data-f="price" data-i="${i}" value="${Number(l.price).toFixed(2)}" style="width:96px"></td>
          <td class="n disc"><input type="number" step="any" min="0" max="100" data-f="disc_pct" data-i="${i}" value="${Number(l.disc_pct || 0).toFixed(2)}" style="width:64px"></td>
          <td class="n after">${fm(c.price)}</td>
          <td class="n amt">${fm(c.amount)}</td>
          <td class="c"><input type="checkbox" data-f="dec" data-i="${i}" ${l.dec ? "checked" : ""} ${priceOnly ? "disabled" : ""}></td></tr>`;
      })
      .join("");
    paintTotals();
    if (focusIndex !== undefined) rowsEl.querySelector(`[data-i="${focusIndex}"][data-f="price"]`)?.focus();
  }
  const selectRow = (i) => {
    selIdx = i;
    rowsEl.querySelectorAll("tr").forEach((tr) => tr.classList.toggle("sel", +tr.dataset.row === i));
  };
  const selected = () => (selIdx >= 0 ? s.lines[selIdx] : null);
  const noStructure = () => priceOnly && (toast("Edit Price แก้ได้เฉพาะราคาและส่วนลด", "err"), true);

  async function addProduct(product, unit, qty) {
    if (noStructure()) return;
    const units = await loadUnits(product.id);
    const unitName = unit ? unit.name : product.unit;
    const same = s.lines.find((l) => l.product.id === product.id && l.unit === unitName);
    if (same) {
      same.qty = r2(Number(same.qty) + qty);
      selIdx = s.lines.indexOf(same);
    } else {
      const line = { product, units, unit: unitName, qty, price: 0, disc_pct: 0, dec: !!product.allow_decimal || qty % 1 !== 0 };
      line.price = suggest(line);
      s.lines.push(line);
      selIdx = s.lines.length - 1;
    }
    status(`เพิ่มสินค้า -> ${product.name} x ${fm(qty)} ${unitName}`);
    paintRows(selIdx);
    rowsEl.parentElement.scrollTop = rowsEl.parentElement.scrollHeight;
  }
  async function onAuto() {
    let text = autoEl.value.trim();
    if (!text) return;
    let qty = Number(qtyEl.value) || 1;
    const m = text.match(/^(\d+(?:\.\d+)?)\s*[*xX]\s*(.+)$/);
    if (m) { qty = Number(m[1]); text = m[2]; }
    autoEl.value = "";
    const hit = await findByCode(text);
    if (hit) await addProduct(hit.product, hit.unit, qty);
    else {
      const p = await pickProduct(text, { showCost: true });
      if (p) await addProduct(p, null, qty);
    }
    qtyEl.value = "1.00";
  }
  async function addByCode() {
    if (noStructure()) return;
    const hit = await dialog({
      title: "[F4] เพิ่มโดยใช้รหัสสินค้า",
      body: `<label>รหัสสินค้า หรือ บาร์โค้ด<input id="pcode" required autofocus autocomplete="off"></label><label>จำนวน<input id="pqty" type="number" step="any" min="0" value="1"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "เพิ่ม", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const h = await findByCode($("#pcode", dlg).value.trim());
        if (!h) { toast("ไม่พบสินค้ารหัสนี้", "err"); return false; }
        return { ...h, qty: Number($("#pqty", dlg).value) || 1 };
      },
    });
    if (hit) await addProduct(hit.product, hit.unit, hit.qty);
  }
  // Add From Excel: copy the columns from Excel and paste, or pick a .csv file. Code/barcode, qty, cost (optional).
  async function addFromExcel() {
    if (noStructure()) return;
    const text = await dialog({
      title: "Add From Excel",
      wide: true,
      body: `<p class="mut">คัดลอกจาก Excel แล้ววางที่นี่ 1 บรรทัดต่อ 1 สินค้า: <b>รหัสสินค้าหรือบาร์โค้ด</b>, <b>จำนวน</b>, <b>ราคาทุนต่อหน่วย</b> (ไม่ใส่ราคา = ใช้ราคาซื้อล่าสุด)</p>
        <textarea id="xt" rows="10" style="width:100%;font-family:monospace" placeholder="8850001234567&#9;10&#9;125.50"></textarea>
        <label>หรือเลือกไฟล์ .csv<input id="xf" type="file" accept=".csv,.txt"></label>`,
      onOpen(dlg) {
        $("#xf", dlg).addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (f) $("#xt", dlg).value = await f.text();
        });
      },
      buttons: [{ label: "ยกเลิก", value: null }, { label: "เพิ่มเข้าบิล", cls: "p", submit: true }],
      onSubmit: (dlg) => $("#xt", dlg).value,
    });
    if (!text) return;
    const missed = [];
    let added = 0;
    for (const row of text.split(/\r?\n/)) {
      const c = row.split(/\t|,/).map((x) => x.trim().replace(/^"|"$/g, ""));
      if (!c[0]) continue;
      const qty = Number(String(c[1] || "1").replace(/,/g, "")) || 0;
      const hit = await findByCode(c[0]);
      if (!hit || qty <= 0) { missed.push(c[0]); continue; }
      await addProduct(hit.product, hit.unit, qty);
      if (c[2] !== undefined && c[2] !== "") s.lines[selIdx].price = Number(c[2].replace(/,/g, "")) || 0;
      added++;
    }
    paintRows();
    if (missed.length) await dialog({ title: `เพิ่มแล้ว ${added} รายการ ไม่พบ ${missed.length} รายการ`, body: `<p>รหัสที่ไม่พบหรือจำนวนไม่ถูกต้อง:</p><p>${missed.map(esc).join(", ")}</p>` });
    else toast(`เพิ่มจาก Excel ${added} รายการ`, "ok");
  }
  async function editLine() {
    const l = selected();
    if (!l) return toast("เลือกรายการก่อน", "err");
    const v = await dialog({
      title: `Edit: ${l.product.name}`,
      body: `<label>จำนวน<input id="eq" type="number" step="any" min="0" value="${l.qty}" ${priceOnly ? "disabled" : ""}></label>
        <label>ราคาทุนก่อนลด / ${esc(l.unit)}<input id="ep" type="number" step="any" min="0" value="${l.price}" autofocus></label>
        <label>ส่วนลด %<input id="ed" type="number" step="any" min="0" max="100" value="${l.disc_pct || 0}"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ตกลง", cls: "p", submit: true }],
      onSubmit: (dlg) => ({ qty: Number($("#eq", dlg).value) || 0, price: Number($("#ep", dlg).value) || 0, disc: Number($("#ed", dlg).value) || 0 }),
    });
    if (!v) return;
    if (!priceOnly) l.qty = v.qty;
    l.price = v.price;
    l.disc_pct = Math.min(100, Math.max(0, v.disc));
    paintRows();
  }
  function deleteLine() {
    if (noStructure()) return;
    const l = selected();
    if (!l) return toast("เลือกรายการก่อน", "err");
    s.lines.splice(selIdx, 1);
    status(`ลบ -> ${l.product.name}`);
    paintRows();
  }
  const bump = (d) => {
    if (noStructure()) return;
    const l = selected();
    if (!l) return toast("เลือกรายการก่อน", "err");
    l.qty = Math.max(0, r2(Number(l.qty) + d));
    if (!l.qty) s.lines.splice(selIdx, 1);
    paintRows();
  };
  async function lastBuyPrice() {
    const l = selected();
    if (!l) return toast("เลือกรายการก่อน", "err");
    const items = await col("purchase_items").list({ filter: `product = ${q(l.product.id)} && purchase.status = "active"` + (s.supplier ? ` && purchase.supplier = ${q(s.supplier.id)}` : ""), sort: "-purchase.date", expand: "purchase.supplier", perPage: 5, skipTotal: 1 }).then((r) => r.items).catch(() => []);
    // the last 5 buys, of the chosen supplier when one is chosen (SabuySoft manual)
    const rows = items.slice(0, 5).map((i) => `<tr class="click" data-p="${i.price_before_disc}" data-d="${i.disc_pct}" data-u="${esc(i.unit)}"><td>${thDate(i.expand?.purchase?.date, false)}</td><td>${esc(i.expand?.purchase?.doc_no || "")}</td><td>${esc(i.expand?.purchase?.expand?.supplier?.name || "")}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fq(i.disc_pct) : ""}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.unit_cost, 4)}</td></tr>`);
    let pick = null;
    await dialog({
      title: `Last Buy Price: ${l.product.name}`,
      wide: true,
      body: `<p class="mut">ราคาซื้อล่าสุด 20 ครั้ง กดแถวเพื่อใช้ราคานั้น (ต้องเป็นหน่วยเดียวกัน)</p>${table(["วันที่", "เลขที่", "ผู้จำหน่าย", "#จำนวน", "หน่วย", "#ราคาก่อนลด", "#ลด %", "#ราคาหลังลด", "#ทุน/หน่วยเล็ก ก่อน VAT"], rows, "ยังไม่เคยซื้อสินค้านี้")}`,
      onOpen(dlg) {
        dlg.querySelector(".dlg-body").addEventListener("click", (e) => {
          const tr = e.target.closest("tr[data-p]");
          if (!tr) return;
          pick = { ...tr.dataset };
          dlg.querySelector(".dlg-btns button").click();
        });
      },
    });
    if (pick && pick.u === l.unit && !priceOnly) {
      l.price = Number(pick.p) || 0;
      l.disc_pct = Number(pick.d) || 0;
      paintRows();
    }
  }
  async function editSellPrice() {
    const l = selected();
    if (!l) return toast("เลือกรายการก่อน", "err");
    const r = await sellPriceDialog(l.product.id, { costWithVat: (l.product.last_buy_cost || 0) * (vatType() === "none" ? 1 : 1 + rate / 100) });
    if (r) Object.assign(l.product, r);
  }
  async function chooseSupplier() {
    const c = await pickContact("suppliers", "เลือกผู้จำหน่าย");
    if (!c) return;
    s.supplier = c;
    s.credit_days = c.credit_days || 0;
    $("#sup").value = c.name;
    $("#credit").value = s.credit_days;
    status(`ผู้จำหน่าย -> ${c.name}`);
    saveDraft();
  }

  // header <-> state
  function paintHeader() {
    $("#sup").value = s.supplier?.name || "";
    $("#sdoc").value = s.supplier_doc_no || "";
    $("#bdate").value = localDT(editing?.date);
    $("#taxm").value = localMonth(editing?.tax_date || editing?.date);
    $("#tax").value = s.tax;
    $("#vkind").value = s.vat_kind;
    $("#vkind").disabled = s.tax === "none";
    $("#credit").value = s.credit_days;
    $("#comment").value = s.comment || "";
    $("#dpct").value = s.discount_pct;
    $("#dcash").value = s.discount_cash;
    $("#hcost").value = s.hidden_cost;
    $("#hdisc").value = s.hidden_disc;
    $("#hmode").value = s.hidden_mode;
    $("#hdlb").textContent = s.hidden_mode === "qty" ? "[F10]ส่วนลดแฝง(เฉลี่ยตามจำนวน)" : "[F10]ส่วนลดแฝง(เฉลี่ยตามราคา)";
  }
  const bindNum = (id, key) => $(id).addEventListener("input", (e) => { s[key] = Number(e.target.value) || 0; paintTotals(); });
  bindNum("#dpct", "discount_pct");
  bindNum("#dcash", "discount_cash");
  bindNum("#hcost", "hidden_cost");
  bindNum("#hdisc", "hidden_disc");
  bindNum("#credit", "credit_days");
  $("#sdoc").addEventListener("input", (e) => { s.supplier_doc_no = e.target.value; saveDraft(); });
  $("#comment").addEventListener("input", (e) => { s.comment = e.target.value; saveDraft(); });
  $("#hmode").addEventListener("change", (e) => { s.hidden_mode = e.target.value; paintHeader(); saveDraft(); });
  const onVat = () => {
    const before = vatType();
    s.tax = $("#tax").value;
    s.vat_kind = $("#vkind").value;
    $("#vkind").disabled = s.tax === "none";
    // prices typed with VAT become prices without it, and back
    const was = before === "include", now = vatType() === "include";
    if (was !== now) for (const l of s.lines) l.price = r2(now ? l.price * (1 + rate / 100) : l.price / (1 + rate / 100));
    paintRows();
  };
  $("#tax").addEventListener("change", onVat);
  $("#vkind").addEventListener("change", onVat);
  let dateTouched = !!editing;
  $("#bdate").addEventListener("change", () => (dateTouched = true));
  const clock = setInterval(() => {
    if (!$("#bdate")) return clearInterval(clock);
    if (!dateTouched && document.activeElement?.id !== "bdate") $("#bdate").value = localDT();
  }, 20000);

  rowsEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (tr) selectRow(+tr.dataset.row);
  });
  rowsEl.addEventListener("dblclick", (e) => {
    if (e.target.closest("input,select")) return;
    editLine();
  });
  rowsEl.addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    const l = s.lines[+i];
    const f = e.target.dataset.f;
    if (f === "dec") l.dec = e.target.checked;
    else if (f === "unit") {
      const old = factorOf(l);
      l.unit = e.target.value;
      l.price = r2((l.price / old) * factorOf(l));
    } else {
      let v = Number(e.target.value) || 0;
      if (f === "qty" && !l.dec && v % 1 !== 0) { v = Math.round(v); toast("สินค้านี้จำนวนเป็นทศนิยมไม่ได้ ติ๊กช่อง \"จำนวนสินค้าเป็นทศนิยมได้\" ก่อน", "err"); }
      if (f === "disc_pct") v = Math.min(100, Math.max(0, v));
      l[f] = v;
    }
    paintRows();
    goNext();
  });
  // Enter in a bill line, same as the Sell page: จำนวน -> ราคา -> ส่วนลด % -> จำนวน of the next line;
  // after the last line, back to Auto Input. Locked boxes (Edit Price) are skipped.
  const ORDER = ["qty", "price", "disc_pct"];
  let nextFocus = null;
  const goNext = () => {
    if (!nextFocus) return;
    const { i, f } = nextFocus;
    nextFocus = null;
    const el = rowsEl.querySelector(`[data-i="${i}"][data-f="${f}"]`);
    if (!el) return autoEl.focus();
    el.focus();
    el.select();
  };
  rowsEl.addEventListener("focusin", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (tr) selectRow(+tr.dataset.row);
  });
  rowsEl.addEventListener("keydown", (e) => {
    const el = e.target;
    if (e.key !== "Enter" || !ORDER.includes(el.dataset?.f)) return;
    e.preventDefault();
    const enabled = (row, f) => { const x = rowsEl.querySelector(`[data-i="${row}"][data-f="${f}"]`); return x && !x.disabled; };
    let row = +el.dataset.i, k = ORDER.indexOf(el.dataset.f);
    do { k++; if (k >= ORDER.length) { k = 0; row++; } } while (row < s.lines.length && !enabled(row, ORDER[k]));
    nextFocus = row < s.lines.length ? { i: row, f: ORDER[k] } : { i: -1, f: "" };
    if (el.value !== el.defaultValue) el.blur(); // the browser's own change event saves it, repaints, then moves on
    else goNext();
  });
  autoEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    onAuto().catch((err) => toast(err.message, "err")).finally(() => autoEl.focus());
  });
  qtyEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); autoEl.focus(); } });
  $("#qtyBtn").addEventListener("click", () => { qtyEl.focus(); qtyEl.select(); });
  $("#supBtn").addEventListener("click", chooseSupplier);
  $("#sup").addEventListener("click", chooseSupplier);
  // Add (เพิ่มสินค้า): several products can be picked before Close (SabuySoft manual)
  $("#addBtn").addEventListener("click", async () => { await pickProduct(autoEl.value.trim(), { showCost: true, onPick: (p) => addProduct(p, null, Number(qtyEl.value) || 1) }); });
  $("#codeBtn").addEventListener("click", addByCode);
  $("#xlsBtn").addEventListener("click", () => addFromExcel().catch((err) => toast(err.message, "err")));
  $("#editBtn").addEventListener("click", editLine);
  $("#delBtn").addEventListener("click", deleteLine);
  $("#plusBtn").addEventListener("click", () => bump(1));
  $("#minusBtn").addEventListener("click", () => bump(-1));
  $("#lastBuy").addEventListener("click", () => lastBuyPrice().catch((err) => toast(err.message, "err")));
  $("#sellPrice").addEventListener("click", () => editSellPrice().catch((err) => toast(err.message, "err")));

  async function save() {
    if (!s.lines.length) return toast("ยังไม่มีรายการสินค้า", "err");
    if (s.lines.some((l) => !(Number(l.qty) > 0))) return toast("มีรายการที่จำนวนเป็น 0", "err");
    const t = totals();
    if (!(await confirmBox(`บันทึก${editing ? "การแก้ไข" : ""}บิลซื้อ ${s.supplier?.name || "(ไม่ระบุผู้จำหน่าย)"} ยอด ${fm(t.total)} บาท?`, "บันทึก"))) return;
    const m = $("#taxm").value;
    const body = {
      supplier: s.supplier?.id || "",
      supplier_doc_no: $("#sdoc").value.trim(),
      branch: buyBranch,
      date: dateTouched || !editing ? new Date($("#bdate").value || Date.now()).toISOString() : undefined,
      tax_date: m ? new Date(m + "-01T00:00:00").toISOString() : undefined,
      vat_type: vatType(),
      credit_days: Number(s.credit_days) || 0,
      discount_pct: Number(s.discount_pct) || 0,
      discount_cash: Number(s.discount_cash) || 0,
      hidden_cost: Number(s.hidden_cost) || 0,
      hidden_disc: Number(s.hidden_disc) || 0,
      hidden_mode: s.hidden_mode,
      comment: $("#comment").value,
      price_only: priceOnly,
      lines: s.lines.map((l) => ({ product: l.product.id, unit: l.unit, qty: Number(l.qty), price: Number(l.price) || 0, disc_pct: Number(l.disc_pct) || 0 })),
    };
    const r = await negRetry((force) => api(editing ? `/pos/purchases/${editing.id}/edit` : "/pos/purchases", { method: "POST", body: { ...body, force } }));
    if (!r) return;
    toast(editing ? `แก้ไขบิลซื้อ ${r.doc_no} แล้ว (Edit Count ${r.edit_count})` : `บันทึกบิลซื้อ ${r.doc_no} ยอด ${fm(r.total)} แล้ว`, "ok");
    if (editing) {
      location.hash = `#/purchases?id=${r.id}`;
      return;
    }
    localStorage.removeItem(DRAFT_KEY);
    s = blank();
    dateTouched = false;
    paintHeader();
    paintRows();
    status(`บันทึกแล้ว ${r.doc_no} ยอด ${fm(r.total)}`);
    autoEl.focus();
  }
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  $("#cancelBtn").addEventListener("click", async () => {
    if (editing) { location.hash = "#/purchases"; return; }
    if (!s.lines.length && !s.supplier) return;
    if (!(await confirmBox("ล้างบิลซื้อนี้ทั้งหมด?", "ล้าง"))) return;
    localStorage.removeItem(DRAFT_KEY);
    s = blank();
    paintHeader();
    paintRows();
    autoEl.focus();
  });

  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    const map = {
      F2: () => autoEl.focus(),
      F3: () => { qtyEl.focus(); qtyEl.select(); },
      F4: addByCode,
      F9: () => save().catch((err) => toast(err.message, "err")),
      F10: () => { $("#hdisc").focus(); $("#hdisc").select(); },
      F11: () => { $("#hcost").focus(); $("#hcost").select(); },
    };
    if (map[e.key]) { e.preventDefault(); map[e.key](); return; }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const jump = { 9: "#dpct", 0: "#dcash", z: "#tax", Z: "#tax" }[e.key];
    if (jump && !typing && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); $(jump).focus(); $(jump).select?.(); }
  };
  document.addEventListener("keydown", onKey);

  paintHeader();
  paintRows();
  if (editing) status(priceOnly ? `แก้ราคาบิลซื้อ ${editing.doc_no}: แก้ได้เฉพาะราคาและส่วนลด สต็อกไม่เปลี่ยน` : `แก้ไขบิลซื้อ ${editing.doc_no} บันทึกแล้วได้เลขเดิม (Edit Count ${(editing.edit_count || 0) + 1})`);
  else if (s.lines.length) status("เปิดบิลซื้อที่ยังไม่ได้บันทึกค้างไว้");
  autoEl.focus();
  return () => { document.removeEventListener("keydown", onKey); clearInterval(clock); };
}

// ---------------------------------------------------------------------------------------------------------
// Buy View (รายการซื้อสินค้า)
// ---------------------------------------------------------------------------------------------------------
const DATE_FIELDS = [["date", "Doc Date"], ["tax_date", "Tax Date"], ["created", "Create Date"]];

export async function renderList(app) {
  if (!auth.can("BuyDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการซื้อ</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch (สาขา)", "b", undefined, { withAll: "ViewOtherBranchBuy", any: "ViewOtherBranchBuy", attrs: 'id="br"' });
  const today = ymd();
  app.innerHTML = `<div class="bview ss">
    <div class="vtop">
      <div class="vfilter">
        <div class="vtabs">${["Buy 1", "Buy 2", "Supplier (ผู้จำหน่าย)", "Product (สินค้า)", "Service (บริการ)", "Branch (สาขา)"].map((t, i) => `<button type="button" data-t="${i}" class="${i ? "" : "on"}">${t}</button>`).join("")}</div>
        <div class="vpane" data-p="0"><label>Buy ID<input id="f_id" class="n" type="number" min="0"></label><label>Doc No.(เลขที่เอกสาร)<input id="f_doc"></label><label>Invoice No.(เลขที่ใบกำกับ)<input id="f_inv"></label><label>PO Doc No<input class="n" value="0" disabled></label><label>PO Bill Number<input disabled></label><label class="grow">Comment<input id="f_cm"></label></div>
        <div class="vpane" data-p="1" hidden><label>Paid Status (สถานะจ่ายเงิน)<select id="f_paid"><option value="">ทั้งหมด</option><option value="0">ยังไม่จ่าย</option><option value="1">จ่ายแล้ว</option></select></label><label>สถานะบิล<select id="f_st"><option value="active">ปกติ</option><option value="void">ยกเลิก</option><option value="">ทั้งหมด</option></select></label><label>Approve<select id="f_ap"><option value="">ทั้งหมด</option><option value="1">อนุมัติแล้ว</option><option value="0">ยังไม่อนุมัติ</option></select></label><label>VAT Type<select id="f_vt"><option value="">ทั้งหมด</option>${VAT_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label></div>
        <div class="vpane" data-p="2" hidden><label class="grow">Supplier Name (ชื่อผู้จำหน่าย)<input id="f_sup"></label></div>
        <div class="vpane" data-p="3" hidden><label class="grow">ชื่อสินค้า / รหัสสินค้า / บาร์โค้ด (บิลที่มีสินค้านี้)<input id="f_prod"></label></div>
        <div class="vpane" data-p="4" hidden><p class="mut">ยังไม่มีการซื้อบริการในระบบ</p></div>
        <div class="vpane" data-p="5" hidden>${bsel}</div>
      </div>
      <div class="vdate">
        <label><span class="dl">Start Date <select id="f_df">${DATE_FIELDS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></span><input type="date" id="from" value="${today}"></label>
        <label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>
      </div>
    </div>
    <div class="vcap"><span>Buy (รายการซื้อสินค้า)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns">
      <button type="button" id="b_edit" class="ic"><i>✎</i> Edit</button>
      <button type="button" id="b_eprice" class="ic"><i>✎</i> Edit Price</button>
      <button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete</button>
      <button type="button" id="b_pay" class="pinkbtn">Pay (ชำระเงิน)</button>
      <button type="button" id="b_unpay" class="pinkbtn">Cancel Pay</button>
      <button type="button" id="b_print" class="gbtn">🖶 Print</button>
      <button type="button" id="b_report" class="gbtn">🖶 Print Report</button>
      <button type="button" id="b_bc" class="bbtn" disabled title="ยังไม่เปิดใช้">🖶 Print Barcode</button>
      <button type="button" id="b_ap" class="apbtn" title="Approve: อนุมัติ / ยกเลิกอนุมัติ บิลที่เลือก">✔</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button>
    </div>
    <div class="vtabs lo"><button type="button" data-l="item" class="on">Item (รายการในใบซื้อ)</button><button type="button" data-l="pay">Pay Detail (ข้อมูลการชำระเงิน)</button></div>
    <div class="vcap"><span>Product (รายการสินค้า)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid lo" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;

  // filter tabs
  $(".vtabs:not(.lo)").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-t]");
    if (!b) return;
    document.querySelectorAll(".vtabs:not(.lo) button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".vpane").forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
  });
  const COLS = [
    ["Approve", "approved"], ["Branch (สาขา)", null], ["ID", "legacy_id"], ["Doc No.", "doc_no"], ["Edit Count", "edit_count"], ["Supplier Name (ชื่อผู้จำหน่าย)", "supplier.name"],
    ["เลขที่บิล", "supplier_doc_no"], ["#ราคาก่อน VAT", "before_vat"], ["#Percent Vat", "vat_rate"], ["VAT Type", "vat_type"], ["#ราคาหลัง VAT", "total"],
    ["Doc Date (วันที่เอกสาร)", "date"], ["Comment (หมายเหตุ)", "comment"], ["Paid Status", "paid"], ["วิธีชำระเงิน", "pay_method"], ["#Credit (วัน)", "credit_days"], ["Currency", null], ["สถานะ", "status"],
  ];
  let page = 1;
  let sort = "-date,id";
  let rows = [];
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  const sorter = sortableHeads($("#grid"), () => COLS.map((c) => c[1]), (s2) => { sort = s2 || "-date,id"; page = 1; load(); });
  const filter = () => {
    const df = $("#f_df").value;
    const parts = [`${df} >= ${q(new Date($("#from").value + "T00:00:00").toISOString().replace("T", " "))}`, `${df} < ${q(new Date(new Date($("#to").value + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " "))}`];
    const v = (id) => $(id).value.trim();
    if (v("#f_id")) parts.push(`legacy_id = ${Number(v("#f_id")) || 0}`);
    if (v("#f_doc")) parts.push(`doc_no ~ ${q(v("#f_doc"))}`);
    if (v("#f_inv")) parts.push(`supplier_doc_no ~ ${q(v("#f_inv"))}`);
    if (v("#f_cm")) parts.push(`comment ~ ${q(v("#f_cm"))}`);
    if (v("#f_paid")) parts.push(`paid = ${v("#f_paid") === "1"}`);
    if (v("#f_st")) parts.push(`status = ${q(v("#f_st"))}`);
    if (v("#f_ap")) parts.push(`approved = ${v("#f_ap") === "1"}`);
    if (v("#f_vt")) parts.push(`vat_type = ${q(v("#f_vt"))}`);
    if (v("#f_sup")) parts.push(`supplier.name ~ ${q(v("#f_sup"))}`);
    if (v("#f_prod")) { const t = q(v("#f_prod")); parts.push(`(purchase_items_via_purchase.name ?~ ${t} || purchase_items_via_purchase.product.code ?= ${t} || purchase_items_via_purchase.product.barcode ?= ${t})`); }
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    return parts.join(" && ");
  };
  async function load() {
    const r = await col("purchases").list({ filter: filter(), sort, page, perPage: 100, expand: "supplier" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(
      COLS.map((c) => c[0]),
      rows.map((p) => `<tr data-id="${p.id}" class="click ${p.id === selId ? "sel" : ""} ${p.status === "void" ? "void" : ""}">
        <td class="c">${p.approved ? "✔" : ""}</td><td>${esc(branchName(blist, p.branch))}</td><td class="n">${p.legacy_id || ""}</td><td>${esc(p.doc_no)}</td><td class="n">${p.edit_count || 0}</td>
        <td>${esc(p.expand?.supplier?.name || "")}</td><td>${esc(p.supplier_doc_no)}</td><td class="n">${fm(p.before_vat)}</td><td class="n">${p.vat_type === "none" ? "0.00" : fm(p.vat_rate)}</td>
        <td>${esc(label(VAT_TYPES, p.vat_type))}</td><td class="n">${fm(p.total)}</td><td>${thDate(p.date, false)}</td><td>${esc(p.comment)}</td>
        <td>${p.paid ? "จ่ายแล้ว" : "ยังไม่จ่าย"}</td><td>${p.paid ? esc(label(PAY_BUY, p.pay_method) || "") : ""}</td><td class="n">${p.credit_days || 0}</td><td>บาท</td>
        <td>${p.status === "void" ? '<span class="tag void">ยกเลิก</span>' : ""}</td></tr>`),
      "ไม่พบบิลซื้อในช่วงนี้"
    );
    sorter.mark();
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
    if (!rows.some((p) => p.id === selId)) selId = rows[0]?.id || "";
    pick(selId);
  }
  let lowTab = "item";
  async function pick(id) {
    selId = id;
    document.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    const p = rows.find((x) => x.id === id);
    if (!p) { $("#items").innerHTML = ""; $("#icnt").textContent = "0 รายการ"; return; }
    if (lowTab === "pay") {
      $("#icnt").textContent = "";
      $("#items").innerHTML = `<table class="kv"><tr><td>Paid Status</td><td><b>${p.paid ? "จ่ายแล้ว" : "ยังไม่จ่าย"}</b></td></tr>
        <tr><td>ยอดบิล</td><td>${fm(p.total)}</td></tr><tr><td>จ่ายแล้ว</td><td>${fm(p.paid_amt)}</td></tr>
        <tr><td>วิธีชำระเงิน</td><td>${p.paid ? esc(label(PAY_BUY, p.pay_method) || "") : ""}</td></tr><tr><td>วันที่จ่าย</td><td>${p.pay_date ? thDate(p.pay_date, false) : ""}</td></tr>
        <tr><td>หมายเหตุการจ่าย</td><td>${esc(p.pay_note || "")}</td></tr><tr><td>Credit (วัน)</td><td>${p.credit_days || 0}</td></tr><tr><td>ครบกำหนด</td><td>${p.due_date ? thDate(p.due_date, false) : ""}</td></tr>
        <tr><td>Approve</td><td>${p.approved ? `✔ ${esc(p.approved_by || "")}` : ""}</td></tr></table>`;
      const uses = await col("supplier_cn_uses").all({ filter: `purchase = ${q(id)} && void = false`, expand: "cn" }).catch(() => []);
      if (selId !== id || !uses.length) return;
      $("#items").insertAdjacentHTML("beforeend", `<p><b>หักจากใบลดหนี้ (Credit Use)</b></p>` + table(["เลขที่ใบลดหนี้", "วันที่", "#จำนวนที่หัก"], uses.map((u) => `<tr><td>${esc(u.expand?.cn?.doc_no || "")}</td><td>${thDate(u.created, false)}</td><td class="n">${fm(u.amount)}</td></tr>`), ""));
      return;
    }
    const items = await col("purchase_items").all({ filter: `purchase = ${q(id)}`, sort: "line", expand: "product" });
    if (selId !== id) return;
    $("#icnt").textContent = `${items.length} รายการ`;
    $("#items").innerHTML = table(
      ["ลำดับ", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคาก่อนลด", "#ส่วนลดเงินสด", "#ส่วนลด %", "#ส่วนลด % สุทธิ", "#ราคาหลังลด", "#จำนวนเงิน"],
      items.map((i) => {
        const net = p.subtotal ? (1 - (p.subtotal - p.discount_amt) / p.subtotal) * 100 : 0;
        const allPct = i.price_before_disc ? 100 - ((i.price * (1 - net / 100)) / i.price_before_disc) * 100 : 0;
        return `<tr><td class="n">${i.line}</td><td class="n">${i.expand?.product?.legacy_pn || ""}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.expand?.product?.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${fm(i.disc_amt)}</td><td class="n">${fm(i.disc_pct)}</td><td class="n">${fm(allPct)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td></tr>`;
      }),
      "ไม่มีรายการ"
    );
  }
  $(".vtabs.lo").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-l]");
    if (!b) return;
    lowTab = b.dataset.l;
    document.querySelectorAll(".vtabs.lo button").forEach((x) => x.classList.toggle("on", x === b));
    pick(selId);
  });
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) pick(tr.dataset.id);
  });
  $("#grid").addEventListener("dblclick", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) { selId = tr.dataset.id; doEdit("edit"); }
  });
  const cur = () => {
    const p = rows.find((x) => x.id === selId);
    if (!p) toast("เลือกบิลก่อน", "err");
    return p;
  };
  const run = (fn) => () => fn().catch((err) => toast(err.message, "err"));
  function doEdit(kind) {
    const p = cur();
    if (!p) return;
    if (p.status !== "active") return toast("บิลนี้ถูกยกเลิกแล้ว", "err");
    if (kind === "edit" && !auth.can("EditBuy")) return toast("ไม่มีสิทธิ์แก้ไขบิลซื้อ (Edit Buy)", "err");
    if (kind === "price" && !auth.can("EditBuyPrice") && !auth.can("EditBuy")) return toast("ไม่มีสิทธิ์แก้ราคาซื้อ (Edit Buy Price)", "err");
    location.hash = `#/buy?${kind}=${p.id}`;
  }
  $("#b_edit").addEventListener("click", () => doEdit("edit"));
  $("#b_eprice").addEventListener("click", () => doEdit("price"));
  $("#b_del").addEventListener("click", run(async () => {
    const p = cur();
    if (!p) return;
    if (p.status !== "active") return toast("บิลนี้ถูกยกเลิกไปแล้ว", "err");
    const ok = await dialog({
      title: `Delete (ยกเลิกบิลซื้อ) ${p.doc_no}`,
      body: `<p>สินค้าในบิลนี้จะถูกตัดออกจากสต็อก บิลยังเก็บไว้ในสถานะ "ยกเลิก"</p><label>เหตุผล<input name="reason" required autofocus></label>`,
      buttons: [{ label: "ไม่ยกเลิก", value: null }, { label: "ยืนยันยกเลิกบิล", cls: "d", submit: true }],
      async onSubmit(dlg) {
        const r = await negRetry((force) => api(`/pos/purchases/${p.id}/void`, { method: "POST", body: { reason: $("[name=reason]", dlg).value, force } }));
        return r ? true : false;
      },
    });
    if (ok) { toast("ยกเลิกบิลซื้อแล้ว"); load(); }
  }));
  $("#b_pay").addEventListener("click", run(async () => {
    const p = cur();
    if (!p) return;
    if (p.paid) return toast("บิลนี้จ่ายแล้ว", "err");
    // Credit notes of this supplier kept to deduct, with money still left to use
    const cns = p.supplier ? (await col("supplier_cns").all({ filter: `supplier = ${q(p.supplier)} && status = "active" && return_type = "deduct"`, sort: "date" })).filter((c) => r2(c.total - (c.used_amt || 0)) > 0) : [];
    const cnBox = cns.length ? `<p><b>Credit Use (ใช้ใบลดหนี้หักหนี้)</b></p>${table(["เลขที่", "วันที่", "#ยอดใบลดหนี้", "#เหลือหักได้", "#หักบิลนี้"], cns.map((c, i) => `<tr><td>${esc(c.doc_no)}</td><td>${thDate(c.date, false)}</td><td class="n">${fm(c.total)}</td><td class="n">${fm(r2(c.total - (c.used_amt || 0)))}</td><td class="n"><input type="number" step="any" min="0" data-cn="${i}" value="0" style="width:110px"></td></tr>`), "")}
        <p>ยอดหักจากใบลดหนี้ <b id="cnUsed">0.00</b> · ต้องจ่ายจริง <b id="cnNet">${fm(p.total)}</b></p>` : "";
    const ok = await dialog({
      title: `Pay (ชำระเงิน) ${p.doc_no}`,
      wide: cns.length > 0,
      onOpen(dlg) {
        dlg.addEventListener("input", (ev) => {
          if (!ev.target.dataset.cn) return;
          const used = r2([...dlg.querySelectorAll("[data-cn]")].reduce((a, x) => a + (Number(x.value) || 0), 0));
          $("#cnUsed", dlg).textContent = fm(used);
          $("#cnNet", dlg).textContent = fm(r2(p.total - used));
        });
      },
      body: `<p>ยอดที่ต้องจ่าย <b>${fm(p.total)}</b> บาท ให้ ${esc(p.expand?.supplier?.name || "")}</p>${cnBox}
        <label>วิธีชำระเงิน<select name="method">${PAY_BUY.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
        <label>วันที่จ่าย<input name="date" type="date" value="${ymd()}"></label><label>หมายเหตุ (เลขที่เช็ค / บัญชี)<input name="note"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึกการจ่าย", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const d = $("[name=date]", dlg).value;
        const cn_uses = [...dlg.querySelectorAll("[data-cn]")].map((x) => ({ cn: cns[x.dataset.cn].id, amount: Number(x.value) || 0 })).filter((u) => u.amount > 0);
        await api(`/pos/purchases/${p.id}/pay`, { method: "POST", body: { paid: true, method: $("[name=method]", dlg).value, date: d ? new Date(d + "T12:00:00").toISOString() : "", note: $("[name=note]", dlg).value, cn_uses } });
        return true;
      },
    });
    if (ok) { toast("บันทึกการจ่ายแล้ว", "ok"); load(); }
  }));
  $("#b_unpay").addEventListener("click", run(async () => {
    const p = cur();
    if (!p) return;
    if (!p.paid) return toast("บิลนี้ยังไม่ได้จ่าย", "err");
    if (!(await confirmBox(`Cancel Pay: ยกเลิกการจ่ายเงินบิล ${p.doc_no}?`, "ยกเลิกการจ่าย"))) return;
    await api(`/pos/purchases/${p.id}/pay`, { method: "POST", body: { paid: false } });
    toast("ยกเลิกการจ่ายแล้ว");
    load();
  }));
  $("#b_ap").addEventListener("click", run(async () => {
    const p = cur();
    if (!p) return;
    const r = await api(`/pos/purchases/${p.id}/approve`, { method: "POST" });
    toast(r.approved ? `อนุมัติบิล ${p.doc_no} แล้ว` : `ยกเลิกอนุมัติบิล ${p.doc_no}`);
    load();
  }));
  $("#b_print").addEventListener("click", run(async () => { const p = cur(); if (p) await printBuy(p.id); }));
  $("#b_report").addEventListener("click", run(async () => {
    const all = await col("purchases").all({ filter: filter(), sort, expand: "supplier" });
    const sum = (k) => all.filter((p) => p.status === "active").reduce((a, p) => a + (p[k] || 0), 0);
    const st = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>รายงานการซื้อสินค้า ${thDate($("#from").value, false)} - ${thDate($("#to").value, false)}</h3>
      ${table(["วันที่", "เลขที่", "ผู้จำหน่าย", "เลขที่บิล", "#ก่อน VAT", "#VAT", "#รวม", "จ่าย", "สถานะ"], all.map((p) => `<tr><td>${thDate(p.date, false)}</td><td>${esc(p.doc_no)}</td><td>${esc(p.expand?.supplier?.name || "")}</td><td>${esc(p.supplier_doc_no)}</td><td class="n">${fm(p.before_vat)}</td><td class="n">${fm(p.vat_amt)}</td><td class="n">${fm(p.total)}</td><td>${p.paid ? "จ่ายแล้ว" : ""}</td><td>${p.status === "void" ? "ยกเลิก" : ""}</td></tr>`))}
      <p style="text-align:right">${all.length} บิล &nbsp; ก่อน VAT ${fm(sum("before_vat"))} &nbsp; VAT ${fm(sum("vat_amt"))} &nbsp; <b>รวม ${fm(sum("total"))}</b> (ไม่รวมบิลยกเลิก)</p></div>`);
  }));
  $("#b_search").addEventListener("click", () => { page = 1; load().catch((err) => toast(err.message, "err")); });
  app.querySelector(".vtop").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); page = 1; load().catch((err) => toast(err.message, "err")); } });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  if (selId) {
    // came back from Edit: show that bill's day
    const p = await col("purchases").get(selId).catch(() => null);
    if (p) { const d = ymd(new Date(p.date.replace(" ", "T"))); $("#from").value = d < $("#from").value ? d : $("#from").value; }
  }
  await load();
}

// A4 ใบรับสินค้า for one buy bill
export async function printBuy(id) {
  const [p, items, st] = await Promise.all([col("purchases").get(id, { expand: "supplier,branch,user" }), col("purchase_items").all({ filter: `purchase = ${q(id)}`, sort: "line", expand: "product" }), getSettings()]);
  const sup = p.expand?.supplier || {};
  doPrint(`<div class="inv"><div class="hdr"><img class="plogo" src="/img/logo.png" alt=""><div><h1>${esc(st.company_name || "")}</h1>${esc(p.expand?.branch?.name || "")}</div>
    <div style="text-align:right"><h2>ใบรับสินค้า (ซื้อสินค้า)</h2>เลขที่ ${esc(p.doc_no)}<br>วันที่ ${thDate(p.date, false)}${p.status === "void" ? "<br><b>ยกเลิก</b>" : ""}</div></div>
    <p>ผู้จำหน่าย: <b>${esc(sup.name || "")}</b> ${sup.tax_id ? `เลขผู้เสียภาษี ${esc(sup.tax_id)}` : ""}<br>เลขที่บิลผู้จำหน่าย: ${esc(p.supplier_doc_no)} &nbsp; เครดิต ${p.credit_days || 0} วัน${p.due_date ? ` ครบกำหนด ${thDate(p.due_date, false)}` : ""} &nbsp; ${esc(label(VAT_TYPES, p.vat_type))}</p>
    ${table(["ลำดับ", "รหัสสินค้า", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคา", "#ลด %", "#จำนวนเงิน"], items.map((i) => `<tr><td>${i.line}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fq(i.disc_pct) : ""}</td><td class="n">${fm(i.amount)}</td></tr>`))}
    <table class="kv" style="margin-left:auto"><tr><td>รวมเป็นเงิน</td><td class="n">${fm(p.subtotal)}</td></tr><tr><td>ส่วนลด</td><td class="n">${fm(p.discount_amt)}</td></tr><tr><td>ก่อน VAT</td><td class="n">${fm(p.before_vat)}</td></tr><tr><td>VAT</td><td class="n">${fm(p.vat_amt)}</td></tr><tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${fm(p.total)}</b></td></tr></table>
    ${p.comment ? `<p>หมายเหตุ: ${esc(p.comment)}</p>` : ""}<p style="margin-top:40px">ผู้รับสินค้า ........................................ &nbsp; &nbsp; ผู้ตรวจสอบ ........................................</p></div>`);
}

// ---------------------------------------------------------------------------------------------------------
// Buy Item View (รายการซื้อ แยกตามสินค้า)
// ---------------------------------------------------------------------------------------------------------
export async function renderItems(app) {
  if (!auth.can("BuyItemDetail") && !auth.can("BuyDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการซื้อ</p>");
  app.className = "full";
  const [groups, brands] = await Promise.all([col("product_groups").all({ sort: "name" }).catch(() => []), col("brands").all({ sort: "name" }).catch(() => [])]);
  const bsel = await branchSelect("", "b", undefined, { any: "ViewOtherBranchBuy", attrs: 'id="br"' });
  const today = ymd();
  const opt = (list, none) => `<option value="">${none}</option>` + list.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
  app.innerHTML = `<div class="bview bitems ss">
    <div class="ifilter">
      <label>Product Name<input id="f_name"></label><label>Product Code<input id="f_code"></label><label>Barcode หลัก<input id="f_bc"></label>
      <label class="ck"><span><input type="checkbox" id="c_grp"> Product Group (กลุ่มสินค้า)</span><select id="f_grp" disabled>${opt(groups, "ไม่ระบุกลุ่มสินค้า")}</select></label>
      <span class="br"></span>
      <label class="ck"><span><input type="checkbox" id="c_brand"> Brand (ยี่ห้อสินค้า)</span><select id="f_brand" disabled>${opt(brands, "ไม่ระบุยี่ห้อสินค้า")}</select></label>
      <label class="ck"><span><input type="checkbox" id="c_sup"> Supplier Name (ชื่อผู้จำหน่าย)</span><input id="f_sup" disabled></label>
      <label class="ck"><span><input type="checkbox" id="c_id"> Buy ID</span><input id="f_id" class="n" type="number" value="0" disabled></label>
      <label class="ck"><span><input type="checkbox" id="c_doc"> Doc No.(เลขที่เอกสาร)</span><input id="f_doc" disabled></label>
      <label class="ck"><span><input type="checkbox" id="c_inv"> Invoice No.(เลขที่ใบกำกับ)</span><input id="f_inv" disabled></label>
      <span class="br"></span>
      <label><span class="dl">Start Date <select id="f_df">${DATE_FIELDS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></span><input type="datetime-local" id="from" value="${today}T00:00"></label>
      <label>End Date (ถึงวันที่)<input type="datetime-local" id="to" value="${today}T23:59"></label>
      <label class="ck"><span><input type="checkbox" id="c_br" checked> Branch Name (ชื่อสาขา)</span>${bsel.replace(/^<label>/, "").replace(/<\/label>$/, "")}</label>
    </div>
    <div class="vcap"><span>Buy Item (รายการ แยกตามสินค้า) &nbsp; <label class="chk"><input type="checkbox" id="c_exp"> Expand Group (ขยายกลุ่ม)</label></span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid big" id="list"></div>
    <div class="vbtns"><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  for (const k of ["grp", "brand", "sup", "id", "doc", "inv"]) $("#c_" + k).addEventListener("change", (e) => { $("#f_" + k).disabled = !e.target.checked; });
  $("#c_br").addEventListener("change", (e) => { $("#br").disabled = !e.target.checked; });
  const mgr = auth.can("CanViewCost");
  let items = [];
  const draw = () => {
    const heads = ["Doc Date", "Doc No.", "Buy ID", "เลขที่บิล", "ผู้จำหน่าย", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวน", "หน่วย", "#ราคาก่อนลด", "#ส่วนลด %", "#ราคาหลังลด", "#จำนวนเงิน", ...(mgr ? ["#ทุน/หน่วยเล็ก ก่อน VAT"] : [])];
    const row = (i) => { const pu = i.expand?.purchase || {}; const pr = i.expand?.product || {}; return `<tr class="click" data-pid="${i.purchase}"><td>${thDate(pu.date, false)}</td><td>${esc(pu.doc_no || "")}</td><td class="n">${pu.legacy_id || ""}</td><td>${esc(pu.supplier_doc_no || "")}</td><td>${esc(pu.expand?.supplier?.name || "")}</td><td>${esc(pr.code || "")}</td><td>${esc(pr.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price_before_disc)}</td><td class="n">${i.disc_pct ? fm(i.disc_pct) : ""}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td>${mgr ? `<td class="n">${fm(i.unit_cost, 4)}</td>` : ""}</tr>`; };
    const total = items.reduce((a, i) => a + i.amount, 0);
    $("#cnt").textContent = `${items.length} รายการ`;
    let rows;
    if ($("#c_exp").checked) {
      // grouped by product: a total line for each product, its bills under it
      const by = new Map();
      for (const i of items) { if (!by.has(i.product)) by.set(i.product, []); by.get(i.product).push(i); }
      rows = [];
      for (const list of [...by.values()].sort((a, b) => a[0].name.localeCompare(b[0].name, "th"))) {
        const base = list.reduce((a, i) => a + (i.base_qty || i.qty), 0);
        rows.push(`<tr class="grp"><td colspan="8"><b>${esc(list[0].name)}</b> (${list.length} บิล)</td><td class="n"><b>${fq(base)}</b></td><td>${esc(list[0].expand?.product?.unit || "")}</td><td colspan="3"></td><td class="n"><b>${fm(list.reduce((a, i) => a + i.amount, 0))}</b></td>${mgr ? "<td></td>" : ""}</tr>`);
        rows.push(...list.map(row));
      }
    } else rows = items.map(row);
    pagedTable($("#list"), heads, rows, "ไม่พบรายการซื้อตามเงื่อนไข", `<p class="mut">รวม ${fm(total)} บาท</p>`);
  };
  async function load() {
    const df = $("#f_df").value;
    const iso = (v) => q(new Date(v).toISOString().replace("T", " "));
    const parts = [`purchase.status = "active"`, `purchase.${df} >= ${iso($("#from").value)}`, `purchase.${df} <= ${iso($("#to").value + ":59")}`];
    const v = (id) => $(id).value.trim();
    if (v("#f_name")) parts.push(`name ~ ${q(v("#f_name"))}`);
    if (v("#f_code")) parts.push(`product.code ~ ${q(v("#f_code"))}`);
    if (v("#f_bc")) parts.push(`product.barcode ~ ${q(v("#f_bc"))}`);
    if ($("#c_grp").checked) parts.push(`product.group = ${q(v("#f_grp"))}`);
    if ($("#c_brand").checked) parts.push(`product.brand = ${q(v("#f_brand"))}`);
    if ($("#c_sup").checked && v("#f_sup")) parts.push(`purchase.supplier.name ~ ${q(v("#f_sup"))}`);
    if ($("#c_id").checked) parts.push(`purchase.legacy_id = ${Number(v("#f_id")) || 0}`);
    if ($("#c_doc").checked && v("#f_doc")) parts.push(`purchase.doc_no ~ ${q(v("#f_doc"))}`);
    if ($("#c_inv").checked && v("#f_inv")) parts.push(`purchase.supplier_doc_no ~ ${q(v("#f_inv"))}`);
    if ($("#c_br").checked && $("#br").value) parts.push(`purchase.branch = ${q($("#br").value)}`);
    items = await col("purchase_items").all({ filter: parts.join(" && "), sort: "-purchase.date,line", expand: "purchase.supplier,product" });
    draw();
  }
  $("#c_exp").addEventListener("change", draw);
  $("#b_search").addEventListener("click", () => load().catch((err) => toast(err.message, "err")));
  app.querySelector(".ifilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); load().catch((err) => toast(err.message, "err")); } });
  $("#list").addEventListener("dblclick", (e) => {
    const tr = e.target.closest("tr[data-pid]");
    if (tr) location.hash = `#/purchases?id=${tr.dataset.pid}`;
  });
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
