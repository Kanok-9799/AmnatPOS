// Sell screen. Layout and keys follow SabuySoft:
// yellow Auto Input for barcode/name, F3 qty, F4 customer, F7 hot products, F8 line discount %, F9 save.
import { api, auth, col, q } from "../api.js";
import { $, $$, esc, fm, fq, r2, dialog, confirmBox, toast, select, VAT_TYPES, PAY_METHODS } from "../ui.js";
import { findByCode, loadUnits, pickProduct, pickContact } from "../pick.js";
import { getSettings, printSale, paper } from "../print.js";
import { branches, myBranch, branchName, branchQty } from "../branch.js";

// ISO date -> value for <input type="datetime-local"> in local time
const localDT = (iso) => {
  const d = new Date(String(iso).replace(" ", "T"));
  const p = (x) => String(x).padStart(2, "0");
  return isNaN(d) ? "" : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const DRAFT_KEY = "amnatpos.sell.draft";

export async function render(app) {
  app.className = "full";
  const settings = await getSettings();
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const editId = qs.get("edit");
  const quoteId = qs.get("quote");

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
    for (const it of items) {
      if (it.kind === "text") {
        d.lines.push({ kind: "text", name: it.name, unit: it.unit, qty: it.qty, price: it.price_before_disc, disc_pct: 0, vat: it.vat, note: it.note });
      } else if (it.expand?.product) {
        const units = await loadUnits(it.product);
        d.lines.push({ kind: "product", product: it.expand.product, units, unit: it.unit, qty: it.qty, price: it.price_before_disc, disc_pct: it.disc_pct, note: it.note });
      }
    }
    return d;
  }
  let s = blank();
  let editing = null;
  let fromQuote = null; // quotation being turned into a bill
  const canEditBills = auth.isManager || !!auth.user?.can_edit_bills;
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
    s.mode = "sale";
  } else {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (d && d.lines?.length) s = Object.assign(blank(), d);
    } catch {}
  }

  const saveDraft = () => {
    if (!editing && !fromQuote) localStorage.setItem(DRAFT_KEY, JSON.stringify(s));
  };

  // the bill's branch: an edited bill keeps its own, a new bill uses the user's branch
  const blist = await branches();
  const ownId = (await myBranch())?.id || "";
  // staff may also sell in the name of a VAT-registered shop (customer wants a tax invoice)
  const shopChoices = editing ? blist.filter((b) => b.id === editing.branch) : blist.filter((b) => auth.isManager || b.id === ownId || (auth.user?.can_cross_shop && b.vat_registered));
  let sellBranch = (editing && editing.branch) || (shopChoices.some((b) => b.id === s.branch) ? s.branch : ownId);

  app.innerHTML = `<div class="sell">
    <div class="modes" role="group" aria-label="ประเภทเอกสาร">
      <button type="button" data-mode="sale">บิลขาย</button>
      <button type="button" data-mode="delivery">ใบส่งของ</button>
      <button type="button" data-mode="quote">ใบเสนอราคา</button>
      ${fromQuote ? `<span class="mut">เปิดบิลจากใบเสนอราคา <b>${esc(fromQuote.doc_no)}</b></span>` : ""}
    </div>
    <div class="head">
      ${blist.length > 1 ? `<label>ขายในนามร้าน<select id="shop" ${shopChoices.length < 2 ? "disabled" : ""}>${shopChoices.map((b) => `<option value="${b.id}" ${b.id === sellBranch ? "selected" : ""}>${esc(b.name)}${b.vat_registered ? "" : " (ไม่จด VAT)"}</option>`).join("")}</select></label>` : ""}
      <div class="w2"><label>ลูกค้า [F4]</label><div class="row" style="gap:4px"><input id="cust" readonly style="flex:1"><button id="custBtn" class="auto">เลือก</button><button id="custClr" class="auto" title="ลูกค้าเงินสด">×</button></div></div>
      <label>ภาษี<select id="hasvat"><option value="yes">มี VAT</option><option value="no">ไม่มี VAT</option></select></label>
      <label>คิด VAT แบบ<select id="vatkind"><option value="exclude">แยกนอก (บวก VAT เพิ่ม)</option><option value="include">รวมใน (ราคารวม VAT แล้ว)</option></select></label>
      ${select("ระดับราคา", "price_level", [1, 2, 3, 4, 5].map((n) => [n, "ราคาขาย " + n]), s.price_level, 'id="lvl"')}
      <label>เครดิต (วัน)<input id="credit" type="number" min="0" value="${s.credit_days}"></label>
      ${select("ประเภทเอกสาร", "doc_type", [["abb", "ใบกำกับอย่างย่อ (ABB)"], ["iv", "ใบกำกับภาษีเต็ม (IV)"]], s.doc_type, 'id="doctype"')}
      <label>เลขที่ PO<input id="po" value="${esc(s.po_no)}"></label>
      ${canEditBills ? `<label>วันที่/เวลาบิล<input id="billdate" type="datetime-local" value="${editing ? localDT(editing.date) : ""}" title="เว้นว่าง = เวลาตอนกดบันทึก"></label>` : ""}
      <div><label>${editing ? "กำลังแก้ไขบิล" : "เลขที่บิล"} <span style="float:right"><input type="checkbox" id="autono" ${editing ? "" : "checked"} style="width:auto;display:inline"> Auto</span></label><input id="docno" value="${editing ? esc(editing.doc_no) : ""}" placeholder="อัตโนมัติ" ${editing ? "" : "disabled"}></div>
      <label class="w3">หมายเหตุ<input id="comment" value="${esc(s.comment)}"></label>
    </div>
    <div class="scan">
      <b>Auto Input =&gt;</b>
      <input id="auto" class="auto" placeholder="สแกนบาร์โค้ด หรือพิมพ์ชื่อ/รหัสสินค้า แล้ว Enter" autocomplete="off">
      <label style="display:flex;align-items:center;gap:6px">x [F3] จำนวน<input id="qty" class="qty" type="number" step="any" value="1"></label>
      <button id="hotBtn">[F7] สินค้าขายดี</button>
      ${!editing && !fromQuote ? '<button id="editOld">เปิดเอกสารเดิม</button>' : ""}
      <span class="mut" id="count"></span>
    </div>
    <div class="lines"><table><thead><tr><th>ลำดับ</th><th>รหัสสินค้า</th><th>ชื่อสินค้า</th><th class="n">จำนวน</th><th>หน่วย</th><th class="n">ราคาก่อนลด</th><th class="n">ส่วนลด % [F8]</th><th class="n">ราคาหลังลด</th><th class="n">จำนวนเงิน</th><th>หมายเหตุ</th><th class="n">คงเหลือ</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="foot">
      <div style="display:grid;grid-template-rows:auto 1fr;gap:6px">
        <div class="actions">
          <button id="addText">+ เพิ่มค่าบริการ / ค่ารถ</button>
          <button id="lastPrice">ราคาขายล่าสุด</button>
          <button id="clearBtn" class="d">ล้างหน้าขาย</button>
          ${editing ? `<a href="#/sales" class="mut" style="align-self:center">ออกจากการแก้ไข</a>` : ""}
        </div>
        <div class="bigtotal" id="big">0.00</div>
      </div>
      <div class="sum">
        <span>จำนวนเงิน</span><span class="v" id="t_sub">0.00</span>
        <span>ส่วนลด %</span><input id="dpct" type="number" step="any" min="0" max="100" value="${s.discount_pct}">
        <span>ส่วนลด เงินสด</span><input id="dcash" type="number" step="any" min="0" value="${s.discount_cash}">
        <span>Service Charge %</span><input id="cpct" type="number" step="any" min="0" value="${s.charge_pct}">
        <span>รวมเป็นเงิน</span><span class="v" id="t_bv">0.00</span>
        <span>VAT <span id="t_rate"></span></span><span class="v" id="t_vat">0.00</span>
        <div class="grand" id="t_total">0.00</div>
        <div class="btns"><button id="saveBtn" class="p big">[F9] บันทึก</button><button id="cancelBtn" class="big">ยกเลิก</button></div>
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
    return { subtotal, discount, charge, before, vat, total, rate };
  }

  function paintTotals() {
    const t = totals();
    $("#t_sub").textContent = fm(t.subtotal);
    $("#t_bv").textContent = fm(t.before);
    $("#t_vat").textContent = fm(t.vat);
    $("#t_rate").textContent = s.vat_type === "none" ? "(ไม่คิด)" : `${t.rate}%`;
    $("#t_total").textContent = fm(t.total);
    $("#big").textContent = fm(t.total);
    $("#count").textContent = `${s.lines.length} รายการ`;
    saveDraft();
  }

  function paintRows(focusIndex) {
    rowsEl.innerHTML = s.lines
      .map((l, i) => {
        const c = lineCalc(l);
        const isP = l.kind === "product";
        const unitSel = isP
          ? `<select data-f="unit" data-i="${i}">${[{ name: l.product.unit, factor: 1 }, ...l.units]
              .map((u) => `<option ${u.name === l.unit ? "selected" : ""}>${esc(u.name)}</option>`)
              .join("")}</select>`
          : `<input data-f="unit" data-i="${i}" value="${esc(l.unit || "")}" style="width:70px">`;
        const stock = isP ? (l.product.branch_qty ?? l.product.stock_qty) / factorOf(l) : null;
        return `<tr>
          <td>${i + 1}</td>
          <td>${isP ? esc(l.product.code || l.product.barcode) : ""}</td>
          <td>${isP ? esc(l.product.name) : `<input data-f="name" data-i="${i}" value="${esc(l.name)}">`}</td>
          <td class="n"><input type="number" step="any" min="0" data-f="qty" data-i="${i}" value="${l.qty}" style="width:90px"></td>
          <td>${unitSel}</td>
          <td class="n"><input type="number" step="any" min="0" data-f="price" data-i="${i}" value="${l.price}" style="width:100px"></td>
          <td class="n disc"><input type="number" step="any" min="0" max="100" data-f="disc_pct" data-i="${i}" value="${l.disc_pct || 0}" style="width:70px" ${isP ? "" : "disabled"}></td>
          <td class="n">${fm(c.price)}</td>
          <td class="n amt">${fm(c.amount)}</td>
          <td><input data-f="note" data-i="${i}" value="${esc(l.note || "")}" style="width:120px"></td>
          <td class="n stk ${isP && stock < l.qty ? "low" : ""}">${isP ? fq(stock) : ""}</td>
          <td><button class="d" data-del="${i}" title="ลบรายการ">✕</button></td></tr>`;
      })
      .join("");
    paintTotals();
    if (focusIndex !== undefined) rowsEl.querySelector(`[data-i="${focusIndex}"][data-f="${focusIndex.f || "qty"}"]`)?.focus();
  }

  async function addProduct(product, unit, qty) {
    const [units, bq] = await Promise.all([loadUnits(product.id), sellBranch ? branchQty(product.id, sellBranch) : Promise.resolve(product.stock_qty)]);
    product.branch_qty = bq;
    const unitName = unit ? unit.name : product.unit;
    // same product + unit already on the bill: add qty (like the old program)
    const same = s.lines.find((l) => l.kind === "product" && l.product.id === product.id && l.unit === unitName);
    if (same) {
      same.qty = r2(Number(same.qty) + qty);
    } else {
      const line = { kind: "product", product, units, unit: unitName, qty, price: 0, disc_pct: 0, note: "" };
      line.price = priceFor(line);
      s.lines.push(line);
      if (!line.price) toast(`${product.name} ยังไม่ได้ตั้งราคาขาย ${s.price_level}`, "err");
    }
    paintRows();
    rowsEl.parentElement.scrollTop = rowsEl.parentElement.scrollHeight;
  }

  async function onAuto() {
    let text = autoEl.value.trim();
    if (!text) return;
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
    $("#cust").value = s.customer_name;
    $("#lvl").value = s.price_level;
    $("#credit").value = s.credit_days;
    $("#dpct").value = s.discount_pct;
    $("#doctype").value = s.doc_type;
    repriceAll();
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
    const l = s.lines[s.lines.length - 1];
    if (!l || l.kind !== "product") return toast("เพิ่มสินค้าก่อน แล้วกดดูราคาขายล่าสุดของรายการล่าสุด");
    const filter = `product = ${q(l.product.id)} && sale.status = "active"` + (s.customer ? ` && sale.customer = ${q(s.customer.id)}` : "");
    const r = await col("sale_items").list({ filter, sort: "-created", perPage: 10, skipTotal: 1, expand: "sale" });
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

  async function addText() {
    const r = await dialog({
      title: "เพิ่มค่าบริการ / ค่ารถ",
      body: `<label>รายการ<input name="name" value="ค่ารถ" required autofocus></label><div class="g2"><label>จำนวนเงิน<input name="price" type="number" step="any" min="0" required></label><label class="chk" style="align-self:end"><input name="vat" type="checkbox" checked> คิด VAT</label></div>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "เพิ่ม", value: "ok", cls: "p", submit: true }],
      onSubmit: (dlg) => ({ name: $("[name=name]", dlg).value.trim(), price: Number($("[name=price]", dlg).value), vat: $("[name=vat]", dlg).checked }),
    });
    if (r) {
      s.lines.push({ kind: "text", name: r.name, unit: "", qty: 1, price: r.price, disc_pct: 0, vat: r.vat, note: "" });
      paintRows();
    }
  }

  async function save() {
    if (!s.lines.length) return toast("ยังไม่มีรายการสินค้า", "err");
    const bad = s.lines.find((l) => !(Number(l.qty) > 0));
    if (bad) return toast("จำนวนต้องมากกว่า 0", "err");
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
      doc_type: s.doc_type,
      po_no: s.po_no,
      comment: s.comment,
      discount_pct: s.discount_pct,
      discount_cash: s.discount_cash,
      charge_pct: s.charge_pct,
      replaces: editing?.id,
      doc_no: $("#autono").checked ? "" : $("#docno").value.trim(),
      date: $("#billdate")?.value ? new Date($("#billdate").value).toISOString() : undefined,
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
        body: `<label>ยืนราคา (วัน)<input id="vd" type="number" min="1" value="30" autofocus></label>
          ${select("พิมพ์", "print", [["quote", "ใบเสนอราคา A4"], ["none", "ไม่พิมพ์"]], "quote", 'id="pr"')}`,
        buttons: [{ label: "กลับไปแก้ไข", value: null }, { label: "บันทึก", value: "ok", cls: "p", submit: true }],
        onSubmit: async (dlg) => {
          const res = await api("/pos/sales", { method: "POST", body: { ...docBody(), valid_days: Number($("#vd", dlg).value) || 30 } });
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
    localStorage.removeItem(DRAFT_KEY);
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
    $("#doctype").value = s.doc_type;
    $("#po").value = s.po_no;
    $("#comment").value = s.comment;
    $("#dpct").value = s.discount_pct;
    $("#dcash").value = s.discount_cash;
    $("#cpct").value = s.charge_pct;
    if ($("#billdate") && !editing) $("#billdate").value = "";
    if (!editing) sellBranch = shopChoices.some((b) => b.id === s.branch) ? s.branch : ownId;
    if ($("#shop")) $("#shop").value = sellBranch;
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
    if (["qty", "price", "disc_pct"].includes(f)) l[f] = Number(el.value) || 0;
    else l[f] = el.value;
    if (f === "unit" && l.kind === "product") l.price = priceFor(l);
    if (f === "price" && l.kind === "product") {
      const src = l.unit !== l.product.unit ? l.units.find((u) => u.name === l.unit) : l.product;
      if (src?.min_price && l.price < src.min_price) toast(`ต่ำกว่าราคาขั้นต่ำ ${fm(src.min_price)}`, "err");
    }
    paintRows();
  });
  rowsEl.addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del]");
    if (!del) return;
    const [removed] = s.lines.splice(+del.dataset.del, 1);
    logRemoved([removed]);
    paintRows();
  });
  $("#custBtn").addEventListener("click", chooseCustomer);
  $("#custClr").addEventListener("click", () => setCustomer(null));
  // open an earlier document by number: edit a bill (with the right), edit a quotation or turn it into a bill
  $("#editOld")?.addEventListener("click", async () => {
    const rec = await dialog({
      title: "เปิดเอกสารเดิม",
      body: `<label>เลขที่บิล / ใบส่งของ / ใบเสนอราคา<input id="eno" required autofocus placeholder="เช่น IV691207-001, QT691208-003"></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "เปิด", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const doc = await col("sales").first(`doc_no = ${q($("#eno", dlg).value.trim())} && (status = "active" || status = "quote")`);
        if (!doc) { toast("ไม่พบเอกสารนี้ (หรือถูกยกเลิก แก้ไข หรือใช้ไปแล้ว)", "err"); return false; }
        if (doc.status !== "quote" && !canEditBills) { toast("ไม่มีสิทธิ์แก้ไขบิล", "err"); return false; }
        return doc;
      },
    });
    if (!rec) return;
    if (rec.status !== "quote") return (location.hash = `#/sell?edit=${rec.id}`);
    const how = await dialog({
      title: `ใบเสนอราคา ${rec.doc_no}`,
      body: `<p>${esc(rec.customer_name)} · ${fm(rec.total)} บาท</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "แก้ไขใบเสนอราคา", value: "edit" }, { label: "เปิดเป็นบิลขาย / ใบส่งของ", value: "bill", cls: "p" }],
    });
    if (how === "edit") location.hash = `#/sell?edit=${rec.id}`;
    if (how === "bill") location.hash = `#/sell?quote=${rec.id}`;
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
  function paintMode() {
    $$(".sell .modes button").forEach((b) => {
      b.classList.toggle("on", b.dataset.mode === s.mode);
      b.disabled = !!editing && b.dataset.mode !== s.mode; // an edited document keeps its kind
    });
    $("#doctype").closest("label").style.visibility = s.mode === "sale" ? "" : "hidden";
    $("#saveBtn").textContent = s.mode === "quote" ? "[F9] บันทึกใบเสนอราคา" : s.mode === "delivery" ? "[F9] บันทึกใบส่งของ" : "[F9] บันทึก";
    $(".sell .head").classList.toggle("quote", s.mode === "quote");
  }
  $$(".sell .modes button").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.disabled) return;
      s.mode = b.dataset.mode;
      if (s.mode === "delivery" && !s.credit_days && s.customer?.credit_days) s.credit_days = s.customer.credit_days;
      paintMode();
      saveDraft();
    })
  );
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
    $("#doctype").disabled = noVat;
    $(".sell .head").classList.toggle("other-shop", sellBranch !== ownId);
    if ($("#shop")) $("#shop").title = sellBranch !== ownId ? "บิลนี้เป็นยอดขายและตัดสต็อกของร้าน " + (shop?.name || "") : "";
    await Promise.all(s.lines.filter((l) => l.kind === "product").map(async (l) => { l.product.branch_qty = await branchQty(l.product.id, sellBranch); }));
    paintRows();
  }
  $("#shop")?.addEventListener("change", async (e) => {
    sellBranch = e.target.value;
    s.branch = sellBranch;
    saveDraft();
    await applyShop();
    if (sellBranch !== ownId) toast("ขายในนามร้าน " + branchName(blist, sellBranch) + ": ตัดสต็อกและนับยอดขายที่ร้านนั้น");
  });
  $("#lvl").addEventListener("change", (e) => { s.price_level = Number(e.target.value); repriceAll(); });
  $("#credit").addEventListener("change", (e) => { s.credit_days = Number(e.target.value) || 0; saveDraft(); });
  $("#doctype").addEventListener("change", (e) => { s.doc_type = e.target.value; saveDraft(); });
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
    localStorage.removeItem(DRAFT_KEY);
    resetHeader();
    paintRows();
    autoEl.focus();
  };
  $("#clearBtn").addEventListener("click", clear);
  $("#cancelBtn").addEventListener("click", () => (editing ? (location.hash = "#/sales") : clear()));

  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    const map = {
      F3: () => { qtyEl.focus(); qtyEl.select(); },
      F4: chooseCustomer,
      F7: hotProducts,
      F8: () => {
        const last = rowsEl.querySelectorAll('[data-f="disc_pct"]');
        last[last.length - 1]?.focus();
      },
      F9: () => save().catch((err) => toast(err.message, "err")),
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
    }
  };
  document.addEventListener("keydown", onKey);

  resetHeader();
  paintRows();
  autoEl.focus();
  if (editing) toast(`กำลังแก้ไขบิล ${editing.doc_no} บันทึกแล้วจะได้เลขเดิม (แก้ไขครั้งที่ ${editing.edit_count + 1})`);
  return () => document.removeEventListener("keydown", onKey);
}
