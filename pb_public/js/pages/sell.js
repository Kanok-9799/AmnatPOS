// Sell screen. Layout and keys follow SabuySoft:
// yellow Auto Input for barcode/name, F3 qty, F4 customer, F7 hot products, F8 line discount %, F9 save.
import { api, auth, col, q } from "../api.js";
import { $, $$, esc, fm, fq, r2, dialog, confirmBox, toast, select, VAT_TYPES, PAY_METHODS } from "../ui.js";
import { findByCode, loadUnits, pickProduct, pickContact, pickService } from "../pick.js";
import { getSettings, printSale, paper } from "../print.js";
import { branches, workBranch, branchQty } from "../branch.js";

// ISO date -> value for <input type="datetime-local"> in local time
const localDT = (iso) => {
  const d = new Date(String(iso).replace(" ", "T"));
  const p = (x) => String(x).padStart(2, "0");
  return isNaN(d) ? "" : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const DRAFT_KEY = "amnatpos.sell.draft";
// Several sell pages open side by side (owner: up to 5), shown as tabs "หน้าขาย 1..5" above the bill.
// Each page keeps its own draft; page 1 uses the old draft key so a bill in progress is kept after the update.
const TABS_KEY = "amnatpos.sell.tabs";
const MAX_TABS = 5;
const draftKey = (n) => (n === 1 ? DRAFT_KEY : `${DRAFT_KEY}.${n}`);
const readDraft = (n) => {
  try {
    return JSON.parse(localStorage.getItem(draftKey(n)) || "null");
  } catch {
    return null;
  }
};
function loadTabs() {
  try {
    const t = JSON.parse(localStorage.getItem(TABS_KEY) || "null");
    const open = [...new Set((t?.open || []).map(Number).filter((n) => n >= 1 && n <= MAX_TABS))].sort((a, b) => a - b);
    if (open.length) return { open, active: open.includes(t.active) ? t.active : open[0] };
  } catch {}
  return { open: [1], active: 1 };
}
const saveTabs = (t) => localStorage.setItem(TABS_KEY, JSON.stringify(t));
const freeTab = (t) => [1, 2, 3, 4, 5].find((n) => !t.open.includes(n)) || 0;
// address of a sell page: its own kind of document (sale / delivery / quotation) comes with it
const tabHash = (n) => {
  const mode = readDraft(n)?.mode;
  return `#/sell?${mode === "quote" || mode === "delivery" ? `mode=${mode}&` : ""}tab=${n}`;
};

export async function render(app) {
  let deliveries = []; // Data > Domestic Delivery, for Detail 2
  app.className = "full";
  const settings = await getSettings();
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const editId = qs.get("edit");
  const quoteId = qs.get("quote");
  const cloneId = qs.get("clone"); // Sell View > Clone: a new bill with the same lines
  const urlMode = ["delivery", "quote"].includes(qs.get("mode")) ? qs.get("mode") : "sale";

  const blank = () => ({
    mode: "sale", // sale | delivery | quote
    customer: null,
    customer_name: "เงินสด",
    vat_type: settings.default_vat_type || "include",
    price_level: 1,
    credit_days: 0,
    doc_type: "abb",
    po_no: "",
    comment: "",
    discount_pct: 0,
    discount_cash: 0,
    charge_pct: 0,
    bill_tax_id: "", bill_rd_branch: "", bill_address: "", bill_tel: "",
    ship_address: "", ship_contact: "", ship_tel: "", ship_date: "", ship_note: "",
    lines: [],
  });
  const MODE_OF = (rec) => (rec.status === "quote" ? "quote" : rec.doc_type === "sale_do" ? "delivery" : "sale");
  // a saved bill or quotation -> sell screen state
  async function loadDoc(rec) {
    const items = await col("sale_items").all({ filter: `sale = ${q(rec.id)}`, sort: "line", expand: "product" });
    const d = {
      mode: MODE_OF(rec),
      customer: rec.expand?.customer || null,
      customer_name: rec.customer_name,
      vat_type: rec.vat_type,
      price_level: rec.price_level || 1,
      credit_days: rec.credit_days,
      doc_type: rec.doc_type === "sale_iv" ? "iv" : "abb",
      po_no: rec.po_no,
      comment: rec.comment,
      discount_pct: rec.discount_pct,
      discount_cash: r2(rec.discount_amt - (rec.subtotal * rec.discount_pct) / 100),
      charge_pct: rec.charge_pct,
      lines: [],
    };
    for (const k of ["bill_tax_id", "bill_rd_branch", "bill_address", "bill_tel", "ship_address", "ship_contact", "ship_tel", "ship_note"]) d[k] = rec[k] || "";
    d.ship_date = (rec.ship_date || "").slice(0, 10);
    for (const k of ["term_payment", "incoterms", "ship_mode", "port_loading", "port_discharge", "origin_country", "delivery", "salesperson"]) d[k] = rec[k] || "";
    for (const it of items) {
      if (it.kind === "text") {
        d.lines.push({ kind: "text", name: it.name, unit: it.unit, qty: it.qty, price: it.price_before_disc, disc_pct: 0, vat: it.vat, note: it.note });
      } else if (it.expand?.product) {
        const units = await loadUnits(it.product);
        d.lines.push({ kind: "product", product: it.expand.product, units, unit: it.unit, qty: it.qty, price: it.price_before_disc, disc_pct: it.disc_pct, note: it.note, dec: !!it.expand.product.allow_decimal || it.qty % 1 !== 0 });
      }
    }
    return d;
  }
  // which sell page (tab) this is; 0 = editing a saved bill or turning a quotation into a bill (no tabs)
  let tabs = null;
  let myTab = 0;
  if (!editId && !quoteId) {
    tabs = loadTabs();
    const want = Number(qs.get("tab"));
    if (want >= 1 && want <= MAX_TABS) {
      if (!tabs.open.includes(want)) tabs.open.push(want);
      tabs.active = want;
    }
    // Sell View > Clone goes to a new page when the current one already has a bill in progress
    if (cloneId && readDraft(tabs.active)?.lines?.length) {
      const n = freeTab(tabs);
      if (!n) {
        toast(`เปิดหน้าขายครบ ${MAX_TABS} หน้าแล้ว ปิดหน้าที่ไม่ใช้ก่อน`, "err");
        location.replace("#/sell");
        return;
      }
      tabs.open.push(n);
      tabs.active = n;
    }
    tabs.open.sort((a, b) => a - b);
    saveTabs(tabs);
    myTab = tabs.active;
  }
  let s = blank();
  let editing = null;
  let fromQuote = null; // quotation being turned into a bill
  const canEditBills = auth.can("EditSell"); // and the bill date: ChangeSellDate
  if (editId) {
    const rec = await col("sales").get(editId, { expand: "customer" });
    if (rec.status !== "quote" && !canEditBills) {
      toast("ไม่มีสิทธิ์แก้ไขบิล", "err");
    } else {
      editing = rec;
      s = await loadDoc(rec);
    }
  } else if (quoteId) {
    fromQuote = await col("sales").get(quoteId, { expand: "customer" });
    s = await loadDoc(fromQuote);
    s.mode = urlMode === "quote" ? "sale" : urlMode;
  } else if (cloneId) {
    const src = await col("sales").get(cloneId, { expand: "customer" });
    s = await loadDoc(src);
    s.mode = urlMode;
  } else {
    try {
      const d = readDraft(myTab);
      if (d && d.lines?.length) s = Object.assign(blank(), d);
    } catch {}
    s.mode = urlMode;
  }

  const saveDraft = () => {
    if (!myTab || editing || fromQuote) return;
    localStorage.setItem(draftKey(myTab), JSON.stringify(s));
    paintTabs();
  };

  // the bill's branch: an edited bill keeps its own, a new bill uses the branch picked in File > เปลี่ยนสาขา
  const blist = await branches();
  const workId = (await workBranch())?.id || "";
  let sellBranch = (editing && editing.branch) || workId;
  if (!editing) s.branch = sellBranch;
  // Company (บริษัท) like SabuySoft: the company name, not the branch name. A branch with its own company
  // (another legal entity) shows that; "( สำนักงานใหญ่ )" style suffixes are left off as in SabuySoft.
  const companyOf = (id) => {
    const own = (blist.find((b) => b.id === id)?.company_name || "").replace(/\s*\([^()]*\)\s*$/, "").trim();
    return own || settings.company_name || "";
  };

  // SabuySoft layout: tabs Detail 1/2/3, pink header, yellow Auto Input, colored grid, buttons, black total + summary panel
  const showCost = auth.can("CanViewCost"); // ราคาซื้อล่าสุด column: Access Level Can View Cost
  app.innerHTML = `<div class="sell ss">
    <div class="tabsbar">
      <div class="tabs" role="tablist">
        <button type="button" data-tab="1" class="on">Detail 1</button>
        <button type="button" data-tab="2">Detail 2</button>
        <button type="button" data-tab="3">Detail 3 (ส่งออก)</button>
      </div>
      ${myTab ? `<div class="btabs" id="btabs" role="tablist" title="เปิดหน้าขายซ้อนกันได้ ${MAX_TABS} หน้า สลับหน้าด้วย Alt+1..5"></div>` : ""}
      <button type="button" id="hotBtn" class="hotbtn">[F7] Show<br>Hot Product</button>
    </div>
    <div class="panes">
      <div class="head pane" data-pane="1">
        <button type="button" id="custCodeBtn" class="custcode">[F4] Barcode<br>ลูกค้า</button>
        <button type="button" id="custBtn" class="custbtn">Customer</button>
        <div class="c-name"><div class="lbrow"><label>ลูกค้า</label><span id="mlevel" class="mlevel"></span><input id="point" value="0.00 Point" disabled></div><input id="cust" class="blue"></div>
        <div class="c-inv"><label>Invoice No. <span class="auto-chk"><input type="checkbox" id="autono" ${editing ? "" : "checked"}> Auto</span></label>
          <input id="docno" class="blue" value="${editing ? esc(editing.doc_no) : ""}" ${editing ? "" : "disabled"}></div>
        <div class="c-date"><label>DateTime (วันที่)</label><input id="billdate" type="datetime-local" value="${editing ? localDT(editing.date) : ""}" ${auth.can("ChangeSellDate") ? 'title="เว้นว่าง = เวลาตอนกดบันทึก"' : "disabled title=\"ไม่มีสิทธิ์เปลี่ยนวันที่บิล\""}></div>
        <div class="c-shop"><label>Company (บริษัท)</label><select id="shop" title="เปลี่ยนสาขาได้ที่เมนู File > เปลี่ยนสาขา"><option>${esc(companyOf(sellBranch))}</option></select></div>
        <div class="c-tax"><label>Tax (ภาษี)</label><select id="hasvat"><option value="yes">คิดภาษี</option><option value="no">ไม่คิดภาษี</option></select></div>
        <div class="c-vt"><label>VAT Type</label><select id="vatkind"><option value="include">รวมใน</option><option value="exclude">แยกนอก</option></select></div>
        <div class="c-cr"><label>Credit (วัน)</label><input id="credit" type="number" min="0" class="n" value="${s.credit_days}"></div>
        <div class="c-pt"><label>Price Type (ราคาขาย)</label><select id="lvl">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">ราคาขาย ${n}</option>`).join("")}</select></div>
        <div class="c-po"><label>PO (เลขที่ PO)</label><input id="po" value="${esc(s.po_no)}"></div>
        <div class="c-cm"><label>Comment (หมายเหตุ)</label><input id="comment" value="${esc(s.comment)}"></div>
        <div class="c-id"><label>ID</label><input id="recid" class="n pinkbox" disabled value="${editing ? editing.legacy_id || 0 : 0}"></div>
        <div class="c-dn"><label>Doc No.</label><input id="refdoc" class="n pinkbox" disabled value="${fromQuote ? esc(fromQuote.doc_no) : editing?.from_quote ? "" : 0}"></div>
        <div class="c-ship" id="shipRow" hidden><label for="shipPick1">Shipping Address (สถานที่จัดส่ง)</label><select id="shipPick1" class="shipsel"></select>
          <button type="button" id="shipAdd" class="ic"><i class="g">+</i> เพิ่มที่อยู่</button><button type="button" id="shipEdit" class="ic"><i>✎</i> แก้ไข</button></div>
      </div>
      <div class="head pane d2" data-pane="2" hidden>
        <div class="w2"><label>Delivery (การขนส่งในประเทศ)</label><select id="delivery"><option value="">- ไม่ระบุการขนส่ง -</option></select></div>
        <div class="w3"><label>Shipping Address (สถานที่จัดส่ง)</label><select id="shipPick" class="shipsel"></select></div>
        <div><label>ใบเสนอราคาเลขที่</label><input id="quoteno" class="n" disabled value="${fromQuote ? esc(fromQuote.doc_no) : 0}"></div>
        <div class="w2"><label>Officer (พนักงานขาย)</label><select id="salesperson"><option value="${esc(auth.user?.id || "")}">${esc(auth.user?.name || "")}</option></select></div>
        <div class="xrow w4" title="AmnatPOS (ไม่มีใน SabuySoft): รายละเอียดการส่งของ"><label>วันที่ส่ง</label><input id="ship_date" type="date"><label>ผู้ติดต่อ</label><input id="ship_contact"><label>โทร</label><input id="ship_tel"></div>
        <div class="xrow w6" title="AmnatPOS (ไม่มีใน SabuySoft)"><label>สถานที่ส่ง</label><input id="ship_address"><label>หมายเหตุการส่ง</label><input id="ship_note" placeholder="ทะเบียนรถ/คนขับ"></div>
      </div>
      <div class="head pane d3" data-pane="3" hidden>
        <div class="w2"><label>Term Of Payment (เงื่อนไขการชำระเงิน)</label><input id="term_payment"></div>
        <div class="w2"><label>Incoterms (เงื่อนไขการขนส่ง)</label><input id="incoterms"></div>
        <div class="w2"><label>Mode of Shipment (วิธีการขนส่ง)</label><input id="ship_mode"></div>
        <div class="w2"><label>Port of Loading (เมืองท่าต้นทางที่ส่งออก)</label><input id="port_loading"></div>
        <div class="w2"><label>Port of Discharge (เมืองท่าปลายทาง)</label><input id="port_discharge"></div>
        <div class="w2"><label>Country Of Origin (แหล่งกำเนิดสินค้า)</label><input id="origin_country"></div>
        <div class="xrow w6" title="AmnatPOS (ไม่มีใน SabuySoft): ข้อมูลที่พิมพ์บนใบกำกับภาษี"><label>ชื่อลูกค้าบนบิล</label><input id="d2name"><label>เลขผู้เสียภาษี</label><input id="bill_tax_id" maxlength="20"><label>สาขา</label><input id="bill_rd_branch" placeholder="สำนักงานใหญ่"><label>โทร</label><input id="bill_tel"></div>
        <div class="xrow w6" title="AmnatPOS (ไม่มีใน SabuySoft)"><label>ที่อยู่บนใบกำกับภาษี</label><input id="bill_address"></div>
      </div>
    </div>
    <div class="scan">
      <span>Product (รายการสินค้า)</span>
      <b>2] Auto Input =&gt;</b>
      <input id="auto" class="auto" autocomplete="off" title="สแกนบาร์โค้ด หรือพิมพ์ชื่อ/รหัสสินค้า แล้ว Enter (พิมพ์ 5*รหัส = 5 ชิ้น)">
      <button type="button" id="qtyBtn" class="brown">x [F3]จำนวน</button>
      <input id="qty" class="qty n" type="number" step="any" value="1">
      <button type="button" id="ldiscBtn" class="brown">[F8]ส่วนลด</button>
      <input id="ldisc" class="qty n" type="number" step="any" min="0" max="100" value="0"><span>%</span>
      <span class="count" id="count"></span>
    </div>
    <div class="lines"><table><thead><tr>
      <th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode</th><th>ชื่อสินค้า</th><th class="n">จำนวนขาย</th><th>หน่วย</th>
      <th class="n">ราคาก่อนลด</th><th class="n">ส่วนลด %</th><th class="n">ราคาหลังลด</th><th class="n">จำนวนเงิน</th><th>หมายเหตุ</th>
      <th>จำนวนเป็นทศนิยมได้</th><th class="n">Stock</th>${showCost ? '<th class="n">ราคาซื้อล่าสุด ก่อน Vat</th>' : ""}
    </tr></thead><tbody id="rows"></tbody></table></div>
    <div class="bottom">
      <div class="left">
        <div class="btnrow">
          <button type="button" id="addBtn" class="ic"><i class="g">+</i> Add (เพิ่มสินค้า)</button>
          <button type="button" id="addText" class="ic"><i class="g">+</i> Add Service</button>
          <button type="button" id="editBtn" class="ic"><i>✎</i> Edit</button>
          <button type="button" id="delBtn" class="ic"><i class="r">✕</i> Delete</button>
          <span class="box" id="units">0 Unit</span>
          <span class="box">0 Point</span>
          <span class="sp"></span>
          <button type="button" id="plusBtn" class="pm">+</button>
          <button type="button" id="minusBtn" class="pm">-</button>
        </div>
        <div class="btnrow">
          <button type="button" id="importBtn" class="ic"><i class="g">+</i> Import (นำเข้า)</button>
          <button type="button" id="refreshBtn" class="orange">Refresh Stock</button>
          <button type="button" id="lastPrice" class="pinkbtn">Last Sell Price</button>
          <div class="status" id="status"></div>
        </div>
        <div class="qbanner" id="qbanner" hidden>Quotation (เสนอราคา)</div>
        <div class="bigtotal" id="big">0.00</div>
      </div>
      <div class="right">
        <div class="sum">
          <span class="k">F11</span><span class="lb off">ลด Point</span><input value="0.00" disabled class="n blue"><span>Point</span><span class="v">0.00</span>
          <span class="k"></span><span class="lb off w3">ส่วนลด Promotion</span><span class="v">0.00</span>
          <span class="k"></span><span class="w3 c">จำนวนเงิน</span><span class="v" id="t_sub">0.00</span>
          <span class="k">F10</span><span class="lb off w3">ส่วนลด Coupon</span><span class="v">0.00</span>
          <span class="k">9)</span><span class="lb mag">ส่วนลด %</span><input id="dpct" class="n" type="number" step="any" min="0" max="100" value="${s.discount_pct}"><span>%</span><span class="v" id="t_dpct">0.00</span>
          <span class="k">0)</span><span class="lb mag">ส่วนลด เงินสด</span><input id="dcash" class="n" type="number" step="any" min="0" value="${s.discount_cash}"><span></span><span class="v" id="t_dcash">0.00</span>
          <span class="k"></span><span>Service Charge</span><input id="cpct" class="n" type="number" step="any" min="0" value="${s.charge_pct}"><span>%</span><span class="v" id="t_chg">0.00</span>
          <span class="k"></span><span class="c">รวมเป็นเงิน</span><button type="button" id="detailBtn" class="detail w2">Detail ...</button><span class="v" id="t_bv">0.00</span>
          <span class="k">Z)</span><span>VAT</span><input id="t_rate" class="n" disabled><span>%</span><span class="v" id="t_vat">0.00</span>
          <span class="grandlb">รวมทั้งสิ้น</span><div class="grand" id="t_total">0.00</div>
        </div>
        <div class="btns"><button type="button" id="saveBtn" class="okbtn">[F9] OK (Save)</button><button type="button" id="cancelBtn" class="cancelbtn">Cancel</button></div>
      </div>
    </div>
  </div>`;

  const rowsEl = $("#rows");
  const autoEl = $("#auto");
  const qtyEl = $("#qty");

  const priceFor = (line) => {
    const lvl = s.price_level;
    const src = line.unit && line.unit !== line.product.unit ? line.units.find((u) => u.name === line.unit) : line.product;
    if (!src) return 0;
    return src["price" + lvl] || src.price1 || 0;
  };
  const factorOf = (line) => {
    if (line.kind !== "product" || !line.unit || line.unit === line.product.unit) return 1;
    return line.units.find((u) => u.name === line.unit)?.factor || 1;
  };
  const lineCalc = (l) => {
    const price = l.price * (1 - (Number(l.disc_pct) || 0) / 100);
    return { price, amount: r2(l.qty * price) };
  };

  function totals() {
    const lines = s.lines.map((l) => ({ amount: lineCalc(l).amount, vat: l.kind === "text" ? l.vat !== false : l.product.vat }));
    const subtotal = r2(lines.reduce((a, l) => a + l.amount, 0));
    const vatableLines = r2(lines.filter((l) => l.vat).reduce((a, l) => a + l.amount, 0));
    const discount = r2((subtotal * (Number(s.discount_pct) || 0)) / 100 + (Number(s.discount_cash) || 0));
    const after = r2(subtotal - discount);
    const charge = r2((after * (Number(s.charge_pct) || 0)) / 100);
    const gross = r2(after + charge);
    const vatable = subtotal ? r2((vatableLines * gross) / subtotal) : 0;
    const rate = settings.vat_rate ?? 7;
    let vat = 0, before = gross, total = gross;
    if (s.vat_type === "exclude") { vat = r2((vatable * rate) / 100); total = r2(gross + vat); }
    else if (s.vat_type === "include") { vat = r2((vatable * rate) / (100 + rate)); before = r2(gross - vat); }
    const dpctAmt = r2((subtotal * (Number(s.discount_pct) || 0)) / 100);
    return { subtotal, discount, dpctAmt, dcash: r2(Number(s.discount_cash) || 0), charge, before, vat, total, rate };
  }

  function paintTotals() {
    const t = totals();
    $("#t_sub").textContent = fm(t.subtotal);
    $("#t_dpct").textContent = fm(t.dpctAmt);
    $("#t_dcash").textContent = fm(t.dcash);
    $("#t_chg").textContent = fm(t.charge);
    $("#t_bv").textContent = fm(t.before);
    $("#t_vat").textContent = fm(t.vat);
    $("#t_rate").value = s.vat_type === "none" ? "0.00" : fm(t.rate);
    $("#t_total").textContent = fm(t.total);
    $("#big").textContent = fm(t.total);
    $("#count").textContent = `${s.lines.length} รายการ`;
    $("#units").textContent = `${fq(s.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0))} Unit`;
    saveDraft();
  }

  let selIdx = -1; // selected grid row (Edit, Delete, +, -)
  const unitOf = (l) => (l.kind === "product" && l.unit !== l.product.unit ? l.units.find((u) => u.name === l.unit) : null);
  function paintRows(focusIndex) {
    if (selIdx >= s.lines.length) selIdx = s.lines.length - 1;
    rowsEl.innerHTML = s.lines
      .map((l, i) => {
        const c = lineCalc(l);
        const isP = l.kind === "product";
        const u = unitOf(l);
        const unitSel = isP
          ? `<select data-f="unit" data-i="${i}">${[{ name: l.product.unit, factor: 1 }, ...l.units]
              .map((x) => `<option ${x.name === l.unit ? "selected" : ""}>${esc(x.name)}</option>`)
              .join("")}</select>`
          : `<input data-f="unit" data-i="${i}" value="${esc(l.unit || "")}" style="width:70px">`;
        const stock = isP ? (l.product.branch_qty ?? l.product.stock_qty) / factorOf(l) : null;
        const cost = isP ? (l.product.last_buy_cost || 0) * factorOf(l) : null;
        return `<tr data-row="${i}" class="${i === selIdx ? "sel" : ""}">
          <td class="n">${i + 1}</td>
          <td class="n">${isP && l.product.legacy_pn ? l.product.legacy_pn.toLocaleString("en-US") : ""}</td>
          <td>${isP ? esc(l.product.code || "") : ""}</td>
          <td>${isP ? esc((u && u.barcode) || l.product.barcode || "") : ""}</td>
          <td class="nm">${isP ? esc(l.product.name) : `<input data-f="name" data-i="${i}" value="${esc(l.name)}">`}</td>
          <td class="n"><input type="number" step="${l.dec ? "any" : "1"}" min="0" data-f="qty" data-i="${i}" value="${Number(l.qty).toFixed(2)}" style="width:80px"></td>
          <td>${unitSel}</td>
          <td class="n"><input type="number" step="any" min="0" data-f="price" data-i="${i}" value="${Number(l.price).toFixed(2)}" style="width:90px"></td>
          <td class="n disc"><input type="number" step="any" min="0" max="100" data-f="disc_pct" data-i="${i}" value="${Number(l.disc_pct || 0).toFixed(2)}" style="width:64px" ${isP ? "" : "disabled"}></td>
          <td class="n after"><input type="number" step="any" min="0" data-f="after" data-i="${i}" value="${Number(c.price).toFixed(2)}" style="width:90px" ${isP ? "" : "disabled"}></td>
          <td class="n amt">${fm(c.amount)}</td>
          <td><input data-f="note" data-i="${i}" value="${esc(l.note || "")}" style="width:110px"></td>
          <td class="c">${isP ? `<input type="checkbox" data-f="dec" data-i="${i}" ${l.dec ? "checked" : ""}>` : ""}</td>
          <td class="n stk ${isP && stock < l.qty ? "low" : ""}">${isP ? fm(stock) : ""}</td>
          ${showCost ? `<td class="n">${isP ? fm(cost) : ""}</td>` : ""}</tr>`;
      })
      .join("");
    paintTotals();
    if (focusIndex !== undefined) rowsEl.querySelector(`[data-i="${focusIndex}"][data-f="qty"]`)?.focus();
  }
  const status = (text) => ($("#status").textContent = text);
  function selectRow(i) {
    selIdx = i;
    rowsEl.querySelectorAll("tr").forEach((tr) => tr.classList.toggle("sel", +tr.dataset.row === i));
  }
  const lineText = (l) => `${l.kind === "product" ? l.product.name : l.name} x ${fm(l.qty)} ${l.unit || ""}`;

  async function addProduct(product, unit, qty) {
    const [units, bq] = await Promise.all([loadUnits(product.id), sellBranch ? branchQty(product.id, sellBranch) : Promise.resolve(product.stock_qty)]);
    product.branch_qty = bq;
    const unitName = unit ? unit.name : product.unit;
    // same product + unit already on the bill: add qty (like the old program)
    const same = s.lines.find((l) => l.kind === "product" && l.product.id === product.id && l.unit === unitName);
    const ldisc = Number($("#ldisc").value) || 0;
    if (!product.allow_decimal && qty % 1 !== 0) toast(`${product.name} ตั้งไว้ว่าขายเป็นทศนิยมไม่ได้ ติ๊ก "จำนวนเป็นทศนิยมได้" ในบรรทัดถ้าจะขายเศษ`, "err");
    if (same) {
      same.qty = r2(Number(same.qty) + qty);
      if (ldisc) same.disc_pct = ldisc;
      selIdx = s.lines.indexOf(same);
    } else {
      const line = { kind: "product", product, units, unit: unitName, qty, price: 0, disc_pct: ldisc, note: "", dec: !!product.allow_decimal || qty % 1 !== 0 };
      line.price = priceFor(line);
      s.lines.push(line);
      selIdx = s.lines.length - 1;
      if (!line.price) toast(`${product.name} ยังไม่ได้ตั้งราคาขาย ${s.price_level}`, "err");
    }
    $("#ldisc").value = 0;
    status(`เพิ่มสินค้า ->${product.name} x ${fm(qty)} ${unitName}`);
    paintRows();
    rowsEl.parentElement.scrollTop = rowsEl.parentElement.scrollHeight;
  }

  async function onAuto() {
    let text = autoEl.value.trim();
    if (!text) return;
    // SabuySoft: "+15" Enter sets the quantity for the next scan; "*500" Enter adds a service line of 500
    const plus = text.match(/^\+\s*(\d+(?:\.\d+)?)$/);
    if (plus) { autoEl.value = ""; qtyEl.value = plus[1]; status(`จำนวน -> ${plus[1]}`); return; }
    const star = text.match(/^\*\s*(\d+(?:\.\d+)?)$/);
    if (star) {
      autoEl.value = "";
      const price = Number(star[1]);
      s.lines.push({ kind: "text", name: "ค่าบริการ", unit: "", qty: 1, price, disc_pct: 0, vat: true, note: "" });
      selIdx = s.lines.length - 1;
      status(`เพิ่มบริการ -> ${fm(price)}`);
      paintRows();
      return;
    }
    let qty = Number(qtyEl.value) || 1;
    // "5*8850001" = 5 pieces of that barcode
    const m = text.match(/^(\d+(?:\.\d+)?)\s*[*xX]\s*(.+)$/);
    if (m) {
      qty = Number(m[1]);
      text = m[2];
    }
    autoEl.value = "";
    const hit = await findByCode(text);
    if (hit) {
      await addProduct(hit.product, hit.unit, qty);
    } else {
      const p = await pickProduct(text);
      if (p) await addProduct(p, null, qty);
    }
    qtyEl.value = 1;
    autoEl.focus();
  }

  async function logRemoved(lines) {
    for (const l of lines) {
      if (l.kind !== "product") continue;
      const c = lineCalc(l);
      col("pos_removed_lines")
        .create({ user: auth.user.id, branch: auth.user.branch, product: l.product.id, name: l.product.name, unit: l.unit, qty: l.qty, price: c.price, amount: c.amount })
        .catch(() => {});
    }
  }

  async function chooseCustomer() {
    const c = await pickContact("customers", "เลือกลูกค้า");
    if (!c) return;
    setCustomer(c);
  }
  function setCustomer(c) {
    s.customer = c;
    s.customer_name = c ? c.name : "เงินสด";
    if (c) {
      s.price_level = c.price_level || 1;
      s.credit_days = c.credit_days || 0;
      if (c.discount_pct) s.discount_pct = c.discount_pct;
      if (c.tax_id) s.doc_type = "iv";
    } else {
      s.price_level = 1;
      s.credit_days = 0;
    }
    s.bill_tax_id = c?.tax_id || "";
    s.bill_rd_branch = c?.tax_id ? c.rd_branch || "สำนักงานใหญ่" : "";
    s.bill_address = c ? [c.address, c.sub_district, c.district, c.province, c.zipcode].filter(Boolean).join(" ") : "";
    s.bill_tel = c ? c.tel || c.mobile || "" : "";
    s.ship_address = ""; s.ship_contact = ""; s.ship_tel = "";
    $("#cust").value = s.customer_name;
    $("#lvl").value = s.price_level;
    $("#credit").value = s.credit_days;
    $("#dpct").value = s.discount_pct;
    paintMember();
    paintDetails();
    loadShipAddrs(true);
    status(c ? `ลูกค้า -> ${c.name}` : "ลูกค้าเงินสด");
    repriceAll();
  }
  // a member customer: the level shows above the name (SabuySoft), with the expiry date
  function paintMember() {
    const c = s.customer;
    const lv = c?.member_level || "";
    const exp = c?.member_expire ? String(c.member_expire).slice(0, 10) : "";
    const expired = exp && exp < new Date().toISOString().slice(0, 10);
    $("#mlevel").textContent = lv ? `สมาชิกระดับ ${lv}${expired ? " (หมดอายุแล้ว)" : ""}` : "";
    $("#mlevel").title = exp ? `หมดอายุ ${exp}` : "";
  }
  // Detail 2 / Detail 3 fields <-> state
  const DETAIL = ["bill_tax_id", "bill_rd_branch", "bill_address", "bill_tel", "ship_address", "ship_contact", "ship_tel", "ship_date", "ship_note", "term_payment", "incoterms", "ship_mode", "port_loading", "port_discharge", "origin_country"];
  function paintDetails() {
    for (const k of DETAIL) $("#" + k).value = s[k] || "";
    $("#d2name").value = s.customer_name;
    // Delivery: the customer's own delivery (Data > Customer) is offered and chosen by default
    const dv = s.delivery ?? s.customer?.delivery ?? "";
    const opts = [...new Set([s.customer?.delivery, dv, ...deliveries.map((x) => x.name)].filter(Boolean))];
    $("#delivery").innerHTML = `<option value="">- ไม่ระบุการขนส่ง -</option>` + opts.map((o) => `<option ${o === dv ? "selected" : ""}>${esc(o)}</option>`).join("");
    if (s.salesperson && $("#salesperson").querySelector(`option[value="${s.salesperson}"]`)) $("#salesperson").value = s.salesperson;
  }
  // Shipping address: the same picker in Detail 1 (shown once a customer is chosen) and Detail 2
  let shipAddrs = [];
  const shipText = (a) => [a.label, a.address, a.contact && "ผู้ติดต่อ " + a.contact, a.tel && "โทร " + a.tel].filter(Boolean).join(" · ");
  function useShip(a) {
    s.ship_address = a?.address || ""; s.ship_contact = a?.contact || ""; s.ship_tel = a?.tel || "";
    paintDetails();
    paintShip();
    saveDraft();
  }
  // the customer's address this bill is sent to (-1 = none of them)
  const shipIndex = () => {
    const same = (a) => a.address && a.address === s.ship_address;
    const exact = shipAddrs.findIndex((a) => same(a) && (a.contact || "") === (s.ship_contact || "") && (a.tel || "") === (s.ship_tel || ""));
    return exact >= 0 ? exact : shipAddrs.findIndex(same);
  };
  function paintShip() {
    const i = shipIndex();
    const typed = i < 0 && s.ship_address; // typed in Detail 2, or an old bill whose address has changed since
    const html = `<option value="">- จัดส่งที่เดียวกับที่อยู่ลูกค้าที่ใช้เปิดบิล -</option>` + shipAddrs.map((a, n) => `<option value="${n}">${a.use_default ? "★ " : ""}${esc(shipText(a))}</option>`).join("") +
      (typed ? `<option value="typed">(เฉพาะบิลนี้) ${esc(s.ship_address)}</option>` : "");
    $$(".sell .shipsel").forEach((el) => {
      el.innerHTML = html;
      el.value = typed ? "typed" : i < 0 ? "" : String(i);
      el.title = s.ship_address;
    });
    $("#shipRow").hidden = !s.customer;
    $("#shipEdit").disabled = i < 0;
  }
  // pick = true when a customer was just chosen: their ใช้บ่อย (default) shipping address is used (SabuySoft)
  async function loadShipAddrs(pick = false) {
    const cid = s.customer?.id;
    shipAddrs = [];
    paintShip();
    if (!cid) return;
    const list = await col("customer_addresses").all({ filter: `customer = ${q(cid)} && active = true`, sort: "-use_default,legacy_id" }).catch((err) => { toast(err.message, "err"); return []; });
    if (s.customer?.id !== cid || !$("#shipRow")) return; // another customer or page was opened meanwhile
    shipAddrs = list;
    const def = pick && list.find((a) => a.use_default);
    if (def) useShip(def);
    else paintShip();
  }
  // add (a = null) or edit one of the customer's shipping addresses here; it is saved to the customer and used for this bill
  async function editShip(a) {
    const c = s.customer;
    if (!c) return toast("เลือกลูกค้าก่อน", "err");
    if (!auth.can("AddCustomer") && !auth.can("EditCustomer")) return toast("ไม่มีสิทธิ์เพิ่มหรือแก้ไขข้อมูลลูกค้า", "err");
    const saved = await dialog({
      title: `${a ? "แก้ไข" : "เพิ่ม"}ที่อยู่จัดส่ง: ${c.name}`,
      body: `<label>ที่อยู่จัดส่ง<textarea name="address" rows="3" maxlength="1000" required autofocus>${esc(a?.address || "")}</textarea></label>
        <div class="g2"><label>ผู้ติดต่อ<input name="contact" maxlength="200" value="${esc(a?.contact || "")}"></label><label>โทร<input name="tel" maxlength="100" value="${esc(a?.tel || "")}"></label></div>
        <label class="chk"><input type="checkbox" name="def" ${(a ? a.use_default : !shipAddrs.some((x) => x.use_default)) ? "checked" : ""}> ใช้บ่อย (เลือกให้เองทุกครั้งที่ขายลูกค้าคนนี้)</label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const v = (n) => $(`[name=${n}]`, dlg).value.trim();
        const body = { address: v("address"), contact: v("contact"), tel: v("tel"), use_default: $("[name=def]", dlg).checked };
        if (!body.address) { toast("ใส่ที่อยู่จัดส่งก่อน", "err"); return false; }
        const addrs = col("customer_addresses");
        let rec;
        if (a) rec = await addrs.update(a.id, body);
        else {
          const last = await addrs.first(`customer = ${q(c.id)}`, { sort: "-legacy_id" }); // cancelled ones count too
          rec = await addrs.create({ customer: c.id, active: true, legacy_id: (last?.legacy_id || 0) + 1, ...body });
        }
        if (body.use_default) for (const x of shipAddrs.filter((x) => x.use_default && x.id !== rec.id)) await addrs.update(x.id, { use_default: false });
        return rec;
      },
    });
    if (!saved || s.customer?.id !== c.id) return;
    useShip(saved);
    await loadShipAddrs();
    status(`${a ? "แก้ไข" : "เพิ่ม"}ที่อยู่จัดส่งแล้ว`);
    autoEl.focus();
  }
  // [F4] Barcode ลูกค้า: scan or type the customer's barcode / code
  async function customerByCode() {
    const c = await dialog({
      title: "[F4] Barcode ลูกค้า",
      body: `<label>สแกนบาร์โค้ด หรือพิมพ์รหัสลูกค้า<input id="ccode" required autofocus autocomplete="off"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ตกลง", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const v = $("#ccode", dlg).value.trim();
        const hit = await col("customers").first(`active = true && (barcode = ${q(v)} || code = ${q(v)})`);
        if (!hit) { toast("ไม่พบลูกค้ารหัสนี้", "err"); return false; }
        return hit;
      },
    });
    if (c) setCustomer(c);
    autoEl.focus();
  }
  function repriceAll() {
    s.lines.forEach((l) => {
      if (l.kind === "product") l.price = priceFor(l);
    });
    paintRows();
  }

  async function hotProducts() {
    const hot = await col("products").list({ filter: "active = true && hot = true", sort: "name", perPage: 100, skipTotal: 1 });
    if (!hot.items.length) return toast("ยังไม่ได้ตั้งสินค้าขายดี (ติ๊ก 'สินค้าขายดี' ในหน้าข้อมูลสินค้า)");
    let chosen = null;
    await dialog({
      title: "สินค้าขายดี",
      wide: true,
      body: `<div class="hot">${hot.items.map((p, i) => `<button type="button" data-i="${i}">${esc(p.name)}<br><b>${fm(p.price1)}</b></button>`).join("")}</div>`,
      onOpen(dlg) {
        dlg.querySelector(".hot").addEventListener("click", (e) => {
          const b = e.target.closest("[data-i]");
          if (b) {
            chosen = hot.items[+b.dataset.i];
            dlg.querySelector(".dlg-btns button").click();
          }
        });
      },
    });
    if (chosen) await addProduct(chosen, null, Number(qtyEl.value) || 1);
    autoEl.focus();
  }

  async function lastPrice() {
    const l = s.lines[selIdx] || s.lines[s.lines.length - 1];
    if (!l || l.kind !== "product") return toast("เลือกบรรทัดสินค้าก่อน แล้วกด Last Sell Price");
    const filter = `product = ${q(l.product.id)} && sale.status = "active"` + (s.customer ? ` && sale.customer = ${q(s.customer.id)}` : "");
    const r = await col("sale_items").list({ filter, sort: "-created", perPage: 5, skipTotal: 1, expand: "sale" }); // the last 5 prices (SabuySoft)
    await dialog({
      title: `ราคาขายล่าสุด: ${l.product.name}${s.customer ? " ให้ " + s.customer.name : ""}`,
      wide: true,
      body: r.items.length
        ? `<table><tr><th>วันที่</th><th>บิล</th><th>ลูกค้า</th><th class="n">จำนวน</th><th>หน่วย</th><th class="n">ราคา</th></tr>${r.items
            .map((i) => `<tr><td>${esc((i.expand?.sale?.date || "").slice(0, 10))}</td><td>${esc(i.expand?.sale?.doc_no)}</td><td>${esc(i.expand?.sale?.customer_name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td></tr>`)
            .join("")}</table>`
        : "<p>ยังไม่เคยขาย</p>",
    });
  }

  // Add Service: pick from Data > Service (บริการ), price by the bill's price level; the amount can be changed
  async function addText() {
    // Select Service like SabuySoft; the price follows the bill's price level and can be changed in the grid
    // several services can be picked before Close (SabuySoft)
    await pickService({
      onPick: (v) => {
        const lvl = s.price_level || 1;
        const price = v["price" + lvl] || v.price1 || 0;
        s.lines.push({ kind: "text", name: v.name, unit: "", qty: 1, price, disc_pct: 0, vat: true, note: "" });
        selIdx = s.lines.length - 1;
        status(`เพิ่มบริการ ->${v.name} ${fm(price)}`);
        paintRows();
      },
    });
    autoEl.focus();
  }

  async function save() {
    if (!s.lines.length) return toast("ยังไม่มีรายการสินค้า", "err");
    const bad = s.lines.find((l) => !(Number(l.qty) > 0));
    if (bad) return toast("จำนวนต้องมากกว่า 0", "err");
    const frac = s.lines.find((l) => l.kind === "product" && !l.dec && Number(l.qty) % 1 !== 0);
    if (frac) return toast(`${frac.product.name}: จำนวนเป็นเศษ ติ๊ก "จำนวนเป็นทศนิยมได้" ก่อน`, "err");
    const t = totals();
    const docBody = () => ({
      mode: s.mode,
      from_quote: fromQuote?.id,
      branch: sellBranch,
      customer: s.customer?.id || "",
      customer_name: s.customer_name,
      vat_type: s.vat_type,
      price_level: s.price_level,
      credit_days: s.credit_days,
      doc_type: s.bill_tax_id ? "iv" : "abb", // full tax invoice when the bill carries a tax id
      po_no: s.po_no,
      comment: s.comment,
      discount_pct: s.discount_pct,
      discount_cash: s.discount_cash,
      charge_pct: s.charge_pct,
      ...Object.fromEntries(DETAIL.map((k) => [k, s[k] || ""])),
      delivery: s.delivery ?? s.customer?.delivery ?? "",
      salesperson: $("#salesperson").value || auth.user?.id,
      ship_date: s.ship_date ? new Date(s.ship_date + "T00:00:00").toISOString() : "",
      replaces: editing?.id,
      doc_no: $("#autono").checked ? "" : $("#docno").value.trim(),
      date: auth.can("ChangeSellDate") && dateTouched && $("#billdate").value ? new Date($("#billdate").value).toISOString() : undefined,
      lines: s.lines.map((l) =>
        l.kind === "text"
          ? { kind: "text", name: l.name, unit: l.unit, qty: Number(l.qty), price: Number(l.price), vat: l.vat !== false, note: l.note }
          : { kind: "product", product: l.product.id, unit: l.unit, qty: Number(l.qty), price: Number(l.price), disc_pct: Number(l.disc_pct) || 0, note: l.note }
      ),
    });
    if (s.mode === "delivery" && !s.customer && (!s.customer_name || s.customer_name === "เงินสด")) return toast("ใบส่งของต้องเลือกลูกค้า (F4)", "err");
    if (s.mode === "quote") {
      const qr = await dialog({
        title: `บันทึกใบเสนอราคา ${fm(t.total)} บาท`,
        body: `<label>ยืนราคา (วัน)<input id="vd" type="number" min="1" value="${(editing || fromQuote)?.quote_days || 30}" autofocus></label>
          <label>Contact Name (ชื่อผู้ติดต่อ)<input id="ctn" value="${esc((editing || fromQuote)?.contact_name || "")}"></label>
          ${select("พิมพ์", "print", [["quote", "ใบเสนอราคา A4"], ["none", "ไม่พิมพ์"]], "quote", 'id="pr"')}`,
        buttons: [{ label: "กลับไปแก้ไข", value: null }, { label: "บันทึก", value: "ok", cls: "p", submit: true }],
        onSubmit: async (dlg) => {
          const res = await api("/pos/sales", { method: "POST", body: { ...docBody(), valid_days: Number($("#vd", dlg).value) || 30, contact_name: $("#ctn", dlg).value.trim() } });
          return { res, print: $("#pr", dlg).value };
        },
      });
      if (!qr) return autoEl.focus();
      toast(`บันทึกใบเสนอราคา ${qr.res.doc_no} แล้ว`, "ok");
      if (qr.print !== "none") await printSale(qr.res.id, "invoice");
      return afterSave();
    }
    const delivery = s.mode === "delivery";
    const pay = await dialog({
      title: `รับชำระเงิน ${fm(t.total)} บาท`,
      body: `${select("วิธีชำระ", "pay_method", PAY_METHODS, s.credit_days || delivery ? "credit" : "cash", 'id="pm"')}
        <label>รับเงิน<input id="recv" type="number" step="any" min="0" value="${t.total}" style="font-size:28px" autofocus></label>
        <div style="font-size:24px">เงินทอน <b id="chg">0.00</b></div>
        <div class="g2">${select("พิมพ์", "print", [["receipt", "ใบเสร็จ (เครื่องพิมพ์สลิป)"], ["invoice", "ใบกำกับภาษี A4"], ["none", "ไม่พิมพ์"]], s.doc_type === "iv" || delivery ? "invoice" : "receipt", 'id="pr"')}
        ${select("ขนาดสลิป", "paper", [["80", "80 มม."], ["58", "58 มม."]], paper.get(), 'id="pp"')}</div>`,
      buttons: [{ label: "กลับไปแก้ไข", value: null }, { label: "บันทึก (Enter)", value: "ok", cls: "p", submit: true }],
      onOpen(dlg) {
        const upd = () => {
          const cash = $("#pm", dlg).value === "cash";
          $("#recv", dlg).disabled = !cash;
          $("#chg", dlg).textContent = cash ? fm(Number($("#recv", dlg).value) - t.total) : "-";
        };
        $("#recv", dlg).addEventListener("input", upd);
        $("#pm", dlg).addEventListener("change", upd);
        upd();
      },
      onSubmit: async (dlg) => {
        const pay_method = $("#pm", dlg).value;
        const cash_received = Number($("#recv", dlg).value);
        if (pay_method === "cash" && cash_received < t.total) {
          toast("รับเงินน้อยกว่ายอดรวม", "err");
          return false;
        }
        paper.set($("#pp", dlg).value);
        const body = { ...docBody(), pay_method, cash_received };
        const res = await api("/pos/sales", { method: "POST", body });
        return { res, print: $("#pr", dlg).value };
      },
    });
    if (!pay) return autoEl.focus();
    toast(`บันทึกบิล ${pay.res.doc_no} แล้ว${pay.res.change ? " เงินทอน " + fm(pay.res.change) : ""}`, "ok");
    if (pay.print !== "none") await printSale(pay.res.id, pay.print);
    afterSave();
  }

  function afterSave() {
    if (myTab) localStorage.removeItem(draftKey(myTab));
    // a finished bill closes its page when other sell pages are open; the last page stays, empty
    if (myTab && !fromQuote && !editing && tabs.open.length > 1) {
      tabs.open = tabs.open.filter((n) => n !== myTab);
      tabs.active = tabs.open[0];
      saveTabs(tabs);
      location.replace(tabHash(tabs.active));
      return;
    }
    if (fromQuote) {
      location.hash = "#/sell";
      return;
    }
    if (editing) {
      location.hash = "#/sales";
      return;
    }
    s = Object.assign(blank(), { mode: s.mode }); // keep making the same kind of document
    $("#autono").checked = true;
    $("#docno").disabled = true;
    $("#docno").value = "";
    resetHeader();
    paintRows();
    autoEl.focus();
  }

  function resetHeader() {
    $("#cust").value = s.customer_name;
    paintVat();
    paintMode();
    $("#lvl").value = s.price_level;
    $("#credit").value = s.credit_days;
    $("#po").value = s.po_no;
    $("#comment").value = s.comment;
    $("#dpct").value = s.discount_pct;
    $("#dcash").value = s.discount_cash;
    $("#cpct").value = s.charge_pct;
    if (!editing) { dateTouched = false; $("#billdate").value = localDT(new Date().toISOString()); }
    paintMember();
    paintDetails();
    loadShipAddrs();
    status("");
    paintMode();
    if (!editing) s.branch = sellBranch = workId;
    applyShop();
  }

  // ---------- events ----------
  autoEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onAuto().catch((err) => toast(err.message, "err"));
    }
  });
  qtyEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      autoEl.focus();
    }
  });
  rowsEl.addEventListener("change", (e) => {
    const el = e.target;
    const i = el.dataset.i;
    if (i === undefined) return;
    const l = s.lines[+i];
    const f = el.dataset.f;
    if (f === "after") {
      // ราคาหลังลด typed in: work out the discount % from the price (a higher price just becomes the price)
      const v = Math.max(0, Number(el.value) || 0);
      if (v >= l.price || !(l.price > 0)) { l.price = v; l.disc_pct = 0; }
      else l.disc_pct = (1 - v / l.price) * 100;
    } else if (["qty", "price", "disc_pct"].includes(f)) l[f] = Number(el.value) || 0;
    else if (f === "dec") l.dec = el.checked;
    else l[f] = el.value;
    if (f === "qty" && !l.dec && l.qty % 1 !== 0) toast("บรรทัดนี้ขายเป็นทศนิยมไม่ได้ ติ๊ก \"จำนวนเป็นทศนิยมได้\" ก่อน", "err");
    selIdx = +i;
    if (f === "unit" && l.kind === "product") l.price = priceFor(l);
    if (f === "price" && l.kind === "product") {
      const src = l.unit !== l.product.unit ? l.units.find((u) => u.name === l.unit) : l.product;
      if (src?.min_price && l.price < src.min_price) toast(`ต่ำกว่าราคาขั้นต่ำ ${fm(src.min_price)}`, "err");
    }
    paintRows();
    goNext();
  });
  // Enter in a bill line: จำนวนขาย -> ราคาก่อนลด -> ส่วนลด % -> ราคาหลังลด -> จำนวนขาย of the next line;
  // after the last line, back to Auto Input for the next product
  const ORDER = ["qty", "price", "disc_pct", "after"];
  let nextFocus = null;
  const goNext = () => {
    if (!nextFocus) return;
    const { i, f } = nextFocus;
    nextFocus = null;
    const el = rowsEl.querySelector(`[data-i="${i}"][data-f="${f}"]`);
    if (!el) return autoEl.focus();
    el.focus();
    el.select?.();
  };
  rowsEl.addEventListener("keydown", (e) => {
    const el = e.target;
    if (e.key !== "Enter" || !ORDER.includes(el.dataset?.f)) return;
    e.preventDefault();
    const i = +el.dataset.i;
    const enabled = (row, f) => { const x = rowsEl.querySelector(`[data-i="${row}"][data-f="${f}"]`); return x && !x.disabled; };
    let row = i, k = ORDER.indexOf(el.dataset.f);
    do { k++; if (k >= ORDER.length) { k = 0; row++; } } while (row < s.lines.length && !enabled(row, ORDER[k]));
    nextFocus = row < s.lines.length ? { i: row, f: ORDER[k] } : { i: -1, f: "" };
    if (el.value !== el.defaultValue) el.blur(); // the browser's own change event saves it, repaints, then moves on
    else goNext();
  });
  rowsEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (tr) selectRow(+tr.dataset.row);
  });
  rowsEl.addEventListener("focusin", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (tr) selectRow(+tr.dataset.row);
  });
  const needSel = () => {
    if (s.lines[selIdx]) return s.lines[selIdx];
    toast("คลิกเลือกบรรทัดก่อน", "err");
    return null;
  };
  function deleteSel() {
    const l = needSel();
    if (!l) return;
    s.lines.splice(selIdx, 1);
    logRemoved([l]);
    status(`ลบรายการ ->${lineText(l)}`);
    paintRows();
  }
  function stepQty(d) {
    const l = needSel();
    if (!l) return;
    l.qty = r2(Math.max(0, Number(l.qty) + d));
    if (!l.qty) return deleteSel();
    status(`${d > 0 ? "เพิ่ม" : "ลด"}จำนวน ->${lineText(l)}`);
    paintRows();
  }
  // Edit (แก้ไข) like SabuySoft: name (service), quantity, unit [F2], price before discount, discount %
  async function editSel() {
    const l = needSel();
    if (!l) return;
    const i = selIdx;
    const isP = l.kind === "product";
    const unitOpts = isP ? [{ name: l.product.unit, factor: 1 }, ...l.units] : [];
    const r = await dialog({
      title: `Edit (แก้ไข): ${isP ? l.product.name : l.name}`,
      body: `<div class="g2">${isP ? "" : `<label style="grid-column:1/-1">ชื่อบริการที่จะขาย<input name="name" value="${esc(l.name)}" required></label>`}
        <label>จำนวนขาย<input name="qty" type="number" step="any" min="0" value="${l.qty}" autofocus></label>
        <label>หน่วย [F2]${isP ? `<select name="unit">${unitOpts.map((x) => `<option ${x.name === l.unit ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : `<input name="unit" value="${esc(l.unit || "")}">`}</label>
        <label>ราคาก่อนลด<input name="price" type="number" step="any" min="0" value="${l.price}"></label>
        <label>ส่วนลด %<input name="disc_pct" type="number" step="any" min="0" max="100" value="${l.disc_pct || 0}" ${isP ? "" : "disabled"}></label>
        <label style="grid-column:1/-1">หมายเหตุ<input name="note" value="${esc(l.note || "")}"></label></div>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ตกลง", cls: "p", submit: true }],
      onOpen(dlg) {
        // F2 jumps to the unit box; a new unit brings that unit's price
        dlg.addEventListener("keydown", (e) => { if (e.key === "F2") { e.preventDefault(); e.stopPropagation(); $("[name=unit]", dlg).focus(); } });
        if (isP) $("[name=unit]", dlg).addEventListener("change", (e) => { $("[name=price]", dlg).value = priceFor({ ...l, unit: e.target.value }); });
      },
      onSubmit: (dlg) => ({
        ...(isP ? {} : { name: $("[name=name]", dlg).value.trim() || l.name }),
        unit: $("[name=unit]", dlg).value,
        qty: Number($("[name=qty]", dlg).value) || 0,
        price: Number($("[name=price]", dlg).value) || 0,
        disc_pct: Number($("[name=disc_pct]", dlg).value) || 0,
        note: $("[name=note]", dlg).value,
      }),
    });
    if (!r) return;
    Object.assign(l, r);
    status(`แก้ไข ->${lineText(l)}`);
    paintRows(i);
  }
  async function refreshStock() {
    const ps = s.lines.filter((l) => l.kind === "product");
    await Promise.all(ps.map(async (l) => {
      const [fresh, bq] = await Promise.all([col("products").get(l.product.id), branchQty(l.product.id, sellBranch)]);
      l.product = Object.assign(fresh, { branch_qty: bq });
    }));
    status(`Refresh Stock -> ${ps.length} รายการ`);
    paintRows();
  }
  $("#custBtn").addEventListener("click", chooseCustomer);
  $("#custCodeBtn").addEventListener("click", customerByCode);
  // a walk-in customer's name can be typed (for a tax invoice); a chosen customer keeps the record's name
  for (const id of ["cust", "d2name"]) {
    $("#" + id).addEventListener("change", (e) => {
      if (s.customer && e.target.value.trim() !== s.customer.name) setCustomer(null);
      s.customer_name = e.target.value.trim() || "เงินสด";
      $("#cust").value = $("#d2name").value = s.customer_name;
      saveDraft();
    });
  }
  for (const k of DETAIL) $("#" + k).addEventListener("change", (e) => { s[k] = e.target.value.trim(); saveDraft(); });
  $("#delivery").addEventListener("change", (e) => { s.delivery = e.target.value; saveDraft(); });
  $("#salesperson").addEventListener("change", (e) => { s.salesperson = e.target.value; saveDraft(); });
  // Delivery (Data > Domestic Delivery): every active one is offered in Detail 2
  col("deliveries").all({ filter: "active = true", sort: "name", fields: "name" }).then((list) => { deliveries = list; paintDetails(); }).catch(() => {});
  // Officer (พนักงานขาย): staff of the shop, the person logged in by default
  col("users").all({ filter: "active = true", sort: "name", fields: "id,name" }).then((list) => {
    const me = auth.user?.id;
    $("#salesperson").innerHTML = list.map((u) => `<option value="${esc(u.id)}" ${u.id === (s.salesperson || me) ? "selected" : ""}>${esc(u.name)}</option>`).join("") || `<option value="${esc(me)}">${esc(auth.user?.name || "")}</option>`;
  }).catch(() => {});
  $$(".sell .shipsel").forEach((el) => el.addEventListener("change", () => {
    if (el.value !== "typed") useShip(shipAddrs[el.value]);
  }));
  for (const k of ["ship_address", "ship_contact", "ship_tel"]) $("#" + k).addEventListener("change", paintShip);
  $("#shipAdd").addEventListener("click", () => editShip(null));
  $("#shipEdit").addEventListener("click", () => editShip(shipAddrs[shipIndex()]));
  // tabs Detail 1 / 2 / 3
  $$(".sell .tabs button").forEach((b) =>
    b.addEventListener("click", () => {
      $$(".sell .tabs button").forEach((x) => x.classList.toggle("on", x === b));
      $$(".sell .pane").forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
    })
  );
  // Import (นำเข้า): an earlier document by number. Copy its lines into this bill, edit it (with the right),
  // edit a quotation or turn it into a bill
  $("#importBtn").addEventListener("click", async () => {
    const rec = await dialog({
      title: "Import (นำเข้า) จากเอกสารเดิม",
      body: `<label>เลขที่บิล / ใบส่งของ / ใบเสนอราคา<input id="eno" required autofocus placeholder="เช่น IV691207-001, QT691208-003"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ค้นหา", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const doc = await col("sales").first(`doc_no = ${q($("#eno", dlg).value.trim())} && status != "replaced"`, { expand: "customer" });
        if (!doc) { toast("ไม่พบเอกสารนี้", "err"); return false; }
        return doc;
      },
    });
    if (!rec) return;
    const open = rec.status === "active" || rec.status === "quote";
    const btns = [{ label: "ยกเลิก", value: null }, { label: "คัดลอกรายการมาหน้านี้", value: "copy", cls: editing || fromQuote ? "p" : "" }];
    if (!editing && !fromQuote && open && (rec.status === "quote" || canEditBills)) btns.push({ label: rec.status === "quote" ? "แก้ไขใบเสนอราคา" : "แก้ไขบิลนี้", value: "edit" });
    if (!editing && !fromQuote && rec.status === "quote") btns.push({ label: "เปิดเป็นใบส่งของ", value: "do" }, { label: "เปิดเป็นบิลขาย", value: "bill", cls: "p" });
    const how = await dialog({
      title: `${rec.doc_no} · ${rec.customer_name}`,
      body: `<p>ยอด ${fm(rec.total)} บาท · สถานะ ${esc({ active: "ใช้งาน", quote: "ใบเสนอราคา", quote_used: "ใบเสนอราคาที่ใช้แล้ว", void: "ยกเลิกแล้ว" }[rec.status] || rec.status)}</p>
        <p class="mut">คัดลอกรายการ = เอาสินค้าในเอกสารนั้นมาใส่บิลนี้ ใช้ราคาเดิม เอกสารเดิมไม่เปลี่ยน</p>`,
      buttons: btns,
    });
    if (how === "edit") location.hash = `#/sell?edit=${rec.id}`;
    if (how === "bill") location.hash = `#/sell?quote=${rec.id}`;
    if (how === "do") location.hash = `#/sell?quote=${rec.id}&mode=delivery`;
    if (how !== "copy") return;
    const d = await loadDoc(rec);
    for (const l of d.lines) {
      if (l.kind === "product") l.product.branch_qty = await branchQty(l.product.id, sellBranch);
      s.lines.push(l);
    }
    if (!s.customer && rec.expand?.customer) setCustomer(rec.expand.customer);
    selIdx = s.lines.length - 1;
    status(`นำเข้า ${d.lines.length} รายการจาก ${rec.doc_no}`);
    paintRows();
  });
  // Add (เพิ่มสินค้า) like SabuySoft: pick several products one after another, then Close
  $("#addBtn").addEventListener("click", async () => {
    await pickProduct("", { onPick: (p) => addProduct(p, null, Number(qtyEl.value) || 1) });
    qtyEl.value = 1;
    autoEl.focus();
  });
  $("#editBtn").addEventListener("click", editSel);
  $("#delBtn").addEventListener("click", deleteSel);
  $("#plusBtn").addEventListener("click", () => stepQty(1));
  $("#minusBtn").addEventListener("click", () => stepQty(-1));
  $("#refreshBtn").addEventListener("click", () => refreshStock().catch((err) => toast(err.message, "err")));
  $("#qtyBtn").addEventListener("click", () => { qtyEl.focus(); qtyEl.select(); });
  $("#ldiscBtn").addEventListener("click", () => { $("#ldisc").focus(); $("#ldisc").select(); });
  $("#ldisc").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); autoEl.focus(); } });
  $("#detailBtn").addEventListener("click", () => {
    const t = totals();
    dialog({
      title: "รายละเอียดยอดเงิน",
      body: `<table class="kv">
        <tr><td>จำนวนเงิน</td><td class="n">${fm(t.subtotal)}</td></tr>
        <tr><td>ส่วนลด ${fq(s.discount_pct)}%</td><td class="n">${fm(t.dpctAmt)}</td></tr>
        <tr><td>ส่วนลดเงินสด</td><td class="n">${fm(t.dcash)}</td></tr>
        <tr><td>Service Charge ${fq(s.charge_pct)}%</td><td class="n">${fm(t.charge)}</td></tr>
        <tr><td>มูลค่าก่อน VAT</td><td class="n">${fm(t.before)}</td></tr>
        <tr><td>VAT ${s.vat_type === "none" ? "(ไม่คิดภาษี)" : fq(t.rate) + "% " + (s.vat_type === "include" ? "รวมใน" : "แยกนอก")}</td><td class="n">${fm(t.vat)}</td></tr>
        <tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${fm(t.total)}</b></td></tr></table>`,
    });
  });
  // VAT: none, or included in prices / added on top
  let lastKind = s.vat_type === "none" ? (settings.default_vat_type === "exclude" ? "exclude" : "include") : s.vat_type;
  function paintVat() {
    $("#hasvat").value = s.vat_type === "none" ? "no" : "yes";
    if (s.vat_type !== "none") lastKind = s.vat_type;
    $("#vatkind").value = lastKind;
    $("#vatkind").disabled = s.vat_type === "none" || $("#hasvat").disabled;
  }
  $("#hasvat").addEventListener("change", (e) => { s.vat_type = e.target.value === "yes" ? lastKind : "none"; paintVat(); paintTotals(); saveDraft(); });
  $("#vatkind").addEventListener("change", (e) => { s.vat_type = e.target.value; paintVat(); paintTotals(); saveDraft(); });
  // document kind: sale bill, delivery note, quotation
  const MODE_TEXT = { sale: "บิลขาย", delivery: "ใบส่งของ", quote: "ใบเสนอราคา" };
  // the kind of document comes from the menu (ขาย > ใบส่งของ / ใบเสนอราคา); the screen stays the same
  function paintMode() {
    app.querySelector(".sell")?.classList.toggle("qmode", s.mode === "quote");
    if ($("#qbanner")) $("#qbanner").hidden = s.mode !== "quote";
    if (s.mode !== "sale" || editing) status(editing ? `กำลังแก้ไข ${MODE_TEXT[s.mode]} ${editing.doc_no}` : `กำลังทำ ${MODE_TEXT[s.mode]}`);
  }
  // which shop sells: its stock, VAT registration and bill type
  let vatForced = false;
  async function applyShop() {
    const shop = blist.find((b) => b.id === sellBranch);
    const noVat = shop && shop.vat_registered === false;
    if (noVat) { s.vat_type = "none"; vatForced = true; }
    else if (vatForced) { s.vat_type = settings.default_vat_type || "include"; vatForced = false; }
    $("#hasvat").disabled = noVat;
    paintVat();
    paintTotals();
    await Promise.all(s.lines.filter((l) => l.kind === "product").map(async (l) => { l.product.branch_qty = await branchQty(l.product.id, sellBranch); }));
    paintRows();
  }
  $("#lvl").addEventListener("change", (e) => { s.price_level = Number(e.target.value); repriceAll(); });
  $("#credit").addEventListener("change", (e) => { s.credit_days = Number(e.target.value) || 0; saveDraft(); });
  $("#po").addEventListener("change", (e) => { s.po_no = e.target.value; saveDraft(); });
  $("#comment").addEventListener("change", (e) => { s.comment = e.target.value; saveDraft(); });
  for (const [id, k] of [["dpct", "discount_pct"], ["dcash", "discount_cash"], ["cpct", "charge_pct"]]) {
    $("#" + id).addEventListener("input", (e) => { s[k] = Number(e.target.value) || 0; paintTotals(); });
  }
  $("#autono").addEventListener("change", (e) => {
    $("#docno").disabled = e.target.checked;
    if (!e.target.checked) $("#docno").focus();
    else if (!editing) $("#docno").value = "";
  });
  $("#hotBtn").addEventListener("click", hotProducts);
  $("#addText").addEventListener("click", addText);
  $("#lastPrice").addEventListener("click", () => lastPrice().catch((err) => toast(err.message, "err")));
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  const clear = async () => {
    if (!s.lines.length) return;
    if (!(await confirmBox("ล้างรายการทั้งหมดในหน้าขาย?", "ล้าง"))) return;
    logRemoved(s.lines);
    s = blank();
    if (myTab) localStorage.removeItem(draftKey(myTab));
    resetHeader();
    paintRows();
    autoEl.focus();
  };
  $("#cancelBtn").addEventListener("click", () => (editing ? (location.hash = "#/sales") : clear()));

  // DateTime shows the clock until someone with the right changes it (delivery bills, back-dated edits)
  let dateTouched = !!editing;
  $("#billdate").addEventListener("change", () => (dateTouched = true));
  const clock = setInterval(() => { if (!$("#billdate")) return clearInterval(clock); if (!dateTouched && document.activeElement?.id !== "billdate") $("#billdate").value = localDT(new Date().toISOString()); }, 20000);
  // sell page tabs: หน้าขาย 1..5, the number shows which page is on screen
  function paintTabs() {
    const box = $("#btabs");
    if (!box) return;
    const fresh = loadTabs(); // another page of this browser may have changed the list
    tabs.open = fresh.open.includes(myTab) ? fresh.open : [...fresh.open, myTab].sort((a, b) => a - b);
    box.innerHTML =
      tabs.open
        .map((n) => {
          const d = n === myTab ? s : readDraft(n);
          const cnt = d?.lines?.length || 0;
          const tip = `หน้าขาย ${n}${d?.customer_name ? " · " + d.customer_name : ""} · ${cnt} รายการ${d?.mode === "quote" ? " · ใบเสนอราคา" : d?.mode === "delivery" ? " · ใบส่งของ" : ""}`;
          return `<span class="btab${n === myTab ? " on" : ""}" role="tab" aria-selected="${n === myTab}" data-btab="${n}" title="${esc(tip)}">
            <span class="bl">หน้าขาย ${n}${d?.mode === "quote" ? " (เสนอราคา)" : d?.mode === "delivery" ? " (ส่งของ)" : ""}</span>${cnt ? `<i class="bcnt">${cnt}</i>` : ""}${tabs.open.length > 1 ? `<b class="bx" data-bclose="${n}" title="ปิดหน้าขาย ${n}">×</b>` : ""}</span>`;
        })
        .join("") +
      `<button type="button" class="badd" id="btabAdd" ${tabs.open.length >= MAX_TABS ? "disabled" : ""} title="${tabs.open.length >= MAX_TABS ? `เปิดได้สูงสุด ${MAX_TABS} หน้า` : "เปิดหน้าขายใหม่ (บิลใหม่อีกหน้า)"}">+ เปิดหน้าขาย</button>`;
  }
  function goTab(n) {
    if (n === myTab) return autoEl.focus();
    saveDraft();
    tabs = loadTabs();
    if (!tabs.open.includes(n)) return;
    tabs.active = n;
    saveTabs(tabs);
    location.replace(tabHash(n));
  }
  function addTab() {
    saveDraft();
    tabs = loadTabs();
    const n = freeTab(tabs);
    if (!n) return toast(`เปิดได้สูงสุด ${MAX_TABS} หน้าขาย`, "err");
    localStorage.removeItem(draftKey(n));
    tabs.open = [...tabs.open, n].sort((a, b) => a - b);
    tabs.active = n;
    saveTabs(tabs);
    location.replace(`#/sell?tab=${n}`);
  }
  async function closeTab(n) {
    const lines = n === myTab ? s.lines : readDraft(n)?.lines || [];
    if (lines.length && !(await confirmBox(`ปิดหน้าขาย ${n}? รายการ ${lines.length} รายการในหน้านี้จะถูกล้าง`, "ปิดหน้าขาย"))) return;
    logRemoved(lines);
    localStorage.removeItem(draftKey(n));
    tabs = loadTabs();
    tabs.open = tabs.open.filter((x) => x !== n);
    if (!tabs.open.length) tabs.open = [1];
    if (n !== myTab) {
      saveTabs(tabs);
      paintTabs();
      return autoEl.focus();
    }
    tabs.active = tabs.open.filter((x) => x < n).pop() || tabs.open[0];
    saveTabs(tabs);
    location.replace(tabHash(tabs.active));
  }
  $("#btabs")?.addEventListener("click", (e) => {
    const x = e.target.closest("[data-bclose]");
    if (x) return closeTab(Number(x.dataset.bclose)).catch((err) => toast(err.message, "err"));
    if (e.target.closest("#btabAdd")) return addTab();
    const t = e.target.closest("[data-btab]");
    if (t) goTab(Number(t.dataset.btab));
  });
  // another browser tab/window of this machine opened or closed a sell page
  const onStorage = (e) => { if (e.key === TABS_KEY) paintTabs(); };
  window.addEventListener("storage", onStorage);

  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    // Alt+1..5: go to sell page 1..5
    if (myTab && e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      goTab(Number(e.key));
      return;
    }
    const map = {
      F3: () => { qtyEl.focus(); qtyEl.select(); },
      F4: customerByCode,
      F7: hotProducts,
      F8: () => { $("#ldisc").focus(); $("#ldisc").select(); },
      F10: () => toast("ส่วนลด Coupon ยังไม่เปิดใช้ (เฟส 3)"),
      F11: () => toast("ลด Point ยังไม่เปิดใช้ (เฟส 3)"),
      F9: () => save().catch((err) => toast(err.message, "err")),
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
      return;
    }
    // 9) ส่วนลด %  0) ส่วนลดเงินสด  Z) VAT: only when not typing in a field
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const jump = { 9: "#dpct", 0: "#dcash", z: "#hasvat", Z: "#hasvat" }[e.key];
    if (jump && !typing && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      $(jump).focus();
      $(jump).select?.();
    }
  };
  document.addEventListener("keydown", onKey);

  resetHeader();
  paintRows();
  paintTabs();
  // title line: which sell page is on screen
  if (myTab && $("#wtitle")?.textContent) {
    $("#wtitle").textContent = $("#wtitle").textContent.replace(/\]$/, ` · หน้าขาย ${myTab}]`);
    document.title = document.title.replace(/\]$/, ` · หน้าขาย ${myTab}]`);
  }
  autoEl.focus();
  if (editing) toast(`กำลังแก้ไขบิล ${editing.doc_no} บันทึกแล้วจะได้เลขเดิม (แก้ไขครั้งที่ ${editing.edit_count + 1})`);
  return () => { document.removeEventListener("keydown", onKey); window.removeEventListener("storage", onStorage); clearInterval(clock); };
}
