// Buy (receive goods) and Buy View
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, utcStart, utcEnd, table, pager, dialog, toast, select, label, VAT_TYPES } from "../ui.js";
import { loadUnits, pickProduct, pickContact, findByCode } from "../pick.js";
import { branches, branchSelect } from "../branch.js";

export async function render(app) {
  if (!auth.can("Buy")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ซื้อสินค้า</p>");
  let s = { supplier: null, vat_type: "exclude", credit_days: 0, supplier_doc_no: "", date: ymd(), discount_pct: 0, discount_cash: 0, paid: false, comment: "", lines: [] };
  const bsel = (await branches()).length > 1 ? await branchSelect("รับเข้าสาขา", "branch", undefined, { attrs: 'id="br"' }) : "";
  app.innerHTML = `<h2>ซื้อสินค้า (รับเข้าสต็อก)</h2>
    <div class="card"><div class="row">
      <div class="grow"><label>ผู้จำหน่าย</label><div class="row" style="gap:4px"><input id="sup" readonly placeholder="เลือกผู้จำหน่าย"><button id="supBtn" class="auto">เลือก</button></div></div>
      ${bsel}
      <label>เลขที่บิลผู้จำหน่าย<input id="sdoc"></label>
      <label>วันที่รับ<input id="date" type="date" value="${s.date}"></label>
      ${select("ภาษี", "vat_type", VAT_TYPES, s.vat_type, 'id="vat"')}
      <label>เครดิต (วัน)<input id="credit" type="number" min="0" value="0"></label>
      <label class="chk auto"><input type="checkbox" id="paid"> จ่ายเงินแล้ว</label>
    </div></div>
    <div class="card">
      <div class="row"><label class="grow">สแกน/ค้นหาสินค้า<input id="auto" class="auto" style="background:var(--yel)" placeholder="บาร์โค้ด หรือชื่อสินค้า แล้ว Enter"></label></div>
      <div id="rows" style="margin-top:8px"></div>
      <div class="row" style="margin-top:10px">
        <label>ส่วนลดท้ายบิล %<input id="dpct" type="number" step="any" min="0" value="0"></label>
        <label>ส่วนลดเงินสด<input id="dcash" type="number" step="any" min="0" value="0"></label>
        <label class="grow">หมายเหตุ<input id="comment"></label>
      </div>
      <div class="stats" style="margin-top:10px"><div class="stat"><span>รวม</span><b id="t_sub">0.00</b></div><div class="stat"><span>ก่อน VAT</span><b id="t_bv">0.00</b></div><div class="stat"><span>VAT</span><b id="t_vat">0.00</b></div><div class="stat"><span>รวมทั้งสิ้น</span><b id="t_total">0.00</b></div></div>
      <button id="save" class="p big">บันทึกรับสินค้า</button>
    </div>`;

  const settings = (await col("settings").first("id != ''")) || { vat_rate: 7 };
  const paint = () => {
    $("#rows").innerHTML = table(
      ["#", "สินค้า", "#จำนวน", "หน่วย", "#ราคาซื้อ/หน่วย", "#ลด %", "#จำนวนเงิน", "#ทุนเดิม/หน่วยเล็ก", ""],
      s.lines.map((l, i) => {
        const amount = r2(l.qty * l.price * (1 - l.disc_pct / 100));
        return `<tr><td>${i + 1}</td><td>${esc(l.product.name)}</td>
          <td class="n"><input type="number" step="any" min="0" data-i="${i}" data-f="qty" value="${l.qty}" style="width:90px"></td>
          <td><select data-i="${i}" data-f="unit">${[{ name: l.product.unit }, ...l.units].map((u) => `<option ${u.name === l.unit ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></td>
          <td class="n"><input type="number" step="any" min="0" data-i="${i}" data-f="price" value="${l.price}" style="width:110px"></td>
          <td class="n"><input type="number" step="any" min="0" data-i="${i}" data-f="disc_pct" value="${l.disc_pct}" style="width:70px"></td>
          <td class="n">${fm(amount)}</td><td class="n mut">${fm(l.product.last_buy_cost, 4)}</td>
          <td><button class="d" data-del="${i}">✕</button></td></tr>`;
      }),
      "สแกนหรือค้นหาสินค้าเพื่อเพิ่ม"
    );
    const sub = r2(s.lines.reduce((a, l) => a + r2(l.qty * l.price * (1 - l.disc_pct / 100)), 0));
    const gross = r2(sub - (sub * s.discount_pct) / 100 - s.discount_cash);
    const rate = settings.vat_rate ?? 7;
    let vat = 0, bv = gross, total = gross;
    if (s.vat_type === "exclude") { vat = r2((gross * rate) / 100); total = r2(gross + vat); }
    else if (s.vat_type === "include") { vat = r2((gross * rate) / (100 + rate)); bv = r2(gross - vat); }
    $("#t_sub").textContent = fm(sub);
    $("#t_bv").textContent = fm(bv);
    $("#t_vat").textContent = fm(vat);
    $("#t_total").textContent = fm(total);
  };
  const add = async (product, unit) => {
    const units = await loadUnits(product.id);
    const u = unit || null;
    const factor = u ? u.factor : 1;
    s.lines.push({ product, units, unit: u ? u.name : product.unit, qty: 1, price: r2((product.last_buy_cost || 0) * factor * (s.vat_type === "include" ? 1 + (settings.vat_rate ?? 7) / 100 : 1)), disc_pct: 0 });
    paint();
  };
  $("#auto").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const t = e.target.value.trim();
    e.target.value = "";
    const hit = t ? await findByCode(t) : null;
    if (hit) return add(hit.product, hit.unit);
    const p = await pickProduct(t, { showCost: true });
    if (p) add(p);
    $("#auto").focus();
  });
  $("#rows").addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    const l = s.lines[+i];
    const f = e.target.dataset.f;
    l[f] = f === "unit" ? e.target.value : Number(e.target.value) || 0;
    paint();
  });
  $("#rows").addEventListener("click", (e) => {
    const d = e.target.closest("[data-del]");
    if (d) { s.lines.splice(+d.dataset.del, 1); paint(); }
  });
  $("#supBtn").addEventListener("click", async () => {
    const c = await pickContact("suppliers", "เลือกผู้จำหน่าย");
    if (!c) return;
    s.supplier = c;
    $("#sup").value = c.name;
    $("#credit").value = c.credit_days || 0;
  });
  $("#vat").addEventListener("change", (e) => { s.vat_type = e.target.value; paint(); });
  $("#dpct").addEventListener("input", (e) => { s.discount_pct = Number(e.target.value) || 0; paint(); });
  $("#dcash").addEventListener("input", (e) => { s.discount_cash = Number(e.target.value) || 0; paint(); });
  $("#save").addEventListener("click", async () => {
    if (!s.lines.length) return toast("ยังไม่มีรายการ", "err");
    try {
      const r = await api("/pos/purchases", {
        method: "POST",
        body: {
          supplier: s.supplier?.id || "",
          supplier_doc_no: $("#sdoc").value,
          branch: $("#br")?.value || "",
          date: new Date($("#date").value + "T" + new Date().toTimeString().slice(0, 8)).toISOString(),
          vat_type: s.vat_type,
          credit_days: Number($("#credit").value) || 0,
          discount_pct: s.discount_pct,
          discount_cash: s.discount_cash,
          paid: $("#paid").checked,
          comment: $("#comment").value,
          lines: s.lines.map((l) => ({ product: l.product.id, unit: l.unit, qty: l.qty, price: l.price, disc_pct: l.disc_pct })),
        },
      });
      toast(`บันทึกรับสินค้า ${r.doc_no} ยอด ${fm(r.total)} แล้ว`, "ok");
      location.hash = "#/purchases";
    } catch (err) {
      toast(err.message, "err");
    }
  });
  paint();
  $("#auto").focus();
}

export async function renderList(app) {
  if (!auth.can("BuyDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการซื้อ</p>");
  const first = new Date();
  first.setDate(1);
  app.innerHTML = `<h2>รายการซื้อ</h2><div class="toolbar">
    <label>ตั้งแต่<input type="date" id="from" value="${ymd(first)}"></label><label>ถึง<input type="date" id="to" value="${ymd()}"></label>
    <label class="grow">ค้นหา<input id="qq" placeholder="เลขที่ / ผู้จำหน่าย"></label><button id="go" class="p">แสดง</button><a href="#/buy"><button>+ ซื้อสินค้า</button></a></div><div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const parts = [`date >= ${q(utcStart($("#from").value))}`, `date < ${q(utcEnd($("#to").value))}`];
    const t = $("#qq").value.trim();
    if (t) parts.push(`(doc_no ~ ${q(t)} || supplier_doc_no ~ ${q(t)} || supplier.name ~ ${q(t)})`);
    const r = await col("purchases").list({ filter: parts.join(" && "), sort: "-date", page, perPage: 100, expand: "supplier" });
    $("#list").innerHTML = table(
      ["วันที่", "เลขที่", "บิลผู้จำหน่าย", "ผู้จำหน่าย", "VAT", "#รวม", "จ่ายแล้ว", "สถานะ"],
      r.items.map((p) => `<tr class="click ${p.status === "void" ? "void" : ""}" data-id="${p.id}"><td>${thDate(p.date, false)}</td><td>${esc(p.doc_no)}</td><td>${esc(p.supplier_doc_no)}</td><td>${esc(p.expand?.supplier?.name || "")}</td><td>${esc(label(VAT_TYPES, p.vat_type))}</td><td class="n">${fm(p.total)}</td><td>${p.paid ? "✓" : ""}</td><td>${p.status === "void" ? '<span class="tag void">ยกเลิก</span>' : ""}</td></tr>`)
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; return load(); }));
  };
  $("#go").addEventListener("click", () => { page = 1; load(); });
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const id = tr.dataset.id;
    const [p, items] = await Promise.all([col("purchases").get(id, { expand: "supplier" }), col("purchase_items").all({ filter: `purchase = ${q(id)}`, sort: "line" })]);
    const v = await dialog({
      title: `บิลซื้อ ${p.doc_no}`,
      wide: true,
      body: `<div class="g3"><div>วันที่ <b>${thDate(p.date)}</b></div><div>ผู้จำหน่าย <b>${esc(p.expand?.supplier?.name || "")}</b></div><div>บิลผู้จำหน่าย <b>${esc(p.supplier_doc_no)}</b></div></div>
        ${table(["#", "สินค้า", "#จำนวน", "หน่วย", "#ราคา", "#จำนวนเงิน", "#ทุน/หน่วยเล็ก"], items.map((i) => `<tr><td>${i.line}</td><td>${esc(i.name)}</td><td class="n">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td class="n">${fm(i.price)}</td><td class="n">${fm(i.amount)}</td><td class="n">${fm(i.unit_cost, 4)}</td></tr>`))}
        <div class="g3"><div>ก่อน VAT <b>${fm(p.before_vat)}</b></div><div>VAT <b>${fm(p.vat_amt)}</b></div><div>รวม <b>${fm(p.total)}</b></div></div>`,
      buttons: p.status === "active" ? [{ label: "ปิด", value: null }, { label: "ยกเลิกบิลซื้อ", value: "void", cls: "d" }] : [{ label: "ปิด", value: null }],
    });
    if (v === "void") {
      try {
        await api(`/pos/purchases/${id}/void`, { method: "POST" });
        toast("ยกเลิกบิลซื้อแล้ว");
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    }
  });
  await load();
}
