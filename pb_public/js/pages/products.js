// Product (สินค้า): laid out like SabuySoft's Product window.
// Search fields on top, Product Detail grid + Join Barcode (บาร์โค้ดร่วม) on the right,
// buttons, then Unit Detail (รายการหน่วย) of the selected product with its own buttons.
// Keys like SabuySoft: 1-4 unit buttons, 6/7 add/delete join barcode (when not typing in a field).
import { api, auth, col, q } from "../api.js";
import { myBranch, stockByBranch } from "../branch.js";
import { productDuplicateWindow } from "./product-dups.js";
import { wheelPaging, sortableHeads } from "../paging.js";
import { imageUrl, uploadImage, removeImage, imageFrom, linkFrom, fileFromLink, pickFiles } from "../product-image.js";
import { $, $$, esc, fm, fq, dialog, toast, field, checkbox, select, formData, confirmBox } from "../ui.js";

const NUMS = [2, 3, 4, 5];
// remember a new unit name for the unit pick list
const addUnitName = (name) => {
  if (name && ![...document.querySelectorAll("#unitlist option")].some((o) => o.value === name)) col("units").create({ name }).catch(() => {});
};
const soon = (name) => toast(`${name}: ยังไม่ได้ทำ (เฟส 2) วางปุ่มไว้ตำแหน่งเดิมก่อน`);

