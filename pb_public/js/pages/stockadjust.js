// Inventory Count Stock (ตรวจนับสินค้า), Stock Adjustment (ปรับปรุงจำนวนสินค้าในคลังสินค้า) and
// Stock Adjustment View, laid out like SabuySoft. A wrong adjustment can always be edited or cancelled.
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, r2, thDate, ymd, table, pagedTable, pager, dialog, confirmBox, toast } from "../ui.js";
import { loadUnits, pickProduct, findByCode } from "../pick.js";
import { workBranch, branchSelect, branches, branchName, branchQty } from "../branch.js";
import { getSettings, doPrint } from "../print.js";

const p2 = (x) => String(x).padStart(2, "0");
const localDay = (iso) => {
  const d = iso ? new Date(String(iso).replace(" ", "T")) : new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const r4 = (x) => Math.round((Number(x) || 0) * 10000) / 10000;
async function negRetry(call) {
  try {
    return await call(false);
  } catch (err) {
    if (!/^NEGSTOCK/.test(err.message || "")) throw err;
    if (!(await confirmBox(`${err.message.replace(/^NEGSTOCK\s*/, "").replace(/\.$/, "")} บันทึกต่อไหม?`, "บันทึกต่อ"))) return null;
    return call(true);
  }
}
// Paste from Excel / pick a .csv: one product per line. Returns [[code, n1, n2], ...]
async function excelRows(title, help) {
  const text = await dialog({
    title,
    wide: true,
    body: `<p class="mut">${help}</p><textarea id="xt" rows="10" style="width:100%;font-family:monospace"></textarea><label>หรือเลือกไฟล์ .csv<input id="xf" type="file" accept=".csv,.txt"></label>`,
    onOpen(dlg) { $("#xf", dlg).addEventListener("change", async (e) => { const f = e.target.files[0]; if (f) $("#xt", dlg).value = await f.text(); }); },
    buttons: [{ label: "ยกเลิก", value: null }, { label: "เพิ่ม", cls: "p", submit: true }],
    onSubmit: (dlg) => $("#xt", dlg).value,
  });
  if (!text) return [];
  return text.split(/\r?\n/).map((row) => row.split(/\t|,/).map((x) => x.trim().replace(/^"|"$/g, ""))).filter((c) => c[0]);
}
const num = (v, d = 0) => (v === undefined || v === "" ? d : Number(String(v).replace(/,/g, "")) || 0);

// ---------------- Inventory Count Stock ----------------
export async function renderCount(app) {
  if (!auth.can("InventoryCount") && !auth.can("InputInventoryCount")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ตรวจนับสินค้า</p>");
  app.className = "full";
  const bsel = await branchSelect("Branch Name (ชื่อสาขา)", "b", undefined, { attrs: 'id="br"' });
  const [groups, brands] = await Promise.all([col("product_groups").all({ sort: "name", fields: "id,name" }), col("brands").all({ sort: "name", fields: "id,name" })]);
  app.innerHTML = `<div class="icount ss">
    <div class="ihead">${bsel}
      <label>Product Group (กลุ่มสินค้า)<select id="grp"><option value="">ไม่ระบุกลุ่มสินค้า</option>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label>
      <label>Brand (ยี่ห้อสินค้า)<select id="brand"><option value="">ไม่ระบุยี่ห้อสินค้า</option>${brands.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></label></div>
    <div class="itab"><span>Inventory Count Stock</span></div>
    <div class="ibox">
      <div class="icap"><span>Inventory Count List (รายการสินค้าในคลังสินค้าที่ต้องกำลังตรวจนับ)</span><span id="cnt">0 รายการ</span></div>
      <div class="vgrid" id="grid"></div>
    </div>
    <div class="ibtns"><button type="button" id="b_ref" class="gbtn">Refresh Counting Data</button><button type="button" id="b_xls" class="pinkbtn">เพิ่มข้อมูลการนับจาก Excel</button><button type="button" id="b_clear" class="obtn">Clear Counting Stock Data (ล้างข้อมูลการนับสต็อกของสาขานี้)</button><button type="button" id="b_print" class="ic">🖶 Print (พิมพ์)</button><span class="sp"></span><span class="mut">ดับเบิลคลิกแถวเพื่อแก้จำนวนที่นับได้</span></div>
    <div class="ibottom">
      <div class="iin">
        <div class="irow"><label><b>[F2] Auto Input</b><input id="code" class="yel" autocomplete="off" placeholder="ยิงบาร์โค้ด / พิมพ์รหัส แล้ว Enter"></label><button type="button" id="b_plus" class="plus">+</button><label>[F3] จำนวน<input id="qty" class="bigq" type="number" step="any" value="1"></label></div>
        <button type="button" id="b_list" class="lbtn">Counting From Product List (นับโดยการเลือกจากข้อมูลสินค้า)</button>
      </div>
      <div class="itot"><span>จำนวนสินค้า ในคลังทั้งหมด</span><span class="v" id="t_in">0</span><span>จำนวนสินค้า ที่นับได้ทั้งหมด</span><span class="v" id="t_cnt">0</span>
        <span>จำนวนสินค้า ที่ขาดทั้งหมด</span><span class="v" id="t_short">0</span><span>จำนวนสินค้า ที่เกินทั้งหมด</span><span class="v" id="t_over">0</span></div>
      <button type="button" id="b_close" class="closebtn">⏻ Close</button>
    </div>
  </div>`;
  if (!auth.can("InputInventoryCount")) ["#code", "#b_plus", "#b_xls"].forEach((s) => ($(s).disabled = true));
  if (!auth.can("InputInventoryCountFromProductList")) $("#b_list").disabled = true;
  let data = { items: [], totals: {} };
  const br = () => $("#br").value;
  async function load() {
    const ps = new URLSearchParams({ branch: br(), group: $("#grp").value, brand: $("#brand").value });
    data = await api(`/pos/stock/count?${ps}`);
    $("#cnt").textContent = `${data.items.length} รายการ`;
    const t = data.totals;
    $("#t_in").textContent = fq(t.in_stock); $("#t_cnt").textContent = fq(t.counted); $("#t_short").textContent = fq(t.short); $("#t_over").textContent = fq(t.over);
    pagedTable($("#grid"), ["ลำดับ", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวนในคลัง", "#จำนวนที่นับได้", "#ขาด(-)/เกิน(+)", "หน่วย", "ผู้นับ", "เวลาที่นับล่าสุด", ""],
      data.items.map((x, i) => `<tr data-p="${x.id}" class="click"><td class="n">${i + 1}</td><td class="n">${x.pn || ""}</td><td>${esc(x.code)}</td><td>${esc(x.barcode)}</td><td>${esc(x.name)}</td><td class="n">${fq(x.stock)}</td><td class="n"><b>${fq(x.counted)}</b></td>
        <td class="n ${x.diff < 0 ? "neg" : x.diff > 0 ? "pos" : ""}">${x.diff > 0 ? "+" : ""}${fq(x.diff)}</td><td>${esc(x.unit)}</td><td>${esc(x.user)}</td><td>${thDate(x.updated)}</td><td><button type="button" class="xbtn" data-del="${x.id}" title="ลบรายการนับนี้">✕</button></td></tr>`),
      "ยังไม่มีรายการนับ ยิงบาร์โค้ดที่ช่อง [F2] Auto Input");
  }
  async function count(product, qty, mode = "add") {
    const r = await api("/pos/stock/count", { method: "POST", body: { branch: br(), product, qty, mode } });
    toast(`${r.name}: นับได้ ${fq(r.counted)} (ในคลัง ${fq(r.stock)})`, "ok");
    return r;
  }
  async function scan() {
    const code = $("#code").value.trim();
    if (!code) return;
    const hit = await findByCode(code);
    if (!hit) { toast(`ไม่พบสินค้า ${code}`, "err"); $("#code").select(); return; }
    const qty = Number($("#qty").value) || 0;
    if (!qty) return toast("ใส่จำนวนก่อน", "err");
    await count(hit.product.id, r4(qty * (hit.unit?.factor || 1)));
    $("#code").value = "";
    $("#qty").value = 1;
    $("#code").focus();
    await load();
  }
  $("#code").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); scan().catch((err) => toast(err.message, "err")); } });
  $("#b_plus").addEventListener("click", () => scan().catch((err) => toast(err.message, "err")));
  $("#b_list").addEventListener("click", async () => {
    try {
      const p = await pickProduct("");
      if (!p) return;
      const qty = await dialog({
        title: `นับ ${p.name}`,
        body: `<label>จำนวนที่นับได้ (${esc(p.unit)}) เพิ่มจากที่นับไว้แล้ว<input id="nq" type="number" step="any" value="${Number($("#qty").value) || 1}" autofocus></label>`,
        buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึกการนับ", cls: "p", submit: true }],
        onSubmit: (dlg) => Number($("#nq", dlg).value) || 0,
      });
      if (!qty) return;
      await count(p.id, qty);
      await load();
    } catch (err) { toast(err.message, "err"); }
  });
  $("#grid").addEventListener("click", async (e) => {
    const id = e.target.dataset?.del;
    if (!id) return;
    const x = data.items.find((i) => i.id === id);
    if (!(await confirmBox(`ลบรายการนับ ${x?.name || ""}?`, "ลบ"))) return;
    try { await api("/pos/stock/count/clear", { method: "POST", body: { branch: br(), product: id } }); await load(); } catch (err) { toast(err.message, "err"); }
  });
  $("#grid").addEventListener("dblclick", async (e) => {
    const tr = e.target.closest("tr[data-p]");
    if (!tr || !auth.can("InputInventoryCount")) return;
    const x = data.items.find((i) => i.id === tr.dataset.p);
    const qty = await dialog({
      title: `แก้จำนวนที่นับได้: ${x.name}`,
      body: `<label>จำนวนที่นับได้ทั้งหมด (${esc(x.unit)})<input id="nq" type="number" step="any" min="0" value="${x.counted}" autofocus></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
      onSubmit: (dlg) => $("#nq", dlg).value,
    });
    if (qty === null || qty === undefined || qty === "") return;
    try { await count(x.id, Number(qty) || 0, "set"); await load(); } catch (err) { toast(err.message, "err"); }
  });
  $("#b_xls").addEventListener("click", async () => {
    try {
      const rows = await excelRows("เพิ่มข้อมูลการนับจาก Excel", "1 บรรทัดต่อ 1 สินค้า: <b>รหัสสินค้าหรือบาร์โค้ด</b>, <b>จำนวนที่นับได้</b> (บวกเพิ่มจากที่นับไว้แล้ว)");
      const missed = [];
      let n = 0;
      for (const c of rows) {
        const hit = await findByCode(c[0]);
        const qty = num(c[1], 1);
        if (!hit || qty <= 0) { missed.push(c[0]); continue; }
        await api("/pos/stock/count", { method: "POST", body: { branch: br(), product: hit.product.id, qty: r4(qty * (hit.unit?.factor || 1)), mode: "add" } });
        n++;
      }
      if (rows.length) await load();
      if (missed.length) await dialog({ title: `เพิ่มแล้ว ${n} รายการ ไม่พบ ${missed.length} รายการ`, body: `<p>${missed.map(esc).join(", ")}</p>` });
      else if (n) toast(`เพิ่มข้อมูลการนับ ${n} รายการ`, "ok");
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_clear").addEventListener("click", async () => {
    if (!(await confirmBox(`ล้างข้อมูลการนับสต็อกทั้งหมดของสาขา ${$("#br").selectedOptions[0]?.text || ""}? (${data.items.length} รายการ)`, "ล้างข้อมูลการนับ"))) return;
    try { const r = await api("/pos/stock/count/clear", { method: "POST", body: { branch: br() } }); toast(`ล้างแล้ว ${r.removed} รายการ`); await load(); } catch (err) { toast(err.message, "err"); }
  });
  $("#b_print").addEventListener("click", async () => {
    const st = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>รายการตรวจนับสินค้า สาขา ${esc($("#br").selectedOptions[0]?.text || "")} วันที่ ${thDate(new Date().toISOString())}</h3>${table(["ลำดับ", "รหัสสินค้า", "ชื่อสินค้า", "#ในคลัง", "#นับได้", "#ขาด/เกิน", "หน่วย"], data.items.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td class="n">${fq(x.stock)}</td><td class="n">${fq(x.counted)}</td><td class="n">${fq(x.diff)}</td><td>${esc(x.unit)}</td></tr>`))}</div>`);
  });
  $("#b_ref").addEventListener("click", () => load().catch((err) => toast(err.message, "err")));
  ["#br", "#grp", "#brand"].forEach((s) => $(s).addEventListener("change", () => load().catch((err) => toast(err.message, "err"))));
  $("#b_close").addEventListener("click", () => (location.hash = "#/stock"));
  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F2") { e.preventDefault(); $("#code").focus(); }
    if (e.key === "F3") { e.preventDefault(); $("#qty").select(); }
  };
  document.addEventListener("keydown", onKey);
  await load();
  $("#code").focus();
  return () => document.removeEventListener("keydown", onKey);
}

// ---------------- Stock Adjustment ----------------
export async function render(app) {
  if (!auth.can("StockAdjustment")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ปรับปรุงสต็อก</p>");
  app.className = "full";
  const editId = new URLSearchParams(location.hash.split("?")[1] || "").get("edit");
  const editing = editId ? await col("stock_adjusts").get(editId) : null;
  if (editing && editing.status !== "active") { toast("เอกสารนี้ถูกยกเลิกหรือแก้ไขไปแล้ว", "err"); location.hash = "#/stock-adjusts"; return; }
  const blist = await branches();
  const branch = editing ? editing.branch : (await workBranch())?.id || "";
  const showCost = auth.can("CanViewCost");
  let lines = []; // { product, units, unit, stock (smallest unit), counted, delta, cost (per line unit), comment, dec }
  let sel = -1;
  const factorOf = (l) => (!l.unit || l.unit === l.product.unit ? 1 : l.units.find((u) => u.name === l.unit)?.factor || 1);
  async function addLine(p, unitName, { counted, delta, cost, comment } = {}) {
    let l = lines.find((x) => x.product.id === p.id);
    if (!l) {
      const units = await loadUnits(p.id);
      const stock = await branchQty(p.id, branch);
      l = { product: p, units, unit: unitName || p.unit, stock, counted: 0, delta: 0, cost: 0, comment: "", dec: !!p.allow_decimal };
      l.cost = r4((p.last_buy_cost || p.std_cost || 0) * factorOf(l));
      l.counted = r4(stock / factorOf(l));
      lines.push(l);
    }
    if (counted !== undefined) { l.counted = counted; l.delta = r4(counted - l.stock / factorOf(l)); }
    if (delta !== undefined) { l.delta = delta; l.counted = r4(l.stock / factorOf(l) + delta); }
    if (cost !== undefined) l.cost = cost;
    if (comment !== undefined) l.comment = comment;
    if (l.counted % 1 || l.delta % 1) l.dec = true;
    sel = lines.indexOf(l);
    return l;
  }
  if (editing) {
    const items = await col("stock_adjust_items").all({ filter: `adjust = ${q(editing.id)}`, sort: "line", expand: "product" });
    for (const it of items) {
      if (!it.expand?.product) continue;
      const units = await loadUnits(it.product);
      if (it.unit !== it.expand.product.unit && !units.some((u) => u.name === it.unit)) units.push({ name: it.unit, factor: it.factor || 1 });
      const stock = r4((await branchQty(it.product, branch)) - it.base_delta); // what the branch had without this document
      lines.push({ product: it.expand.product, units, unit: it.unit, stock, counted: r4(stock / (it.factor || 1) + it.delta), delta: it.delta, cost: it.unit_cost, comment: it.comment, dec: !!it.expand.product.allow_decimal || it.delta % 1 !== 0 });
    }
  }
  const now = new Date();
  app.innerHTML = `<div class="sadj ss">
    <div class="ahead">
      <label class="w-br">Branch Name (สาขา)<input value="${esc(branchName(blist, branch))}" disabled></label>
      <label class="w-dt">DateTime (วันที่)<input id="adate" type="date" value="${localDay(editing?.date)}"></label>
      <label class="grow">Comment (หมายเหตุ)<input id="acm" value="${esc(editing?.comment || "")}"></label>
      <label class="w-id">ID<input class="n" disabled value="${editing?.legacy_id || 0}"></label>
      <label class="w-doc">Doc No.<input class="n" disabled value="${editing ? esc(editing.doc_no) : 0}"></label>
    </div>
    <div class="acap"><span>Product (รายการสินค้า)${editing ? ` · <b>แก้ไข ${esc(editing.doc_no)}</b>` : ""}</span><b class="f2">[F2] Auto Input =></b><input id="code" class="yel" autocomplete="off"><span class="sp"></span><span id="cnt">0 รายการ</span></div>
    <div class="lines"><table><thead><tr><th>ลำดับ</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode หลัก</th><th>ชื่อสินค้า</th><th class="n">Num Stock</th><th>หน่วย</th><th class="n">จำนวนที่นับได้</th><th>หน่วย</th><th class="n">เพิ่ม(+)/ลด(-)</th><th>หน่วย</th>${showCost ? '<th class="n">ราคาทุน/หน่วย</th>' : ""}<th>Comment (หมายเหตุ)</th><th>จำนวนเป็นทศนิยมได้</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="abtns">
      <div><button type="button" id="b_prod" class="ic"><i class="g">+</i> Add From Product (เพิ่มจากหน้าสินค้า)</button><button type="button" id="b_stock" class="ic"><i class="g">+</i> Add From Stock (เพิ่มจากหน้าคลังสินค้า)</button><button type="button" id="b_edit" class="ic"><i>✎</i> Edit</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete</button></div>
      <div><button type="button" id="b_load" class="pinkbtn">Load From Inventory Count (โหลดข้อมูลจากการตรวจนับสินค้า)</button><button type="button" id="b_xls" class="ic"><i class="g">+</i> เพิ่มจาก Excel</button></div>
    </div>
    <div class="abottom">
      <div class="anote"><b>โปรดอ่านก่อนใช้งาน</b>
        <div>- การปรับปรุงจำนวนสินค้า จะไม่เปลี่ยนราคาทุนของสินค้าที่มีอยู่ในคลังแล้ว (ถ้าต้องการแก้ราคาทุน ให้ปรับสินค้าออก แล้วปรับเข้าใหม่)</div>
        <div>- ช่อง ราคาทุน/หน่วย ดึงมาจากราคาซื้อล่าสุด แก้ได้ และใช้เป็นต้นทุนของสินค้าที่ปรับเพิ่มเท่านั้น สินค้าที่ปรับลดใช้ต้นทุนจริงตามล็อต (FIFO)</div>
        <div>- ควรปรับปรุงตอนที่ไม่มีการซื้อ ขาย โอน หรือลดหนี้ เพราะจำนวนในคลังอาจเปลี่ยนระหว่างนับ · ใบที่บันทึกผิดแก้ไขหรือยกเลิกได้ที่ Stock Adjustment View</div>
      </div>
      <div class="atot"><span>จำนวนสินค้า ที่ปรับเพิ่ม</span><span class="v" id="t_qu">0.00</span><span>จำนวนสินค้า ที่ปรับลด</span><span class="v" id="t_qd">0.00</span>
        ${showCost ? '<span>มูลค่าสินค้า ที่ปรับเพิ่ม</span><span class="v r" id="t_vu">0</span><span>ประมาณมูลค่าสินค้า ที่ปรับลด</span><span class="v r" id="t_vd">0</span>' : ""}</div>
      <div class="abanner">Stock Adjustment (ปรับปรุงจำนวนสินค้าในคลังสินค้า)</div>
      <div class="afoot"><button type="button" id="saveBtn" class="okbtn">💾 [F9] OK (Save)</button><button type="button" id="cancelBtn" class="cancelbtn">✕ Cancel</button></div>
    </div>
  </div>`;
  const rowsEl = $("#rows");
  function totals() {
    let qu = 0, qd = 0, vu = 0, vd = 0;
    for (const l of lines) {
      const d = Number(l.delta) || 0;
      if (d > 0) { qu += d * factorOf(l); vu += d * (Number(l.cost) || 0); }
      if (d < 0) { qd += -d * factorOf(l); vd += -d * (Number(l.cost) || 0); }
    }
    $("#t_qu").textContent = fm(qu); $("#t_qd").textContent = fm(qd);
    if (showCost) { $("#t_vu").textContent = fm(vu); $("#t_vd").textContent = fm(vd); }
  }
  function paint() {
    $("#cnt").textContent = `${lines.length} รายการ`;
    rowsEl.innerHTML = lines.map((l, i) => {
      const f = factorOf(l);
      const units = [l.product.unit, ...l.units.map((u) => u.name)].filter((v, k, a) => v && a.indexOf(v) === k);
      const step = l.dec ? "any" : "1";
      return `<tr data-row="${i}" class="${i === sel ? "sel" : ""}"><td class="n">${i + 1}</td><td class="n">${l.product.legacy_pn || ""}</td><td>${esc(l.product.code || "")}</td><td>${esc(l.product.barcode || "")}</td><td class="nm">${esc(l.product.name)}</td>
        <td class="n">${fq(r4(l.stock / f))}</td><td>${esc(l.unit)}</td>
        <td class="n"><input type="number" step="${step}" min="0" data-f="counted" data-i="${i}" value="${l.counted}" style="width:90px"></td><td>${esc(l.unit)}</td>
        <td class="n"><input type="number" step="${step}" data-f="delta" data-i="${i}" value="${l.delta}" class="${l.delta > 0 ? "up" : l.delta < 0 ? "down" : ""}" style="width:90px"></td>
        <td><select data-f="unit" data-i="${i}">${units.map((u) => `<option ${u === l.unit ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></td>
        ${showCost ? `<td class="n"><input type="number" step="any" min="0" data-f="cost" data-i="${i}" value="${l.cost}" style="width:100px" ${l.delta < 0 ? 'title="สินค้าที่ปรับลดใช้ต้นทุนจริงตามล็อต"' : ""}></td>` : ""}
        <td><input data-f="comment" data-i="${i}" value="${esc(l.comment)}" style="width:180px"></td><td class="c"><input type="checkbox" data-f="dec" data-i="${i}" ${l.dec ? "checked" : ""}></td></tr>`;
    }).join("") || `<tr><td colspan="14" class="mut">ยิงบาร์โค้ดที่ [F2] Auto Input, กด Add From Product หรือ Load From Inventory Count</td></tr>`;
    totals();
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
    const l = lines[+i];
    const f = e.target.dataset.f;
    if (f === "dec") l.dec = e.target.checked;
    else if (f === "comment") { l.comment = e.target.value; return; }
    else if (f === "unit") {
      const o = factorOf(l);
      l.unit = e.target.value;
      const n = factorOf(l);
      l.delta = r4((l.delta * o) / n); l.counted = r4(l.stock / n + l.delta); l.cost = r4((l.cost / o) * n);
    } else {
      let v = Number(e.target.value) || 0;
      if (f !== "cost" && !l.dec && v % 1 !== 0) { v = Math.round(v); toast('ติ๊ก "จำนวนเป็นทศนิยมได้" ก่อนใส่เศษ', "err"); }
      if (f === "counted") { v = Math.max(0, v); l.counted = v; l.delta = r4(v - l.stock / factorOf(l)); }
      else if (f === "delta") { l.delta = v; l.counted = r4(l.stock / factorOf(l) + v); }
      else l.cost = Math.max(0, v);
    }
    setTimeout(paint); // never re-render inside the blur that fired this change
  });
  async function addPicked() {
    const p = await pickProduct("", { showCost });
    if (!p) return;
    const l = await addLine(p);
    paint();
    rowsEl.querySelector(`[data-i="${lines.indexOf(l)}"][data-f=counted]`)?.select();
  }
  $("#b_prod").addEventListener("click", () => addPicked().catch((err) => toast(err.message, "err")));
  $("#b_stock").addEventListener("click", () => addPicked().catch((err) => toast(err.message, "err")));
  $("#b_edit").addEventListener("click", () => (sel < 0 ? toast("เลือกรายการก่อน", "err") : rowsEl.querySelector(`[data-i="${sel}"][data-f=counted]`)?.select()));
  $("#b_del").addEventListener("click", () => { if (sel < 0) return toast("เลือกรายการก่อน", "err"); lines.splice(sel, 1); sel = -1; paint(); });
  $("#code").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = $("#code").value.trim();
    if (!code) return;
    try {
      const hit = await findByCode(code);
      if (!hit) { toast(`ไม่พบสินค้า ${code}`, "err"); $("#code").select(); return; }
      const l = await addLine(hit.product, hit.unit?.name);
      $("#code").value = "";
      paint();
      rowsEl.querySelector(`[data-i="${lines.indexOf(l)}"][data-f=counted]`)?.select();
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_load").addEventListener("click", async () => {
    try {
      const r = await api(`/pos/stock/count?branch=${encodeURIComponent(branch)}`);
      if (!r.items.length) return toast("ยังไม่มีข้อมูลการตรวจนับของสาขานี้ (Stock > Inventory Count)", "err");
      const ps = await col("products").all({ filter: r.items.map((x) => `id = ${q(x.id)}`).slice(0, 400).join(" || ") });
      for (const x of r.items) {
        const p = ps.find((y) => y.id === x.id) || (await col("products").get(x.id));
        await addLine(p, p.unit, { counted: x.counted });
      }
      sel = -1;
      paint();
      toast(`โหลดข้อมูลการตรวจนับ ${r.items.length} รายการ`, "ok");
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_xls").addEventListener("click", async () => {
    try {
      const rows = await excelRows("เพิ่มจาก Excel", "1 บรรทัดต่อ 1 สินค้า: <b>รหัสสินค้าหรือบาร์โค้ด</b>, <b>จำนวนที่นับได้</b>, <b>ราคาทุนต่อหน่วย</b> (ไม่ใส่ = ราคาซื้อล่าสุด)");
      const missed = [];
      let n = 0;
      for (const c of rows) {
        const hit = await findByCode(c[0]);
        if (!hit || c[1] === undefined || c[1] === "") { missed.push(c[0]); continue; }
        await addLine(hit.product, hit.unit?.name, { counted: num(c[1]), ...(c[2] ? { cost: num(c[2]) } : {}) });
        n++;
      }
      paint();
      if (missed.length) await dialog({ title: `เพิ่มแล้ว ${n} รายการ ไม่พบ ${missed.length} รายการ`, body: `<p>${missed.map(esc).join(", ")}</p>` });
      else if (n) toast(`เพิ่มจาก Excel ${n} รายการ`, "ok");
    } catch (err) { toast(err.message, "err"); }
  });
  async function save() {
    if (!lines.length) return toast("ยังไม่มีรายการสินค้า", "err");
    const changed = lines.filter((l) => Number(l.delta));
    if (!(await confirmBox(`บันทึก${editing ? "การแก้ไข" : ""}ใบปรับปรุงสต็อก ${lines.length} รายการ (ปรับจริง ${changed.length} รายการ)?`, "บันทึก"))) return;
    const d = $("#adate").value;
    const body = {
      replaces: editing?.id, branch, comment: $("#acm").value,
      date: d ? new Date(d + "T" + (d === localDay() ? new Date().toTimeString().slice(0, 8) : "12:00:00")).toISOString() : undefined,
      lines: lines.map((l) => ({ product: l.product.id, unit: l.unit, delta: Number(l.delta) || 0, unit_cost: showCost ? Number(l.cost) || 0 : undefined, comment: l.comment })),
    };
    const r = await negRetry((force) => api("/pos/stock-adjust", { method: "POST", body: { ...body, force } }));
    if (!r) return;
    toast(`บันทึกใบปรับปรุงสต็อก ${r.doc_no} แล้ว`, "ok");
    location.hash = `#/stock-adjusts?id=${r.id}`;
  }
  $("#saveBtn").addEventListener("click", () => save().catch((err) => toast(err.message, "err")));
  $("#cancelBtn").addEventListener("click", async () => {
    if (editing) { location.hash = "#/stock-adjusts"; return; }
    if (lines.length && !(await confirmBox("ล้างรายการทั้งหมด?", "ล้าง"))) return;
    lines = []; sel = -1; paint();
  });
  const onKey = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F2") { e.preventDefault(); $("#code").focus(); }
    if (e.key === "F9") { e.preventDefault(); if (document.activeElement?.blur) document.activeElement.blur(); setTimeout(() => save().catch((err) => toast(err.message, "err"))); }
  };
  document.addEventListener("keydown", onKey);
  paint();
  $("#code").focus();
  return () => document.removeEventListener("keydown", onKey);
}

