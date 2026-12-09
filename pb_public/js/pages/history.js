// Help > Edit History (ประวัติการแก้ไขข้อมูล): who added, changed or deleted what and when, with old and new values.
// Rows come from edit_logs (written by pb_hooks/history.pb.js). Only admins and people with the right
// ViewEditHistory (Access Level item 296) see it; rows about admins are for admins only.
import { auth, col, q } from "../api.js";
import { $, $$, esc, thDate, ymd, utcStart, utcEnd, dialog, toast } from "../ui.js";
import { pagerHtml, makePager } from "../paging.js";

const COLLS = {
  products: "สินค้า", product_groups: "กลุ่มสินค้า", brands: "ยี่ห้อ", units: "หน่วย", product_units: "หน่วยสินค้า",
  product_alerts: "จุดสั่งซื้อ", services: "บริการ", customers: "ลูกค้า", suppliers: "ผู้จำหน่าย",
  customer_contacts: "ผู้ติดต่อลูกค้า", supplier_contacts: "ผู้ติดต่อผู้จำหน่าย", customer_addresses: "ที่อยู่จัดส่ง",
  users: "พนักงาน", branches: "สาขา", settings: "ตั้งค่า", doc_sequences: "เลขที่เอกสาร",
  sales: "บิลขาย", purchases: "บิลซื้อ", loans: "ใบยืม", shifts: "กะ", branch_stock: "สต็อกสาขา",
};
const ACTS = { create: ["เพิ่ม", "g"], update: ["แก้ไข", "b"], delete: ["ลบ", "r"], op: ["ทำรายการ", "v"] };
const FIELDS = {
  name: "ชื่อ", code: "รหัส", barcode: "บาร์โค้ด", unit: "หน่วย", price: "ราคา", price1: "ราคาขาย 1", price2: "ราคาขาย 2",
  price3: "ราคาขาย 3", price4: "ราคาขาย 4", price5: "ราคาขาย 5", min_price: "ราคาต่ำสุด", cost: "ทุน", active: "ใช้งาน",
  group: "กลุ่ม", brand: "ยี่ห้อ", note: "หมายเหตุ", address: "ที่อยู่", tel: "โทร", mobile: "มือถือ", email: "อีเมล",
  tax_id: "เลขผู้เสียภาษี", credit_days: "เครดิต (วัน)", price_level: "ระดับราคา", role: "ระดับผู้ใช้", perms: "สิทธิ์",
  branch: "สาขา", branches: "สาขาที่ login ได้", username: "ชื่อผู้ใช้", password: "รหัสผ่าน", salary: "เงินเดือน",
  position: "ตำแหน่ง", people_id: "เลขบัตรประชาชน", reorder_point: "จุดสั่งซื้อ", vat_type: "ภาษี", status: "สถานะ",
  stock_qty: "สต็อก", contact: "ผู้ติดต่อ", picture: "รูป", image: "รูป", pending: "รออนุมัติ", value: "ค่า",
};
const fname = (f) => {
  const [a, b] = String(f).split(".");
  return (FIELDS[a] || a) + (b ? ` › ${b}` : "");
};
const val = (v) => (v === "true" ? "✓" : v === "false" ? "✗" : v === "" ? "—" : v);
const short = (r) => {
  if (r.action === "op") return esc(r.note || "");
  const ch = r.changes || [];
  return ch.slice(0, 3).map((c) => `${esc(fname(c.f))}: ${r.action === "create" ? esc(val(c.n)) : r.action === "delete" ? esc(val(c.o)) : `${esc(val(c.o))} → ${esc(val(c.n))}`}`).join(" · ") + (ch.length > 3 ? ` (+${ch.length - 3})` : "");
};