export async function render(app) {
  app.className = "full";
  const mgr = auth.can("AddProduct") || auth.can("EditProduct");
  const [groups, brands, units, suppliers] = await Promise.all([
    col("product_groups").all({ sort: "name" }),
    col("brands").all({ sort: "name" }),
    col("units").all({ sort: "name" }),
    col("suppliers").all({ sort: "name", fields: "id,name" }),
  ]);
  // Stock column: the branch the person works in (own branch, or File > เปลี่ยนสาขา), not all branches mixed
  const stockBranch = await myBranch();
  let bq = {};
  const qtyOf = (p) => (stockBranch ? bq[p.id]?.[stockBranch.id] || 0 : p.stock_qty);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const opt = (list, none) => [["", none], ...list.map((x) => [x.id, x.name])];
  app.innerHTML = `<div class="prod ss">
    <div class="pfilter">
      <label class="w2">Product Name (ชื่อสินค้า)<input id="f_name"></label>
      <label>Product Code<input id="f_code"></label>
      <label>Barcode หลัก<input id="f_barcode"></label>
      <label>Comment<input id="f_comment"></label>
      <label>Supplier หลัก<input id="f_supplier"></label>
      <label>Location (ที่เก็บ)<input id="f_location"></label>
      ${select("Status", "f_status", [["1", "ดูเฉพาะที่ใช้อยู่"], ["0", "ดูเฉพาะที่ยกเลิก"], ["", "ดูทั้งหมด"]], "1", 'id="f_status"')}
      ${select("Product Group (กลุ่มสินค้า)", "f_group", opt(groups, "- ไม่ระบุกลุ่มสินค้า -"), "", 'id="f_group"').replace("<label>", '<label class="w2">')}
      ${select("Brand (ยี่ห้อสินค้า)", "f_brand", opt(brands, "- ไม่ระบุยี่ห้อสินค้า -"), "", 'id="f_brand"').replace("<label>", '<label class="w2">')}
      ${select("Limit Search (จำกัดการค้นหา)", "f_limit", [["", "- ไม่จำกัดการค้นหา -"], ["100", "หน้าละ 100 รายการ"], ["500", "หน้าละ 500 รายการ"], ["1000", "หน้าละ 1,000 รายการ"]], "100", 'id="f_limit"').replace("<label>", '<label class="w2">')}
      ${auth.can("CanViewCost") ? `<label class="chk lastbuy"><input type="checkbox" id="f_lastbuy"> แสดงราคาซื้อล่าสุด</label>` : ""}
    </div>
    <div class="pmid">
      <div class="cap"><span>Product Detail (รายการสินค้า)</span><span class="pager-in" id="ppager" hidden><button type="button" id="pg_first" title="หน้าแรก">|◀</button><button type="button" id="pg_prev" title="หน้าก่อน">◀</button> หน้า <input id="pg_no" class="n" value="1"> / <b id="pg_total">1</b> <button type="button" id="pg_next" title="หน้าถัดไป">▶</button><button type="button" id="pg_last" title="หน้าสุดท้าย">▶|</button></span><span id="pcount">0 รายการ</span></div>
      <div class="cap"><span>Join Barcode (บาร์โค้ดร่วม)</span><span id="jcount">0</span></div>
      <div class="grid" id="pgrid"></div>
      <div class="grid jgrid"><table><thead><tr><th>Barcode ร่วม</th></tr></thead><tbody id="jrows"></tbody></table></div>
    </div>
    <div class="pbtns">
      <div class="btnrow">
        <button type="button" id="b_add" class="ic"><i class="g">+</i> Add (เพิ่ม)</button>
        <button type="button" id="b_clone" class="ic"><i class="g">+</i> Clone</button>
        <button type="button" id="b_edit" class="ic pinkbtn"><i>✎</i> Edit (แก้ไข)</button>
        <button type="button" id="b_multi" class="ic pinkbtn"><i>✎</i> Multi Edit</button>
        <button type="button" id="b_del" class="ic pinkbtn"><i class="r">✕</i> Delete (ยกเลิก)</button>
        <button type="button" id="b_print" class="ic plain">🖨 Print</button>
        <span class="sp"></span>
        <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
        <button type="button" id="b_jadd" class="cyan">6 (เพิ่มบาร์โค้ด)</button>
        <button type="button" id="b_jdel" class="yellow">7 (ลบบาร์โค้ด)</button>
      </div>
      <div class="btnrow">
        <button type="button" id="b_xadd" class="ic"><i class="g">+</i> เพิ่มจาก Excel</button>
        <button type="button" id="b_xedit" class="ic pinkbtn"><i>✎</i> แก้ไขจาก Excel</button>
        <button type="button" id="b_vol" class="violet">Extra Volume</button>
        ${mgr ? `<button type="button" id="b_pics" class="xbtn" title="AmnatPOS: ตั้งชื่อไฟล์รูปเป็นรหัสสินค้าหรือบาร์โค้ด">ใส่รูปหลายไฟล์</button>` : ""}
        ${auth.isAdmin ? `<button type="button" id="b_purge" class="xbtn" title="AmnatPOS: ลบสินค้าที่ยกเลิกแล้วและไม่มีประวัติ ออกถาวร">ลบสินค้าขยะถาวร</button>` : ""}
        ${auth.can("CancelProduct") ? `<button type="button" id="b_pdup" class="xbtn" title="AmnatPOS (ไม่มีใน SabuySoft)">ตรวจสินค้าซ้ำ / รวมสินค้า</button>` : ""}
        <span class="gap"></span>
        <button type="button" id="b_raw" class="lime">Raw Material (กำหนดวัตถุดิบที่ใช้ผลิต)</button>
      </div>
    </div>
    <div class="pbottom">
      <div class="pic" id="pic"></div>
      <div class="ucol">
        <div class="cap"><span>Unit Detail (รายการหน่วย)</span><span id="ucount">0 รายการ</span></div>
        <div class="grid" id="ugrid"></div>
      </div>
      <div class="closecell"><button type="button" id="b_close" class="cancelbtn">⏻ Close</button></div>
      <div class="btnrow">
        <button type="button" id="b_uadd" class="ic"><i class="g">+</i> 1 เพิ่มหน่วย</button>
        <button type="button" id="b_uedit" class="ic pinkbtn"><i>✎</i> 2 แก้ไขหน่วย</button>
        <button type="button" id="b_udel" class="ic pinkbtn"><i class="r">✕</i> 3 ลบหน่วย</button>
        <button type="button" id="b_udef" class="ic plain">4 ใช้บ่อย</button>
      </div>
    </div>
    <datalist id="unitlist">${units.map((u) => `<option value="${esc(u.name)}">`).join("")}</datalist>
  </div>`;

  let items = [];
  let sel = -1;
  let unitsOf = [];
  let usel = -1;
  let joins = [];
  let jsel = -1;
  const cur = () => items[sel] || null;

  // ---------- Product Detail ----------
  const showCost = () => auth.can("CanViewCost") && $("#f_lastbuy")?.checked;
  function paintGrid() {
    const heads = ["ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "หน่วยเล็กที่สุด", "#Stock", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "กลุ่มสินค้า", "Brand (ยี่ห้อสินค้า)", "#ราคาขาย 4", "#ราคาขาย 5", "#ราคาขายต่ำสุด", "#ต้นทุนมาตรฐาน", ...NUMS.map((n) => `#จำนวนที่ได้ราคาช่อง ${n}`), "Location (ที่เก็บ)", ...(showCost() ? ["#ราคาซื้อล่าสุด ก่อน Vat"] : [])];
    $("#pgrid").innerHTML = `<table><thead><tr>${heads.map((h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join("")}</tr></thead><tbody>${items
      .map(
        (p, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${p.active ? "" : "void"}"><td class="n">${p.legacy_pn || ""}</td><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td class="nm">${esc(p.name)}</td><td>${esc(p.unit)}</td>
        <td class="n">${fm(qtyOf(p))}</td><td class="n">${fm(p.price1)}</td><td class="n">${fm(p.price2)}</td><td class="n">${fm(p.price3)}</td>
        <td>${esc(groupName.get(p.group) || "")}</td><td>${esc(brandName.get(p.brand) || "")}</td><td class="n">${fm(p.price4)}</td><td class="n">${fm(p.price5)}</td>
        <td class="n">${fm(p.min_price)}</td><td class="n">${fm(p.std_cost)}</td>${NUMS.map((n) => `<td class="n">${fm(p["num_price" + n])}</td>`).join("")}<td>${esc(p.location || "")}</td>
        ${showCost() ? `<td class="n">${fm(p.last_buy_cost, 4)}</td>` : ""}</tr>`
      )
      .join("")}</tbody></table>`;
    sorter.mark();
    $("#pcount").textContent = `${total.toLocaleString("th-TH")} รายการ`;
    $("#ppager").hidden = pages <= 1;
    $("#pg_no").value = page;
    $("#pg_total").textContent = pages.toLocaleString("th-TH");
  }
  // click a column head to sort the whole result (Stock shows one branch, so it is not sortable on the server)
  const sorter = sortableHeads($("#pgrid"), () => ["legacy_pn", "code", "barcode", "name", "unit", null, "price1", "price2", "price3", "group.name", "brand.name", "price4", "price5", "min_price", "std_cost", ...NUMS.map((n) => "num_price" + n), "location", ...(showCost() ? ["last_buy_cost"] : [])], (sort) => {
    if (!lastQuery) return;
    lastQuery.sort = sort || "name";
    loadPage(1).catch((e) => toast(e.message, "err"));
  });
  // paging: the limit is the page size, so only one page of products is loaded and drawn at a time
  let page = 1;
  let pages = 1;
  let total = 0;
  let lastQuery = null;
  async function loadPage(n) {
    const limit = Number($("#f_limit").value);
    if (!limit) {
      items = await col("products").all(lastQuery);
      total = items.length;
      bq = await stockByBranch(items.map((p) => p.id));
      page = pages = 1;
    } else {
      page = Math.max(1, Math.min(n, pages || 1));
      const r = await col("products").list({ ...lastQuery, page, perPage: limit });
      items = r.items;
      total = r.totalItems;
      bq = await stockByBranch(items.map((p) => p.id));
      pages = Math.max(1, r.totalPages);
    }
    sel = items.length ? 0 : -1;
    paintGrid();
    $("#pgrid").scrollTop = 0;
    await loadDetail();
  }
  async function search() {
    const parts = [];
    const like = (fieldName, id) => {
      const v = $(id).value.trim();
      if (v) v.split(/\s+/).forEach((w) => parts.push(`${fieldName} ~ ${q(w)}`));
    };
    like("name", "#f_name");
    like("code", "#f_code");
    like("barcode", "#f_barcode");
    like("comment", "#f_comment");
    like("main_supplier.name", "#f_supplier");
    like("location", "#f_location");
    if ($("#f_status").value) parts.push(`active = ${$("#f_status").value === "1"}`);
    if ($("#f_group").value) parts.push(`group = ${q($("#f_group").value)}`);
    if ($("#f_brand").value) parts.push(`brand = ${q($("#f_brand").value)}`);
    // group/brand names come from the lists already loaded (no expand: smaller, faster responses)
    lastQuery = { filter: parts.join(" && "), sort: sorter.sort() || "name" };
    pages = 1;
    await loadPage(1);
  }
  const go = (n) => lastQuery && loadPage(n).catch((e) => toast(e.message, "err"));
  $("#pg_first").addEventListener("click", () => go(1));
  $("#pg_prev").addEventListener("click", () => go(page - 1));
  $("#pg_next").addEventListener("click", () => go(page + 1));
  $("#pg_last").addEventListener("click", () => go(pages));
  $("#pg_no").addEventListener("change", (e) => go(Number(e.target.value) || 1));
  wheelPaging($("#pgrid"), { page: () => page, pages: () => pages, go });
  async function loadDetail() {
    const p = cur();
    [unitsOf, joins] = p
      ? await Promise.all([col("product_units").all({ filter: `product = ${q(p.id)}`, sort: "factor" }), col("join_barcodes").all({ filter: `product = ${q(p.id)}`, sort: "barcode" })])
      : [[], []];
    usel = unitsOf.length ? 0 : -1;
    jsel = joins.length ? 0 : -1;
    paintUnits();
    paintJoins();
    paintPic();
  }
  // ---------- picture: drop or paste (Ctrl+V) onto the box, double click to choose a file or take a photo ----------
  function paintPic() {
    const p = cur();
    const img = imageUrl(p);
    $("#pic").innerHTML = p
      ? `${img ? `<img src="${img}" alt="">` : `<div class="noimg">${mgr ? "ยังไม่มีรูป<br>ลากรูปมาวาง, กด Ctrl+V<br>หรือดับเบิลคลิกเพื่อเลือกรูป / ถ่ายรูป" : "ยังไม่มีรูป"}</div>`}
        ${img && mgr ? `<button type="button" class="picdel" title="ลบรูป">✕</button>` : ""}
        <div class="mut">${esc(p.name)}<br>${esc(p.unit)} · คงเหลือ${stockBranch ? " " + esc(stockBranch.name) : ""} ${fq(qtyOf(p))}</div>`
      : "";
  }
  // file: a picture file, or a link to one (dragged from a maker's web site)
  async function setPic(file, link = "") {
    const p = cur();
    if (!p || (!file && !link)) return;
    if (!mgr) return toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err");
    try {
      $("#pic").classList.add("busy");
      const r = await uploadImage(p.id, file || (await fileFromLink(link)));
      p.image = r.image;
      paintPic();
      toast("บันทึกรูปแล้ว");
    } catch (err) {
      toast(err.message, "err");
    } finally {
      $("#pic").classList.remove("busy");
    }
  }
  const pic = $("#pic");
  pic.addEventListener("dragover", (e) => { if (cur() && mgr) { e.preventDefault(); pic.classList.add("drop"); } });
  pic.addEventListener("dragleave", () => pic.classList.remove("drop"));
  pic.addEventListener("drop", (e) => { e.preventDefault(); pic.classList.remove("drop"); const f = imageFrom(e.dataTransfer); setPic(f, f ? "" : linkFrom(e.dataTransfer)); });
  pic.addEventListener("dblclick", async () => { if (cur() && mgr) setPic((await pickFiles())[0]); });
  pic.addEventListener("click", async (e) => {
    if (!e.target.closest(".picdel")) return;
    const p = cur();
    if (!(await confirmBox(`ลบรูปของ "${p.name}"?`, "ลบรูป"))) return;
    try {
      await removeImage(p.id);
      p.image = "";
      paintPic();
    } catch (err) {
      toast(err.message, "err");
    }
  });
  const onPaste = (e) => {
    if (document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    const f = imageFrom(e.clipboardData);
    const link = f ? "" : linkFrom(e.clipboardData);
    if ((f || link) && cur()) { e.preventDefault(); setPic(f, link); }
  };
  document.addEventListener("paste", onPaste);
  // many pictures at once: each file is named by the product code or barcode (8858831407527.jpg)
  async function bulkPics() {
    const files = await pickFiles(true);
    if (!files.length) return;
    let ok = 0;
    const miss = [];
    const btn = $("#b_pics");
    for (const [i, f] of files.entries()) {
      btn.textContent = `กำลังใส่รูป ${i + 1}/${files.length}`;
      const key = f.name.replace(/\.[^.]+$/, "").trim();
      try {
        let p = await col("products").first(`merged_into = "" && (code = ${q(key)} || barcode = ${q(key)})`, { fields: "id" });
        if (!p) {
          const j = (await col("join_barcodes").first(`barcode = ${q(key)}`)) || (await col("product_units").first(`barcode = ${q(key)}`));
          p = j ? { id: j.product } : null;
        }
        if (!p) { miss.push(f.name); continue; }
        await uploadImage(p.id, f);
        ok++;
      } catch (err) {
        miss.push(`${f.name} (${err.message})`);
      }
    }
    btn.textContent = "ใส่รูปหลายไฟล์";
    await dialog({
      title: "ใส่รูปหลายไฟล์",
      body: `<p>ใส่รูปแล้ว <b>${ok}</b> จาก ${files.length} ไฟล์</p>${miss.length ? `<p class="mut">ไม่พบสินค้าที่รหัสหรือบาร์โค้ดตรงกับชื่อไฟล์ ${miss.length} ไฟล์:</p><div style="max-height:240px;overflow:auto;font-size:13px">${miss.map(esc).join("<br>")}</div>` : ""}`,
      buttons: [{ label: "ตกลง", cls: "p", value: true }],
    });
    if (items.length) await search();
  }
  function selectRow(i) {
    if (i === sel) return;
    sel = i;
    $$("#pgrid tbody tr").forEach((tr) => tr.classList.toggle("sel", +tr.dataset.i === i));
    loadDetail();
  }

  // ---------- Join Barcode ----------
  function paintJoins() {
    $("#jrows").innerHTML = joins.map((j, i) => `<tr data-j="${i}" class="${i === jsel ? "sel" : ""}"><td>${esc(j.barcode)}</td></tr>`).join("");
    $("#jcount").textContent = joins.length;
  }
  async function addJoin() {
    const p = cur();
    if (!p) return toast("เลือกสินค้าก่อน", "err");
    const r = await dialog({
      title: `เพิ่มบาร์โค้ดร่วม: ${p.name}`,
      body: `<label>สแกนหรือพิมพ์บาร์โค้ด<input id="jb" required autofocus autocomplete="off"></label><p class="mut">สแกนบาร์โค้ดนี้ที่หน้าขายจะได้สินค้านี้</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "เพิ่ม", cls: "p", submit: true }],
      async onSubmit(dlg) {
        const bc = $("#jb", dlg).value.trim();
        const dup = (await col("products").first(`barcode = ${q(bc)}`)) || (await col("product_units").first(`barcode = ${q(bc)}`));
        if (dup) { toast("บาร์โค้ดนี้เป็นบาร์โค้ดหลักหรือบาร์โค้ดหน่วยของสินค้าอื่นอยู่แล้ว", "err"); return false; }
        return col("join_barcodes").create({ product: p.id, barcode: bc });
      },
    });
    if (r) { await loadDetail(); toast("เพิ่มบาร์โค้ดร่วมแล้ว"); }
  }
  async function delJoin() {
    const j = joins[jsel];
    if (!j) return toast("เลือกบาร์โค้ดร่วมที่จะลบก่อน", "err");
    if (!(await confirmBox(`ลบบาร์โค้ดร่วม ${j.barcode}?`, "ลบ"))) return;
    await col("join_barcodes").remove(j.id);
    await loadDetail();
  }

  // ---------- Unit Detail ----------
  function paintUnits() {
    const p = cur();
    const heads = ["ใช้บ่อย", "Barcode หน่วย", "หน่วยใหญ่", "หน่วยกลาง", "#จน.หน่วยกลาง/หน่วยใหญ่", "#จน.หน่วยเล็ก/หน่วยใหญ่", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5", "#ราคาขายต่ำสุด", ...NUMS.map((n) => `#จำนวนที่ได้ราคา ${n}`)];
    $("#ugrid").innerHTML = `<table><thead><tr>${heads.map((h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join("")}</tr></thead><tbody>${unitsOf
      .map(
        (u, i) => `<tr data-u="${i}" class="${i === usel ? "sel" : ""}"><td class="c">${u.use_default ? "✔" : ""}</td><td>${esc(u.barcode)}</td><td>${esc(u.name)}</td><td>${esc(u.m_unit || "")}</td>
        <td class="n">${u.m_unit ? fm(u.m_per_l) : ""}</td><td class="n">${fm(u.factor)} ${esc(p?.unit || "")}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="n">${fm(u["price" + n])}</td>`).join("")}
        <td class="n">${fm(u.min_price)}</td>${NUMS.map((n) => `<td class="n">${fm(u["num_price" + n])}</td>`).join("")}</tr>`
      )
      .join("")}</tbody></table>`;
    $("#ucount").textContent = `${unitsOf.length} รายการ`;
  }
  async function editUnit(u) {
    const p = cur();
    if (!p) return toast("เลือกสินค้าก่อน", "err");
    if (await unitDialog(p, u)) await loadDetail();
  }
  async function delUnit() {
    if (await deleteUnit(cur(), unitsOf[usel])) await loadDetail();
  }
  // ใช้บ่อย: the unit offered first; only one per product
  async function toggleDefault() {
    if (await setDefaultUnit(unitsOf, unitsOf[usel])) await loadDetail();
  }

  // ---------- product buttons ----------
  const after = async (rec) => {
    if (!rec) return;
    await search();
    const i = items.findIndex((p) => p.id === rec.id);
    if (i >= 0) { sel = -1; selectRow(i); $(`#pgrid tr[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" }); }
  };
  const need = () => cur() || (toast("เลือกสินค้าก่อน", "err"), null);
  $("#b_add").addEventListener("click", async () => after(await editProduct(null, { groups, brands, suppliers })));
  $("#b_clone").addEventListener("click", async () => {
    const p = need();
    if (p) after(await editProduct({ ...p, id: undefined, code: "", barcode: "", name: p.name + " (copy)" }, { groups, brands, suppliers, clone: true }));
  });
  $("#b_edit").addEventListener("click", async () => {
    const p = need();
    if (p) after(await editProduct(await col("products").get(p.id), { groups, brands, suppliers }));
  });
  $("#b_del").addEventListener("click", async () => {
    const p = need();
    if (!p) return;
    if (await cancelProduct(p)) await search();
  });
  $("#b_search").addEventListener("click", () => search().catch((e) => toast(e.message, "err")));
  $("#b_pdup")?.addEventListener("click", async () => {
    try {
      await productDuplicateWindow({ brandName, groupName, onDone: () => (items.length ? search() : null) });
    } catch (err) {
      toast(err.message, "err");
    }
  });
  $("#b_jadd").addEventListener("click", () => (mgr ? addJoin() : toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err")));
  $("#b_jdel").addEventListener("click", () => (mgr ? delJoin() : toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err")));
  $("#b_uadd").addEventListener("click", () => editUnit(null));
  $("#b_uedit").addEventListener("click", () => (unitsOf[usel] ? editUnit(unitsOf[usel]) : toast("เลือกหน่วยก่อน", "err")));
  $("#b_udel").addEventListener("click", delUnit);
  $("#b_udef").addEventListener("click", toggleDefault);
  for (const [id, name] of [["b_multi", "Multi Edit"], ["b_print", "Print"], ["b_xadd", "เพิ่มจาก Excel"], ["b_xedit", "แก้ไขจาก Excel"], ["b_vol", "Extra Volume"], ["b_raw", "Raw Material"]]) {
    $("#" + id).addEventListener("click", () => soon(name));
  }
  $("#b_close").addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/sell")));
  $("#f_lastbuy")?.addEventListener("change", paintGrid);
  $(".pfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  for (const id of ["f_status", "f_group", "f_brand", "f_limit"]) $("#" + id).addEventListener("change", search);
  $("#pgrid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) selectRow(+tr.dataset.i); });
  $("#pgrid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-i]")) $("#b_edit").click(); });
  $("#ugrid").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-u]"); if (tr) { usel = +tr.dataset.u; paintUnits(); } });
  $("#ugrid").addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-u]")) $("#b_uedit").click(); });
  $("#jrows").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-j]"); if (tr) { jsel = +tr.dataset.j; paintJoins(); } });

  const onKey = (e) => {
    if (document.querySelector("dialog[open]") || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
    const map = { 1: "#b_uadd", 2: "#b_uedit", 3: "#b_udel", 4: "#b_udef", 6: "#b_jadd", 7: "#b_jdel" };
    if (map[e.key]) { e.preventDefault(); $(map[e.key]).click(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
      selectRow(i);
      $(`#pgrid tr[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
    }
  };
  document.addEventListener("keydown", onKey);
  // like SabuySoft the list starts empty: type, then Enter or Search (ค้นหา)
  paintGrid();
  paintUnits();
  paintJoins();
  $("#f_name").focus();
  // delete junk products for good: cancelled, exactly this name, no history (the server checks and backs up first)
  async function purge() {
    const pick = await dialog({
      title: "ลบสินค้าขยะถาวร",
      body: `<label class="chk"><input type="checkbox" id="pall" checked> สินค้าที่ยกเลิกแล้วทั้งหมด (ทุกชื่อ)</label>
        <label>หรือเฉพาะชื่อสินค้า (ต้องตรงทั้งชื่อ)<input id="pname" value="" disabled></label>
        <p class="mut">ลบเฉพาะสินค้าที่ <b>ยกเลิกแล้ว</b> ชื่อตรงกันทุกตัวอักษร และ <b>ไม่มีประวัติเลย</b> (ไม่มีบิลขาย ซื้อ ความเคลื่อนไหวสต็อก หรือสต็อกคงเหลือ) ตัวที่มีประวัติจะถูกข้ามไว้ · โปรแกรมสำรองฐานข้อมูลก่อนลบทุกครั้ง</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ตรวจดูก่อน", cls: "p", submit: true }],
      onOpen: (dlg) => $("#pall", dlg).addEventListener("change", (e) => { $("#pname", dlg).disabled = e.target.checked; if (!e.target.checked) $("#pname", dlg).focus(); }),
      onSubmit: (dlg) => ($("#pall", dlg).checked ? { all: true } : $("#pname", dlg).value.trim() ? { name: $("#pname", dlg).value.trim() } : null),
    });
    if (!pick) return;
    const what = pick.all ? "สินค้าที่ยกเลิกแล้ว" : `สินค้าชื่อ "${pick.name}"`;
    const pre = await api("/pos/products/purge", { method: "POST", body: { ...pick, dry: true } });
    if (!pre.deletable) return toast(pre.found ? `พบ ${pre.found} รายการ แต่ทุกตัวมีประวัติ จึงลบไม่ได้` : `ไม่พบ${what}ที่ยกเลิกแล้ว`, "err");
    if (!(await confirmBox(`ลบ${what} ถาวร ${pre.deletable} รายการ?${pre.kept ? `\n(ข้ามตัวที่มีประวัติ ${pre.kept} รายการ)` : ""}\nลบแล้วเอาคืนได้จากไฟล์สำรองที่ทำก่อนลบเท่านั้น`, "ลบถาวร"))) return;
    const r = await api("/pos/products/purge", { method: "POST", body: pick });
    toast(`ลบแล้ว ${r.deleted} รายการ${r.kept ? ` · ข้ามตัวที่มีประวัติ ${r.kept}` : ""}`);
    if (items.length) await search();
  }
  $("#b_purge")?.addEventListener("click", () => purge().catch((e) => toast(e.message, "err")));
  $("#b_pics")?.addEventListener("click", () => bulkPics().catch((e) => toast(e.message, "err")));
  return () => {
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("paste", onPaste);
  };
}

// the product's own fields (its extra units are edited in Unit Detail)
// ---------- unit dialogs, also used by the Select Product window of the sell screen (pick.js) ----------
export async function unitDialog(p, u) {
  if (!auth.can("ManageProductUnit")) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return false; }
  const isNew = !u;
  u = u || { factor: 1 };
  const num = (label, name, v) => field(label, name, v ?? 0, 'type="number" step="any" min="0"');
  const ok = await dialog({
    title: `${isNew ? "เพิ่มหน่วย" : "แก้ไขหน่วย"}: ${p.name}`,
    wide: true,
    body: `<div class="g3">${field("หน่วยใหญ่", "name", u.name, 'list="unitlist" required autofocus')}${field("Barcode หน่วย", "barcode", u.barcode)}${num(`จน.หน่วยเล็ก (${p.unit}) / หน่วยใหญ่`, "factor", u.factor)}</div>
      <div class="g3">${field("หน่วยกลาง", "m_unit", u.m_unit, 'list="unitlist"')}${num("จน.หน่วยกลาง / หน่วยใหญ่", "m_per_l", u.m_per_l)}<span></span></div>
      <div class="g5">${[1, 2, 3, 4, 5].map((n) => num("ราคาขาย " + n, "price" + n, u["price" + n])).join("")}</div>
      <div class="g5">${num("ราคาขายต่ำสุด", "min_price", u.min_price)}${NUMS.map((n) => num(`จำนวนที่ได้ราคา ${n}`, "num_price" + n, u["num_price" + n])).join("")}</div>`,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }],
    async onSubmit(dlg) {
      const d = formData(dlg.querySelector(".dlg-body"));
      if (!(Number(d.factor) > 0)) { toast("จน.หน่วยเล็ก/หน่วยใหญ่ ต้องมากกว่า 0", "err"); return false; }
      d.product = p.id;
      if (isNew) await col("product_units").create(d);
      else await col("product_units").update(u.id, d);
      addUnitName(d.name);
    },
  });
  return !!ok;
}
export async function deleteUnit(p, u) {
  if (!u) { toast("เลือกหน่วยที่จะลบก่อน", "err"); return false; }
  if (!auth.can("ManageProductUnit")) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return false; }
  if (!(await confirmBox(`ลบหน่วย ${u.name} ของ ${p.name}?`, "ลบ"))) return false;
  await col("product_units").remove(u.id);
  return true;
}
export async function setDefaultUnit(units, u) {
  if (!u) { toast("เลือกหน่วยก่อน", "err"); return false; }
  if (!auth.can("ManageProductUnit")) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return false; }
  const on = !u.use_default;
  for (const x of units) if (x.use_default && x.id !== u.id && on) await col("product_units").update(x.id, { use_default: false });
  await col("product_units").update(u.id, { use_default: on });
  return true;
}
// Delete (ยกเลิก) a product: kept with its history, can't be sold any more
export async function cancelProduct(p) {
  if (!auth.can("CancelProduct")) { toast("ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)", "err"); return false; }
  if (!p.active) { toast("สินค้านี้ยกเลิกไปแล้ว"); return false; }
  if (!(await confirmBox(`ยกเลิกสินค้า ${p.name}? (ไม่ลบประวัติ ขายไม่ได้อีก เปิดใช้คืนได้ที่ Edit)`, "ยกเลิกสินค้า"))) return false;
  await col("products").update(p.id, { active: false });
  toast("ยกเลิกสินค้าแล้ว");
  return true;
}

