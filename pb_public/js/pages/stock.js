// Stock View, Stock Adjustment / Inventory Count, Stock Card
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pager, dialog, toast, select, debounce } from "../ui.js";
import { pickProduct } from "../pick.js";
import { branches, myBranch, branchSelect, branchName, stockByBranch } from "../branch.js";

const MOVE_TYPES = {
  opening: "ยอดยกมา", sale: "ขาย", sale_void: "ยกเลิกขาย", purchase: "ซื้อ", purchase_void: "ยกเลิกซื้อ",
  adjust: "ปรับปรุง", count: "ตรวจนับ", produce_in: "ผลิตได้", produce_out: "ใช้ผลิต", return_in: "รับคืน", return_out: "ส่งคืน",
  transfer_in: "รับโอน", transfer_out: "โอนออก",
  loan_out: "ให้ยืม", loan_in: "รับของยืม", loan_back_out: "คืนของยืม", loan_back_in: "รับคืนของยืม",
};

export async function render(app) {
  const mgr = auth.can("StockAdjustment") || auth.can("InventoryCount");
  const showCost = auth.can("CanViewCost");
  const list = await branches();
  const mine = await myBranch();
  app.innerHTML = `<h2>คลังสินค้า</h2><div class="toolbar">
    <label class="grow">ค้นหา<input id="qq" placeholder="ชื่อ รหัส หรือบาร์โค้ด"></label>
    ${await branchSelect("สาขา", "b", undefined, { withAll: "ViewOtherBranchStock", any: "ViewOtherBranchStock", attrs: 'id="br"' })}
    ${select("แสดง", "f", [["", "ทั้งหมด"], ["low", "ต่ำกว่าจุดสั่งซื้อ"], ["neg", "ติดลบ"], ["has", "มีของ"]], "", 'id="flt"')}
    <button id="gotr" class="auto">โอนสินค้าระหว่างสาขา</button></div>
    <p class="mut">${mgr ? "คลิกสินค้าเพื่อปรับปรุงจำนวน / ตรวจนับ หรือดูความเคลื่อนไหว" : "ดูได้ทุกสาขา ขายและโอนออกได้จากสาขาของตัวเอง"}</p><div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const br = $("#br").value;
    const f = $("#flt").value;
    const words = $("#qq").value.trim().split(/\s+/).filter(Boolean);
    let items, r;
    if (br && f) {
      // filter on one branch's quantity: list that branch's stock rows
      const parts = [`branch = ${q(br)}`, "product.active = true"];
      words.forEach((w) => parts.push(`(product.name ~ ${q(w)} || product.code ~ ${q(w)} || product.barcode ~ ${q(w)})`));
      if (f === "low") parts.push("qty <= product.reorder_point && product.reorder_point > 0");
      if (f === "neg") parts.push("qty < 0");
      if (f === "has") parts.push("qty > 0");
      r = await col("branch_stock").list({ filter: parts.join(" && "), sort: "product.name", page, perPage: 100, expand: "product" });
      items = r.items.map((x) => x.expand.product);
    } else {
      const parts = ["active = true"];
      words.forEach((w) => parts.push(`(name ~ ${q(w)} || code ~ ${q(w)} || barcode ~ ${q(w)})`));
      if (f === "low") parts.push("stock_qty <= reorder_point && reorder_point > 0");
      if (f === "neg") parts.push("stock_qty < 0");
      if (f === "has") parts.push("stock_qty > 0");
      r = await col("products").list({ filter: parts.join(" && "), sort: "name", page, perPage: 100 });
      items = r.items;
    }
    const sb = await stockByBranch(items.map((p) => p.id));
    const qtyOf = (p) => (br ? sb[p.id]?.[br] || 0 : p.stock_qty);
    const cls = (v, p) => (v < 0 || (p.reorder_point && v <= p.reorder_point) ? "low" : "");
    const multi = list.length > 1;
    $("#list").innerHTML = table(
      ["รหัส", "ชื่อสินค้า", ...(multi ? list.map((b) => "#" + b.name) : []), "#" + (br ? "คงเหลือสาขานี้" : "รวมทุกสาขา"), "หน่วย", "#จุดสั่งซื้อ", ...(showCost ? ["#ทุนล่าสุด", "#มูลค่าโดยประมาณ"] : [])],
      items.map((p) => {
        const v = qtyOf(p);
        return `<tr class="click" data-id="${p.id}"><td>${esc(p.code || p.barcode)}</td><td>${esc(p.name)}</td>${multi ? list.map((b) => `<td class="n ${b.id === br ? "sel" : ""}">${fq(sb[p.id]?.[b.id] || 0)}</td>`).join("") : ""}<td class="n ${cls(v, p)}"><b>${fq(v)}</b></td><td>${esc(p.unit)}</td><td class="n">${fq(p.reorder_point)}</td>${showCost ? `<td class="n">${fm(p.last_buy_cost, 4)}</td><td class="n">${fm(Math.max(0, v) * p.last_buy_cost)}</td>` : ""}</tr>`;
      })
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; return load(); }));
  };
  $("#qq").addEventListener("input", debounce(() => { page = 1; load(); }));
  $("#flt").addEventListener("change", () => { page = 1; load(); });
  $("#br").addEventListener("change", () => { page = 1; load(); });
  $("#gotr").addEventListener("click", () => (location.hash = "#/transfer"));
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr || !mgr) return;
    const p = await col("products").get(tr.dataset.id);
    const sb = (await stockByBranch([p.id]))[p.id] || {};
    const cur = $("#br").value || mine?.id;
    const v = await dialog({
      title: p.name,
      body: `<p>คงเหลือในระบบ ${list.map((b) => `${esc(b.name)} <b>${fq(sb[b.id] || 0)}</b>`).join(" · ")} ${esc(p.unit)}</p>
        ${await branchSelect("สาขาที่ตรวจนับ / ปรับปรุง", "branch", cur, { attrs: 'id="ab"' })}
        ${select("ทำรายการ", "mode", [["set", "ตรวจนับ: ใส่จำนวนที่นับได้จริง"], ["delta", "ปรับปรุง: เพิ่ม (+) หรือลด (-) จำนวน"]], "set", 'id="mode"')}
        <label>จำนวน (${esc(p.unit)})<input id="aq" type="number" step="any" required autofocus></label>
        <label>หมายเหตุ<input id="an" placeholder="เช่น ของเสีย, นับสต็อกสิ้นเดือน"></label>`,
      buttons: [{ label: "ปิด", value: null }, { label: "ดูความเคลื่อนไหว", value: "card" }, { label: "บันทึก", value: "ok", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const r = await api("/pos/stock/adjust", { method: "POST", body: { product: p.id, branch: $("#ab", dlg).value, mode: $("#mode", dlg).value, qty: Number($("#aq", dlg).value), note: $("#an", dlg).value } });
        toast(`${r.doc_no} ${branchName(list, r.branch)}: ${fq(r.before)} → ${fq(r.after)}`);
        return "ok";
      },
    });
    if (v === "ok") load();
    if (v === "card") location.hash = `#/moves?product=${p.id}`;
  });
  await load();
  $("#qq").focus();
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