export async function render(app) {
  if (!auth.can("ViewEditHistory")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูประวัติการแก้ไขข้อมูล (ตั้งที่ Data > Officer > Access Level ข้อ 296)</p>");
  app.className = "full";
  const from = new Date();
  from.setDate(from.getDate() - 7);
  const staff = await col("users").all({ fields: "id,name,username", sort: "name", filter: "pending != true" }).catch(() => []);
  app.innerHTML = `<div class="ssp steel history">
    <div class="sfilter">
      <label class="w2">ตั้งแต่วันที่<input type="date" id="f_from" value="${ymd(from)}"></label>
      <label class="w2">ถึงวันที่<input type="date" id="f_to" value="${ymd()}"></label>
      <label class="w3">พนักงาน<select id="f_user"><option value="">ทุกคน</option>${staff.map((u) => `<option value="${esc(u.id)}">${esc(u.name || u.username)}</option>`).join("")}</select></label>
      <label class="w2">การทำงาน<select id="f_act"><option value="">ทั้งหมด</option>${Object.entries(ACTS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
      <label class="w3">ข้อมูล<select id="f_coll"><option value="">ทั้งหมด</option>${Object.entries(COLLS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
      <label class="w5">ค้นหา (ชื่อสินค้า เลขที่บิล ชื่อลูกค้า ...)<input id="f_text"></label>
    </div>
    <div class="cap"><span>ประวัติการแก้ไขข้อมูล (ใหม่สุดอยู่บน · ดับเบิลคลิกเพื่อดูรายละเอียด)</span>${pagerHtml("hpager")}<span id="cnt">0 รายการ</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      <button type="button" id="b_view" class="ic greenbtn">🔎 ดูรายละเอียด</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
    </div>
  </div>`;

  let items = [];
  let sel = -1;
  let query = null;
  const pg = makePager("hpager", (p) => load(p).catch((e) => toast(e.message, "err")), $("#grid"));

  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${["วันเวลา", "พนักงาน", "สาขา", "การทำงาน", "ข้อมูล", "รายการ", "รายละเอียด"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${
      items.length
        ? items
            .map((r, i) => {
              const [al, ac] = ACTS[r.action] || [r.action, ""];
              return `<tr data-i="${i}" class="${i === sel ? "sel" : ""}"><td>${thDate(r.created)}</td><td>${esc(r.user_name)}</td><td>${esc(r.expand?.branch?.name || "")}</td><td><span class="act ${ac}">${esc(r.action === "op" ? r.op : al)}</span></td><td>${esc(COLLS[r.coll] || r.coll)}</td><td class="nm">${esc(r.title)}</td><td class="det">${short(r)}</td></tr>`;
            })
            .join("")
        : `<tr><td colspan="7" class="mut">ไม่พบประวัติในช่วงที่เลือก</td></tr>`
    }</tbody></table>`;
  };
  const load = async (page) => {
    const r = await col("edit_logs").list({ ...query, page, perPage: 100 });
    items = r.items;
    sel = items.length ? 0 : -1;
    pg.set(r.page, r.totalPages);
    $("#cnt").textContent = `${r.totalItems.toLocaleString("th-TH")} รายการ`;
    paint();
    $("#grid").scrollTop = 0;
  };
  const search = () => {
    const f = [`created >= ${q(utcStart($("#f_from").value))}`, `created < ${q(utcEnd($("#f_to").value))}`];
    if ($("#f_user").value) f.push(`user = ${q($("#f_user").value)}`);
    if ($("#f_act").value) f.push(`action = ${q($("#f_act").value)}`);
    if ($("#f_coll").value) f.push(`coll = ${q($("#f_coll").value)}`);
    const t = $("#f_text").value.trim();
    if (t) f.push(`(title ~ ${q(t)} || note ~ ${q(t)} || op ~ ${q(t)} || changes ~ ${q(t)})`);
    query = { filter: f.join(" && "), sort: "-created", expand: "branch" };
    return load(1).catch((e) => toast(e.message, "err"));
  };
  const view = () => {
    const r = items[sel];
    if (!r) return;
    const [al] = ACTS[r.action] || [r.action];
    const ch = r.changes || [];
    const body = `<div class="hdet"><p><b>${esc(thDate(r.created))}</b> · ${esc(r.user_name)}${r.expand?.branch ? ` · สาขา ${esc(r.expand.branch.name)}` : ""}${r.ip ? ` · เครื่อง ${esc(r.ip)}` : ""}</p>
      <p>${esc(r.action === "op" ? r.op : al)} ${esc(COLLS[r.coll] || r.coll || "")} <b>${esc(r.title || "")}</b></p>
      ${r.note ? `<p class="note">${esc(r.note)}</p>` : ""}
      ${ch.length ? `<div class="tw"><table><thead><tr><th>ช่อง</th><th>ค่าเดิม</th><th>ค่าใหม่</th></tr></thead><tbody>${ch.map((c) => `<tr><td>${esc(fname(c.f))}</td><td class="old">${esc(val(c.o))}</td><td class="new">${esc(val(c.n))}</td></tr>`).join("")}</tbody></table></div>` : ""}</div>`;
    dialog({ title: "รายละเอียดการแก้ไข", body, wide: true });
  };

  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = Number(tr.dataset.i);
    $$("#grid tr.sel").forEach((x) => x.classList.remove("sel"));
    tr.classList.add("sel");
  });
  $("#grid").addEventListener("dblclick", view);
  $("#b_view").addEventListener("click", view);
  $("#b_search").addEventListener("click", search);
  ["#f_from", "#f_to", "#f_user", "#f_act", "#f_coll"].forEach((s) => $(s).addEventListener("change", search));
  $("#f_text").addEventListener("keydown", (e) => e.key === "Enter" && search());
  return search();
}