export async function editProduct(p, { groups, brands, suppliers, clone }) {
  const isNew = !p || clone;
  const mgr = auth.can(isNew ? "AddProduct" : "EditProduct");
  p = p || { active: true, vat: true, allow_decimal: false, unit: "ชิ้น" };
  const num = (label, name) => field(label, name, p[name] || 0, 'type="number" step="any" min="0"');
  return dialog({
    title: clone ? `Clone: ${p.name}` : isNew ? "Add (เพิ่มสินค้า)" : `Edit (แก้ไข): ${p.name}`,
    wide: true,
    body: `<fieldset ${mgr ? "" : "disabled"} style="border:0;padding:0;margin:0;display:grid;gap:10px">
      <div class="g3">${field("รหัสสินค้า", "code", p.code)}${field("Barcode หลัก", "barcode", p.barcode)}${field("หน่วยเล็กที่สุด", "unit", p.unit, 'list="unitlist" required')}</div>
      ${field("ชื่อสินค้า", "name", p.name, "required")}
      <div class="g5">${[1, 2, 3, 4, 5].map((n) => num("ราคาขาย " + n, "price" + n)).join("")}</div>
      <div class="g5">${num("ราคาขายต่ำสุด", "min_price")}${NUMS.map((n) => num(`จำนวนที่ได้ราคาช่อง ${n}`, "num_price" + n)).join("")}</div>
      <div class="g5">${num("ต้นทุนมาตรฐาน", "std_cost")}
        ${select("กลุ่มสินค้า", "group", [["", "- ไม่ระบุกลุ่มสินค้า -"], ...groups.filter((g) => g.active || g.id === p.group).map((g) => [g.id, g.name])], p.group)}${select("Brand (ยี่ห้อสินค้า)", "brand", [["", "- ไม่ระบุยี่ห้อสินค้า -"], ...brands.filter((g) => g.active || g.id === p.brand).map((g) => [g.id, g.name])], p.brand)}
        ${select("Supplier หลัก", "main_supplier", [["", "-"], ...suppliers.map((g) => [g.id, g.name])], p.main_supplier)}</div>
      <div class="g3">${field("Location (ที่เก็บ)", "location", p.location)}${field("Comment", "comment", p.comment)}<span></span></div>
      <div class="row">${checkbox("จำนวนเป็นทศนิยมได้ (เช่น กิโลกรัม)", "allow_decimal", p.allow_decimal)}${checkbox("คิด VAT", "vat", p.vat)}${checkbox("สินค้าขายดี (F7)", "hot", p.hot)}${checkbox("ใช้งาน", "active", p.active)}</div>
      ${isNew ? '<p class="mut">หน่วยใหญ่ (เช่น ลัง, คิว) เพิ่มได้ที่ Unit Detail ด้านล่างหลังบันทึกสินค้า</p>' : `<p class="mut">คงเหลือ ${fq(p.stock_qty)} ${esc(p.unit)} · ทุนซื้อล่าสุด ${fm(p.last_buy_cost, 4)} (ไม่รวม VAT ต่อ ${esc(p.unit)}) · ปรับสต็อกได้ที่เมนู Stock</p>`}
      </fieldset>`,
    buttons: mgr ? [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }] : [{ label: "ปิด", value: null }],
    async onSubmit(dlg) {
      const data = formData(dlg.querySelector("fieldset"));
      const rec = isNew ? await col("products").create(data) : await col("products").update(p.id, data);
      addUnitName(data.unit);
      toast("บันทึกสินค้าแล้ว");
      return rec;
    },
  });
}