export async function renderMoves(app) {
  const pid = new URLSearchParams(location.hash.split("?")[1] || "").get("product");
  let product = pid ? await col("products").get(pid) : null;
  const first = new Date();
  first.setMonth(first.getMonth() - 1);
  app.innerHTML = `<h2>ความเคลื่อนไหวสินค้า (Stock Card)</h2><div class="toolbar">
    <div class="grow"><label>สินค้า</label><div class="row" style="gap:4px"><input id="pn" readonly value="${esc(product?.name || "ทุกสินค้า")}"><button id="pick" class="auto">เลือก</button><button id="all" class="auto">ทั้งหมด</button></div></div>
    <label>ตั้งแต่<input type="date" id="from" value="${ymd(first)}"></label><label>ถึง<input type="date" id="to" value="${ymd()}"></label>
    <button id="go" class="p">แสดง</button></div><div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const parts = [`created >= ${q(utcStart($("#from").value))}`, `created < ${q(utcEnd($("#to").value))}`];
    if (product) parts.push(`product = ${q(product.id)}`);
    const r = await col("stock_moves").list({ filter: parts.join(" && "), sort: "-created", page, perPage: 200, expand: "product,user,branch" });
    $("#list").innerHTML = table(
      ["วันที่", "เอกสาร", "ประเภท", "สาขา", "สินค้า", "#เข้า", "#ออก", "#คงเหลือ", "#ทุน/หน่วย", "ผู้ทำ", "หมายเหตุ"],
      r.items.map((m) => `<tr><td>${thDate(m.created)}</td><td>${esc(m.doc_no)}</td><td>${esc(MOVE_TYPES[m.type] || m.type)}</td><td>${esc(m.expand?.branch?.name || "")}</td><td>${esc(m.expand?.product?.name || "")}</td><td class="n">${m.qty > 0 ? fq(m.qty) : ""}</td><td class="n">${m.qty < 0 ? fq(-m.qty) : ""}</td><td class="n">${fq(m.balance_after)}</td><td class="n">${fm(m.unit_cost, 4)}</td><td>${esc(m.expand?.user?.name || "")}</td><td>${esc(m.note)}</td></tr>`)
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; return load(); }));
  };
  $("#pick").addEventListener("click", async () => {
    const p = await pickProduct("");
    if (p) { product = p; $("#pn").value = p.name; page = 1; load(); }
  });
  $("#all").addEventListener("click", () => { product = null; $("#pn").value = "ทุกสินค้า"; page = 1; load(); });
  $("#go").addEventListener("click", () => { page = 1; load(); });
  await load();
}
