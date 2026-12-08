// Stock View, Stock Adjustment / Inventory Count, Stock Card
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, fq, thDate, ymd, utcStart, utcEnd, table, pager, dialog, toast, select, debounce } from "../ui.js";
import { pickProduct } from "../pick.js";

const MOVE_TYPES = {
  opening: "ยอดยกมา", sale: "ขาย", sale_void: "ยกเลิกขาย", purchase: "ซื้อ", purchase_void: "ยกเลิกซื้อ",
  adjust: "ปรับปรุง", count: "ตรวจนับ", produce_in: "ผลิตได้", produce_out: "ใช้ผลิต", return_in: "รับคืน", return_out: "ส่งคืน",
};

export async function render(app) {
  const mgr = auth.isManager;
  app.innerHTML = `<h2>คลังสินค้า</h2><div class="toolbar">
    <label class="grow">ค้นหา<input id="qq" placeholder="ชื่อ รหัส หรือบาร์โค้ด"></label>
    ${select("แสดง", "f", [["", "ทั้งหมด"], ["low", "ต่ำกว่าจุดสั่งซื้อ"], ["neg", "ติดลบ"], ["has", "มีของ"]], "", 'id="flt"')}</div>
    <p class="mut">${mgr ? "คลิกสินค้าเพื่อปรับปรุงจำนวน / ตรวจนับ หรือดูความเคลื่อนไหว" : ""}</p><div id="list"></div>`;
  let page = 1;
  const load = async () => {
    const parts = ["active = true"];
    const t = $("#qq").value.trim();
    if (t) t.split(/\s+/).forEach((w) => parts.push(`(name ~ ${q(w)} || code ~ ${q(w)} || barcode ~ ${q(w)})`));
    const f = $("#flt").value;
    if (f === "low") parts.push("stock_qty <= reorder_point && reorder_point > 0");
    if (f === "neg") parts.push("stock_qty < 0");
    if (f === "has") parts.push("stock_qty > 0");
    const r = await col("products").list({ filter: parts.join(" && "), sort: "name", page, perPage: 100 });
    $("#list").innerHTML = table(
      ["รหัส", "ชื่อสินค้า", "#คงเหลือ", "หน่วย", "#จุดสั่งซื้อ", ...(mgr ? ["#ทุนล่าสุด", "#มูลค่าโดยประมาณ"] : [])],
      r.items.map((p) => `<tr class="click" data-id="${p.id}"><td>${esc(p.code || p.barcode)}</td><td>${esc(p.name)}</td><td class="n ${p.stock_qty < 0 || (p.reorder_point && p.stock_qty <= p.reorder_point) ? "low" : ""}">${fq(p.stock_qty)}</td><td>${esc(p.unit)}</td><td class="n">${fq(p.reorder_point)}</td>${mgr ? `<td class="n">${fm(p.last_buy_cost, 4)}</td><td class="n">${fm(Math.max(0, p.stock_qty) * p.last_buy_cost)}</td>` : ""}</tr>`)
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; load(); }));
  };
  $("#qq").addEventListener("input", debounce(() => { page = 1; load(); }));
  $("#flt").addEventListener("change", () => { page = 1; load(); });
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr || !mgr) return;
    const p = await col("products").get(tr.dataset.id);
    const v = await dialog({
      title: p.name,
      body: `<p>คงเหลือในระบบ <b>${fq(p.stock_qty)} ${esc(p.unit)}</b></p>
        ${select("ทำรายการ", "mode", [["set", "ตรวจนับ: ใส่จำนวนที่นับได้จริง"], ["delta", "ปรับปรุง: เพิ่ม (+) หรือลด (-) จำนวน"]], "set", 'id="mode"')}
        <label>จำนวน (${esc(p.unit)})<input id="aq" type="number" step="any" required autofocus></label>
        <label>หมายเหตุ<input id="an" placeholder="เช่น ของเสีย, นับสต็อกสิ้นเดือน"></label>`,
      buttons: [{ label: "ปิด", value: null }, { label: "ดูความเคลื่อนไหว", value: "card" }, { label: "บันทึก", value: "ok", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const r = await api("/pos/stock/adjust", { method: "POST", body: { product: p.id, mode: $("#mode", dlg).value, qty: Number($("#aq", dlg).value), note: $("#an", dlg).value } });
        toast(`${r.doc_no}: ${fq(r.before)} → ${fq(r.after)}`);
        return "ok";
      },
    });
    if (v === "ok") load();
    if (v === "card") location.hash = `#/moves?product=${p.id}`;
  });
  await load();
  $("#qq").focus();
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
    const r = await col("stock_moves").list({ filter: parts.join(" && "), sort: "-created", page, perPage: 200, expand: "product,user" });
    $("#list").innerHTML = table(
      ["วันที่", "เอกสาร", "ประเภท", "สินค้า", "#เข้า", "#ออก", "#คงเหลือ", "#ทุน/หน่วย", "ผู้ทำ", "หมายเหตุ"],
      r.items.map((m) => `<tr><td>${thDate(m.created)}</td><td>${esc(m.doc_no)}</td><td>${esc(MOVE_TYPES[m.type] || m.type)}</td><td>${esc(m.expand?.product?.name || "")}</td><td class="n">${m.qty > 0 ? fq(m.qty) : ""}</td><td class="n">${m.qty < 0 ? fq(-m.qty) : ""}</td><td class="n">${fq(m.balance_after)}</td><td class="n">${fm(m.unit_cost, 4)}</td><td>${esc(m.expand?.user?.name || "")}</td><td>${esc(m.note)}</td></tr>`)
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; load(); }));
  };
  $("#pick").addEventListener("click", async () => {
    const p = await pickProduct("");
    if (p) { product = p; $("#pn").value = p.name; page = 1; load(); }
  });
  $("#all").addEventListener("click", () => { product = null; $("#pn").value = "ทุกสินค้า"; page = 1; load(); });
  $("#go").addEventListener("click", () => { page = 1; load(); });
  await load();
}