// ---------------- Stock Adjustment View ----------------
export async function renderList(app) {
  if (!auth.can("StockAdjustmentDetail") && !auth.can("StockAdjustment")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการปรับปรุงสต็อก</p>");
  app.className = "full";
  const blist = await branches();
  const bsel = await branchSelect("Branch Name (ชื่อสาขา)", "b", undefined, { withAll: "ViewOtherBranchStock", any: "ViewOtherBranchStock", attrs: 'id="br"' });
  const today = ymd();
  let selId = new URLSearchParams(location.hash.split("?")[1] || "").get("id") || "";
  const c = auth.can("CanViewCost");
  app.innerHTML = `<div class="bview adjv ss">
    <div class="vpane wrap"><label>Doc No.(เลขที่เอกสาร)<input id="f_doc"></label><label>Comment<input id="f_cm"></label><label>Product Name<input id="f_prod"></label>
      <label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today}"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ดูเฉพาะที่ยกเลิก</option><option value="">ทั้งหมด</option></select></label>
      <span class="br"></span>${bsel}</div>
    <div class="vcap"><span>Stock Adjustment Detail (รายการปรับจำนวนสินค้าในคลังสินค้า)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><button type="button" id="b_print" class="ic">🖶 Print (พิมพ์)</button><button type="button" id="b_new" class="ic"><i class="g">+</i> Stock Adjustment</button><button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button><button type="button" id="b_del" class="ic"><i class="r">✕</i> Delete (ยกเลิก)</button><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vcap"><span>Product (รายการสินค้า)</span><span id="icnt">0 รายการ</span></div>
    <div class="vgrid" id="items"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  if (selId) {
    const p = await col("stock_adjusts").get(selId).catch(() => null);
    if (p && localDay(p.date) < $("#from").value) $("#from").value = localDay(p.date);
  }
  let rows = [];
  let page = 1;
  async function load() {
    const parts = [`date >= ${q(new Date($("#from").value + "T00:00:00").toISOString().replace("T", " "))}`, `date < ${q(new Date(new Date($("#to").value + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " "))}`];
    parts.push($("#f_st").value ? `status = ${q($("#f_st").value)}` : `status != "replaced"`);
    if ($("#f_doc").value.trim()) parts.push(`doc_no ~ ${q($("#f_doc").value.trim())}`);
    if ($("#f_cm").value.trim()) parts.push(`comment ~ ${q($("#f_cm").value.trim())}`);
    $("#f_prod").value.trim().split(/\s+/).filter(Boolean).slice(0, 4).forEach((w) => parts.push(`(stock_adjust_items_via_adjust.name ?~ ${q(w)} || stock_adjust_items_via_adjust.product.code ?~ ${q(w)} || stock_adjust_items_via_adjust.product.barcode ?~ ${q(w)})`));
    if ($("#br").value) parts.push(`branch = ${q($("#br").value)}`);
    const r = await col("stock_adjusts").list({ filter: parts.join(" && "), sort: "-date", page, perPage: 100, expand: "user,created_by" });
    rows = r.items;
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(["ID", "Doc No.", "สาขา", "วันที่ทำรายการ", "#จำนวนที่ปรับเพิ่ม", ...(c ? ["#มูลค่าที่ปรับเพิ่ม"] : []), "#จำนวนที่ปรับลด", ...(c ? ["#มูลค่าที่ปรับลด"] : []), "Comment (หมายเหตุ)", "Status", "Create Officer", "Create Time", "Update Officer", "Update Time"],
      rows.map((a) => {
        const edited = a.edit_count > 0 || a.status === "void";
        return `<tr data-id="${a.id}" class="click ${a.id === selId ? "sel" : ""} ${a.status === "void" ? "void" : ""}"><td class="n">${a.legacy_id || ""}</td><td>${esc(a.doc_no)}</td><td>${esc(branchName(blist, a.branch))}</td><td>${thDate(a.date)}</td>
          <td class="n">${fq(a.qty_up)}</td>${c ? `<td class="n">${fm(a.value_up)}</td>` : ""}<td class="n">${fq(a.qty_down)}</td>${c ? `<td class="n">${fm(a.value_down)}</td>` : ""}<td>${esc(a.comment)}</td><td>${a.status === "void" ? '<span class="tag void">ยกเลิก</span>' : "ใช้งาน"}</td>
          <td>${esc((a.expand?.created_by || a.expand?.user)?.name || "")}</td><td>${thDate(a.first_at || a.created)}</td><td>${edited ? esc(a.expand?.user?.name || "") : ""}</td><td>${edited ? thDate(a.updated) : ""}</td></tr>`;
      }), "ไม่พบรายการปรับปรุงสต็อกในช่วงนี้");
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
    if (!rows.some((a) => a.id === selId)) selId = rows[0]?.id || "";
    pick(selId);
  }
  async function pick(id) {
    selId = id;
    document.querySelectorAll("#grid tr[data-id]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    if (!id) { $("#items").innerHTML = ""; $("#icnt").textContent = "0 รายการ"; return; }
    const items = await col("stock_adjust_items").all({ filter: `adjust = ${q(id)}`, sort: "line", expand: "product" });
    if (selId !== id) return;
    $("#icnt").textContent = `${items.length} รายการ`;
    $("#items").innerHTML = table(["ลำดับ", "#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#จำนวนก่อนปรับ", "หน่วย", "#จำนวนที่นับได้", "หน่วย", "#จำนวนที่ปรับ Stock", "หน่วย", ...(c ? ["#ราคาทุน/หน่วยเล็กที่สุด [ของสินค้าที่ปรับเพิ่ม]"] : []), "Comment (หมายเหตุ)"],
      items.map((i) => `<tr><td class="n">${i.line}</td><td class="n">${i.expand?.product?.legacy_pn || ""}</td><td>${esc(i.expand?.product?.code || "")}</td><td>${esc(i.expand?.product?.barcode || "")}</td><td>${esc(i.name)}</td><td class="n">${fq(i.stock_qty)}</td><td>${esc(i.unit)}</td><td class="n">${fq(i.counted)}</td><td>${esc(i.unit)}</td>
        <td class="n ${i.delta < 0 ? "neg" : ""}">${i.delta > 0 ? "+" : ""}${fq(i.delta)}</td><td>${esc(i.unit)}</td>${c ? `<td class="n">${i.delta > 0 ? fm(i.unit_cost / (i.factor || 1), 4) : ""}</td>` : ""}<td>${esc(i.comment)}</td></tr>`), "ไม่มีรายการ");
  }
  const cur = () => rows.find((a) => a.id === selId) || (toast("เลือกรายการก่อน", "err"), null);
  $("#grid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) pick(tr.dataset.id); });
  $("#grid").addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) $("#b_edit").click(); });
  $("#b_new").addEventListener("click", () => (location.hash = "#/stock-adjust"));
  $("#b_edit").addEventListener("click", () => {
    const a = cur();
    if (!a) return;
    if (a.status !== "active") return toast("เอกสารนี้ถูกยกเลิกแล้ว", "err");
    if (!auth.can("StockAdjustment")) return toast("ไม่มีสิทธิ์ปรับปรุงสต็อก", "err");
    location.hash = `#/stock-adjust?edit=${a.id}`;
  });
  $("#b_del").addEventListener("click", async () => {
    const a = cur();
    if (!a) return;
    if (a.status !== "active") return toast("เอกสารนี้ถูกยกเลิกไปแล้ว", "err");
    if (!(await confirmBox(`ยกเลิกใบปรับปรุงสต็อก ${a.doc_no}? จำนวนสินค้าจะกลับไปเหมือนก่อนปรับ`, "ยกเลิกเอกสาร"))) return;
    try {
      const r = await negRetry((force) => api(`/pos/stock-adjust/${a.id}/void`, { method: "POST", body: { force } }));
      if (r) { toast("ยกเลิกใบปรับปรุงสต็อกแล้ว"); load(); }
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_print").addEventListener("click", async () => {
    const a = cur();
    if (!a) return;
    const st = await getSettings();
    doPrint(`<div class="inv rep"><h2>${esc(st.company_name || "")}</h2><h3>ใบปรับปรุงจำนวนสินค้า ${esc(a.doc_no)} สาขา ${esc(branchName(blist, a.branch))} วันที่ ${thDate(a.date)}</h3>${$("#items").innerHTML}${a.comment ? `<p>หมายเหตุ: ${esc(a.comment)}</p>` : ""}</div>`);
  });
  $("#b_search").addEventListener("click", () => { page = 1; load().catch((err) => toast(err.message, "err")); });
  app.querySelector(".vpane").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); page = 1; load().catch((err) => toast(err.message, "err")); } });
  $("#br").addEventListener("change", () => { page = 1; load(); });
  $("#f_st").addEventListener("change", () => { page = 1; load(); });
  $("#b_close").addEventListener("click", () => (location.hash = "#/stock"));
  await load();
}
