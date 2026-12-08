// Product (สินค้า) with extra selling units
import { auth, col, q } from "../api.js";
import { $, $$, esc, fm, fq, table, pager, dialog, toast, field, checkbox, select, formData, debounce } from "../ui.js";

export async function render(app) {
  const mgr = auth.isManager;
  const [groups, brands, units] = await Promise.all([col("product_groups").all({ sort: "name" }), col("brands").all({ sort: "name" }), col("units").all({ sort: "name" })]);
  app.innerHTML = `<h2>ข้อมูลสินค้า</h2><div class="toolbar">
    <label class="grow">ค้นหา<input id="qq" placeholder="ชื่อ รหัส หรือบาร์โค้ด"></label>
    ${select("กลุ่ม", "g", [["", "ทุกกลุ่ม"], ...groups.map((g) => [g.id, g.name])], "", 'id="grp"')}
    ${select("สถานะ", "a", [["1", "ใช้งาน"], ["0", "เลิกใช้"], ["", "ทั้งหมด"]], "1", 'id="act"')}
    ${mgr ? '<button id="add" class="p">+ เพิ่มสินค้า</button>' : ""}</div><div id="list"></div>
    <datalist id="unitlist">${units.map((u) => `<option value="${esc(u.name)}">`).join("")}</datalist>`;
  let page = 1;
  const load = async () => {
    const parts = [];
    const t = $("#qq").value.trim();
    if (t) t.split(/\s+/).forEach((w) => parts.push(`(name ~ ${q(w)} || code ~ ${q(w)} || barcode ~ ${q(w)})`));
    if ($("#grp").value) parts.push(`group = ${q($("#grp").value)}`);
    if ($("#act").value) parts.push(`active = ${$("#act").value === "1"}`);
    const r = await col("products").list({ filter: parts.join(" && "), sort: "name", page, perPage: 100, expand: "group" });
    $("#list").innerHTML = table(
      ["รหัส", "บาร์โค้ด", "ชื่อสินค้า", "กลุ่ม", "หน่วย", "#ราคา 1", "#ราคา 2", "#ราคา 3", "#คงเหลือ", ...(mgr ? ["#ทุนล่าสุด"] : [])],
      r.items.map((p) => `<tr class="click" data-id="${p.id}"><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td>${esc(p.name)}${p.hot ? ' <span class="tag">ขายดี</span>' : ""}${!p.active ? ' <span class="tag void">เลิกใช้</span>' : ""}</td><td>${esc(p.expand?.group?.name || "")}</td><td>${esc(p.unit)}</td><td class="n">${fm(p.price1)}</td><td class="n">${fm(p.price2)}</td><td class="n">${fm(p.price3)}</td><td class="n ${p.stock_qty <= p.reorder_point ? "low" : ""}">${fq(p.stock_qty)}</td>${mgr ? `<td class="n">${fm(p.last_buy_cost, 4)}</td>` : ""}</tr>`)
    );
    $("#list").appendChild(pager(r.page, r.totalPages, (p) => { page = p; load(); }));
  };
  const reload = debounce(() => { page = 1; load(); });
  $("#qq").addEventListener("input", reload);
  $("#grp").addEventListener("change", reload);
  $("#act").addEventListener("change", reload);
  $("#add")?.addEventListener("click", () => edit(null, { groups, brands }).then((r) => r && load()));
  $("#list").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    if (await edit(await col("products").get(tr.dataset.id), { groups, brands })) load();
  });
  await load();
  $("#qq").focus();
}

async function edit(p, { groups, brands }) {
  const mgr = auth.isManager;
  const isNew = !p;
  p = p || { active: true, vat: true, allow_decimal: false, price1: 0, price2: 0, price3: 0, price4: 0, price5: 0, min_price: 0, std_cost: 0, reorder_point: 0, unit: "ชิ้น" };
  let units = isNew ? [] : await col("product_units").all({ filter: `product = ${q(p.id)}`, sort: "factor" });
  const removed = [];
  const unitRows = () =>
    units
      .map(
        (u, i) => `<tr><td><input data-u="${i}" data-f="name" value="${esc(u.name)}" list="unitlist" required style="width:90px"></td>
        <td><input data-u="${i}" data-f="factor" type="number" step="any" min="0" value="${u.factor}" style="width:90px"></td>
        <td><input data-u="${i}" data-f="barcode" value="${esc(u.barcode || "")}" style="width:130px"></td>
        ${[1, 2, 3, 4, 5].map((n) => `<td><input data-u="${i}" data-f="price${n}" type="number" step="any" min="0" value="${u["price" + n] || 0}" style="width:80px"></td>`).join("")}
        <td><button type="button" class="d" data-urm="${i}">✕</button></td></tr>`
      )
      .join("");
  return dialog({
    title: isNew ? "เพิ่มสินค้า" : `สินค้า: ${p.name}`,
    wide: true,
    body: `<fieldset ${mgr ? "" : "disabled"} style="border:0;padding:0;margin:0;display:grid;gap:10px">
      <div class="g3">${field("รหัสสินค้า", "code", p.code)}${field("บาร์โค้ด", "barcode", p.barcode)}${field("หน่วยเล็กสุด", "unit", p.unit, 'list="unitlist" required')}</div>
      ${field("ชื่อสินค้า", "name", p.name, "required")}
      <div class="g5">${[1, 2, 3, 4, 5].map((n) => field("ราคาขาย " + n, "price" + n, p["price" + n] || 0, 'type="number" step="any" min="0"')).join("")}</div>
      <div class="g5">${field("ราคาขั้นต่ำ", "min_price", p.min_price || 0, 'type="number" step="any" min="0"')}${field("ทุนมาตรฐาน", "std_cost", p.std_cost || 0, 'type="number" step="any" min="0"')}${field("จุดสั่งซื้อ", "reorder_point", p.reorder_point || 0, 'type="number" step="any" min="0"')}
        ${select("กลุ่ม", "group", [["", "-"], ...groups.map((g) => [g.id, g.name])], p.group)}${select("ยี่ห้อ", "brand", [["", "-"], ...brands.map((g) => [g.id, g.name])], p.brand)}</div>
      <div class="row">${checkbox("ขายเป็นทศนิยมได้ (เช่น กิโลกรัม)", "allow_decimal", p.allow_decimal)}${checkbox("คิด VAT", "vat", p.vat)}${checkbox("สินค้าขายดี (F7)", "hot", p.hot)}${checkbox("ใช้งาน", "active", p.active)}</div>
      <div><b>หน่วยขายอื่น</b> <span class="mut">เช่น 1 ลัง = 12 ชิ้น, 1 คิว = 1400 กิโลกรัม (แต่ละหน่วยมีบาร์โค้ดและราคาของตัวเองได้)</span>
        <table><thead><tr><th>หน่วย</th><th>= กี่ ${esc(p.unit)}</th><th>บาร์โค้ด</th><th>ราคา 1</th><th>ราคา 2</th><th>ราคา 3</th><th>ราคา 4</th><th>ราคา 5</th><th></th></tr></thead><tbody id="ur">${unitRows()}</tbody></table>
        <button type="button" id="uadd">+ เพิ่มหน่วย</button></div>
      ${field("หมายเหตุ", "comment", p.comment)}
      ${isNew ? "" : `<p class="mut">คงเหลือ ${fq(p.stock_qty)} ${esc(p.unit)} · ทุนซื้อล่าสุด ${fm(p.last_buy_cost, 4)} (ไม่รวม VAT ต่อ ${esc(p.unit)}) · ปรับสต็อกได้ที่เมนูคลังสินค้า</p>`}
      </fieldset>`,
    buttons: mgr ? [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }] : [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      const ur = $("#ur", dlg);
      ur.addEventListener("input", (e) => {
        const i = e.target.dataset.u;
        if (i === undefined) return;
        const f = e.target.dataset.f;
        units[+i][f] = e.target.type === "number" ? Number(e.target.value) : e.target.value;
      });
      ur.addEventListener("click", (e) => {
        const b = e.target.closest("[data-urm]");
        if (!b) return;
        const [u] = units.splice(+b.dataset.urm, 1);
        if (u.id) removed.push(u.id);
        ur.innerHTML = unitRows();
      });
      $("#uadd", dlg)?.addEventListener("click", () => {
        units.push({ name: "", factor: 1, barcode: "", price1: 0, price2: 0, price3: 0, price4: 0, price5: 0 });
        ur.innerHTML = unitRows();
      });
    },
    async onSubmit(dlg) {
      const fs = dlg.querySelector("fieldset");
      const data = formData(fs); // unit rows use data-u, not name, so only product fields are read here
      const rec = isNew ? await col("products").create(data) : await col("products").update(p.id, data);
      for (const id of removed) await col("product_units").remove(id);
      for (const u of units) {
        if (!u.name || !(u.factor > 0)) continue;
        const body = { product: rec.id, name: u.name, factor: u.factor, barcode: u.barcode || "", price1: u.price1 || 0, price2: u.price2 || 0, price3: u.price3 || 0, price4: u.price4 || 0, price5: u.price5 || 0 };
        if (u.id) await col("product_units").update(u.id, body);
        else await col("product_units").create(body);
      }
      if (data.unit) col("units").create({ name: data.unit }).catch(() => {});
      toast("บันทึกสินค้าแล้ว");
      return true;
    },
  });
}
