// Product (สินค้า): laid out like SabuySoft's Product window.
// Search fields on top, Product Detail grid + Join Barcode (บาร์โค้ดร่วม) on the right,
// buttons, then Unit Detail (รายการหน่วย) of the selected product with its own buttons.
// Keys like SabuySoft: 1-4 unit buttons, 6/7 add/delete join barcode (when not typing in a field).
import { api, auth, col, q } from "../api.js";
import { myBranch, stockByBranch } from "../branch.js";
import { productDuplicateWindow } from "./product-dups.js";
import { pickContact } from "../pick.js";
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
        <div class="cap"><span>Unit Detail (รายการหน่วย) <b id="uname" class="uname"></b></span><span id="ucount">0 รายการ</span></div>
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
    const heads = ["#ID", "รหัสสินค้า", "Barcode หลัก", "ชื่อสินค้า", "#Stock", "#ราคาขาย 1", "#ราคาขาย 2", "#ราคาขาย 3", "#ราคาขาย 4", "#ราคาขาย 5", "#ราคาขายต่ำสุด", "#ต้นทุนมาตรฐาน", "หน่วยเล็กที่สุด", ...NUMS.map((n) => `#จำนวนที่ได้ราคาช่อง ${n}`), "กลุ่มสินค้า", "Brand (ยี่ห้อสินค้า)", "Location (ที่เก็บ)", ...(showCost() ? ["#ราคาซื้อล่าสุด ก่อน Vat"] : [])];
    $("#pgrid").innerHTML = `<table><thead><tr>${heads.map((h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join("")}</tr></thead><tbody>${items
      .map(
        (p, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${p.active ? "" : "void"}"><td class="n">${p.legacy_pn ? Number(p.legacy_pn).toLocaleString("en-US") : ""}</td><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td class="nm">${esc(p.name)}</td>
        <td class="n stk">${fm(qtyOf(p))}</td>${["price1", "price2", "price3", "price4", "price5", "min_price"].map((k) => `<td class="n pr${Number(p[k]) ? "" : " z"}">${fm(p[k])}</td>`).join("")}<td class="n${Number(p.std_cost) ? "" : " zc"}">${fm(p.std_cost)}</td><td>${esc(p.unit)}</td>
        ${NUMS.map((n) => `<td class="n vol">${fm(p["num_price" + n])}</td>`).join("")}<td>${esc(groupName.get(p.group) || "")}</td><td>${esc(brandName.get(p.brand) || "")}</td><td>${esc(p.location || "")}</td>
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
  const sorter = sortableHeads($("#pgrid"), () => ["legacy_pn", "code", "barcode", "name", null, "price1", "price2", "price3", "price4", "price5", "min_price", "std_cost", "unit", ...NUMS.map((n) => "num_price" + n), "group.name", "brand.name", "location", ...(showCost() ? ["last_buy_cost"] : [])], (sort) => {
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
    $("#uname").textContent = p ? p.name : "";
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
    if (p) after(await editProduct({ ...p, id: undefined, legacy_pn: 0, barcode: "", image: "" }, { groups, brands, suppliers, clone: true }));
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
  // ---------- Multi Edit = Edit Price (แก้ไขราคา, ส่วนลดสมาชิก) and Print, from the SabuySoft manual ----------
  // the rows picked with Ctrl + click (or right click > Select All Rows), else the selected row
  const picked = () => {
    const rows = [...$$("#pgrid tbody tr.csel")].map((tr) => items[+tr.dataset.i]).filter(Boolean);
    return rows.length ? rows : cur() ? [cur()] : [];
  };
  async function multiEdit() {
    if (!auth.can("EditProduct")) return toast("ไม่มีสิทธิ์แก้ไขสินค้า (ตั้งที่ Data > Officer > Access Level)", "err");
    const list = picked();
    if (!list.length) return toast("เลือกสินค้าก่อน (กด Ctrl ค้างแล้วคลิกเลือกหลายรายการ หรือคลิกขวา > Select All Rows)", "err");
    const PR = [["price1", "ราคาขาย 1"], ["price2", "ราคาขาย 2"], ["price3", "ราคาขาย 3"], ["price4", "ราคาขาย 4"], ["price5", "ราคาขาย 5"], ["min_price", "ราคาขายต่ำสุด"]];
    const MD = [["member_disc1", "ส่วนลดสมาชิก 1"], ["member_disc2", "ส่วนลดสมาชิก 2"], ["member_disc3", "ส่วนลดสมาชิก 3"]];
    const HOW = [["set", "ปรับให้ทุกรายการที่เลือก เป็นราคาเดียวกัน"], ["up", "เพิ่มราคาจากเดิม เป็น %"], ["down", "ลดราคาจากเดิม เป็น %"], ["cost", "ราคาซื้อล่าสุด ก่อน Vat + %"], ["costvat", "ราคาซื้อล่าสุด รวม Vat + %"]];
    const ROUND = [["none", "ไม่ปัดเศษ"], ["1", "ปัดเป็นจำนวนเต็ม"], ["10u", "ปัดหลักสิบ ขึ้น"], ["10d", "ปัดหลักสิบ ลง"], ["100u", "ปัดหลักร้อย ขึ้น"], ["100d", "ปัดหลักร้อย ลง"], ["1000u", "ปัดหลักพัน ขึ้น"], ["1000d", "ปัดหลักพัน ลง"]];
    const r = await dialog({
      title: `แก้ไขราคา, ส่วนลดสมาชิก (Edit Price) · ${list.length.toLocaleString("th-TH")} รายการที่เลือก`,
      wide: true,
      body: `<div class="mped">
        <label class="chk"><input type="checkbox" id="m_p" checked> Edit Price (ปรับราคา)</label>
        <div class="mp-a">${select("วิธีปรับราคา", "how", HOW, "set", 'id="m_how"')}${select("การปัดเศษ", "round", ROUND, "none", 'id="m_round"')}</div>
        <table class="mp-t"><thead><tr><th>ปรับ</th><th>ช่องราคา</th><th class="n" id="m_vh">ราคา (บาท)</th></tr></thead><tbody>${PR.map(([k, t], i) => `<tr><td class="c"><input type="checkbox" data-k="${k}" ${i === 0 ? "checked" : ""}></td><td>${t}</td><td><input type="number" step="any" min="0" data-v="${k}" class="n" value="0"></td></tr>`).join("")}</tbody></table>
        <label class="chk"><input type="checkbox" id="m_d"> Edit Member Discount (ปรับส่วนลดสมาชิก)</label>
        <table class="mp-t"><thead><tr><th>ปรับ</th><th>ส่วนลด</th><th class="n">%</th></tr></thead><tbody>${MD.map(([k, t]) => `<tr><td class="c"><input type="checkbox" data-dk="${k}"></td><td>${t}</td><td><input type="number" step="any" min="0" max="100" data-dv="${k}" class="n" value="0"></td></tr>`).join("")}</tbody></table>
        <p class="mut">ถ้าปัดเศษแล้วได้ 0 บาท โปรแกรมจะปัดเป็นจำนวนเต็มแทน (เช่น 755.9 เป็น 756)</p></div>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "✔ OK (แก้ไขรายการสินค้า)", cls: "p", submit: true }],
      onOpen(dlg) {
        const head = () => ($("#m_vh", dlg).textContent = $("#m_how", dlg).value === "set" ? "ราคา (บาท)" : "%");
        $("#m_how", dlg).addEventListener("change", head);
      },
      onSubmit(dlg) {
        const prices = $("#m_p", dlg).checked ? [...dlg.querySelectorAll("[data-k]:checked")].map((c) => [c.dataset.k, Number(dlg.querySelector(`[data-v="${c.dataset.k}"]`).value) || 0]) : [];
        const discs = $("#m_d", dlg).checked ? [...dlg.querySelectorAll("[data-dk]:checked")].map((c) => [c.dataset.dk, Number(dlg.querySelector(`[data-dv="${c.dataset.dk}"]`).value) || 0]) : [];
        if (!prices.length && !discs.length) { toast("ติ๊กช่องที่จะปรับก่อน", "err"); return false; }
        return { prices, discs, how: $("#m_how", dlg).value, round: $("#m_round", dlg).value };
      },
    });
    if (!r) return;
    const vat = 1 + (Number((await col("settings").first("id != ''").catch(() => null))?.vat_rate ?? 7) / 100);
    const roundIt = (x) => {
      if (r.round === "none") return Math.round(x * 100) / 100;
      if (r.round === "1") return Math.round(x);
      const step = parseInt(r.round);
      const y = r.round.endsWith("u") ? Math.ceil(x / step) * step : Math.floor(x / step) * step;
      return y > 0 ? y : Math.round(x); // never round a price down to 0
    };
    const calc = (p, k, v) => {
      const old = Number(p[k]) || 0;
      const cost = Number(p.last_buy_cost) || 0;
      const x = { set: v, up: old * (1 + v / 100), down: old * (1 - v / 100), cost: cost * (1 + v / 100), costvat: cost * vat * (1 + v / 100) }[r.how];
      return Math.max(0, roundIt(x));
    };
    const changes = list.map((p) => ({ p, data: Object.fromEntries([...r.prices.map(([k, v]) => [k, calc(p, k, v)]), ...r.discs]) }));
    const sample = changes.slice(0, 5).map((c) => `${c.p.name}: ${r.prices.map(([k]) => `${fm(c.p[k])} → ${fm(c.data[k])}`).join(", ")}`).join("\n");
    if (!(await confirmBox(`ปรับ ${list.length.toLocaleString("th-TH")} รายการ?\n${sample}${list.length > 5 ? "\n..." : ""}`, "ปรับราคา"))) return;
    const { busyStart, busyEnd } = await import("../busy.js");
    busyStart();
    let ok = 0;
    try {
      for (const c of changes) { await col("products").update(c.p.id, c.data); ok++; }
    } catch (err) {
      toast(`ปรับได้ ${ok} รายการ แล้วติดปัญหา: ${err.message}`, "err");
    } finally { busyEnd(); }
    if (ok === changes.length) toast(`ปรับราคาแล้ว ${ok.toLocaleString("th-TH")} รายการ`);
    await loadPage(page);
  }
  // Print (พิมพ์): a price list of the products found (or only the picked ones), Price 1-3, paper 9x5.5 / 9x11 in
  async function printList() {
    const r = await dialog({
      title: "Print (พิมพ์รายการสินค้า)",
      body: `<div class="g2">
        <label class="chk"><input type="checkbox" id="pp1" checked> ราคาขาย 1</label><label class="chk"><input type="checkbox" id="pp2"> ราคาขาย 2</label>
        <label class="chk"><input type="checkbox" id="pp3"> ราคาขาย 3</label><label class="chk"><input type="checkbox" id="pstk"> Stock</label>
        ${select("ขนาดกระดาษ", "paper", [["s", "9 x 5.5 นิ้ว"], ["l", "9 x 11 นิ้ว"]], "l", 'id="ppaper"')}
        <label class="chk"><input type="checkbox" id="pborder" checked> Print Border (พิมพ์เส้นตาราง)</label>
        <label class="chk" style="grid-column:1/-1"><input type="checkbox" id="ponly"> Print Only Select Item (พิมพ์เฉพาะรายการที่เลือก)</label></div>
        <p class="mut">เลือกเครื่องพิมพ์และดูตัวอย่างก่อนพิมพ์ได้ในหน้าต่างพิมพ์ของเบราว์เซอร์</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "🖨 OK (พิมพ์)", cls: "p", submit: true }],
      onSubmit: (dlg) => ({ p: [1, 2, 3].filter((n) => $("#pp" + n, dlg).checked), stk: $("#pstk", dlg).checked, paper: $("#ppaper", dlg).value, border: $("#pborder", dlg).checked, only: $("#ponly", dlg).checked }),
    });
    if (!r) return;
    let list = r.only ? picked() : lastQuery ? await col("products").all(lastQuery) : items;
    if (!list.length) return toast("ไม่มีรายการให้พิมพ์ (กด Search ก่อน)", "err");
    const bq2 = r.stk ? await stockByBranch(list.map((p) => p.id)) : null;
    const { doPrint } = await import("../print.js");
    const b = r.border ? "border:1px solid #888;" : "";
    const td = `style="${b}padding:1px 4px"`;
    const tdn = `style="${b}padding:1px 4px;text-align:right"`;
    await doPrint(`<style>@page{size:9in ${r.paper === "s" ? "5.5in" : "11in"};margin:8mm}</style>
      <div style="font:12px sans-serif"><h3 style="margin:0 0 4px">รายการสินค้า (${list.length.toLocaleString("th-TH")} รายการ) · ${new Date().toLocaleString("th-TH")}</h3>
      <table style="border-collapse:collapse;width:100%"><thead><tr><th ${td}>ID</th><th ${td}>รหัสสินค้า</th><th ${td}>Barcode</th><th ${td}>ชื่อสินค้า</th><th ${td}>หน่วย</th>${r.stk ? `<th ${tdn}>Stock</th>` : ""}${r.p.map((n) => `<th ${tdn}>ราคาขาย ${n}</th>`).join("")}</tr></thead>
      <tbody>${list.map((p) => `<tr><td ${tdn}>${p.legacy_pn || ""}</td><td ${td}>${esc(p.code)}</td><td ${td}>${esc(p.barcode)}</td><td ${td}>${esc(p.name)}</td><td ${td}>${esc(p.unit)}</td>${r.stk ? `<td ${tdn}>${fq(stockBranch ? bq2[p.id]?.[stockBranch.id] || 0 : p.stock_qty)}</td>` : ""}${r.p.map((n) => `<td ${tdn}>${fm(p["price" + n])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
  }
  $("#b_multi").addEventListener("click", () => multiEdit().catch((err) => toast(err.message, "err")));
  $("#b_print").addEventListener("click", () => printList().catch((err) => toast(err.message, "err")));
  for (const [id, name] of [["b_xadd", "เพิ่มจาก Excel"], ["b_xedit", "แก้ไขจาก Excel"], ["b_vol", "Extra Volume"], ["b_raw", "Raw Material"]]) {
    $("#" + id).addEventListener("click", () => soon(name));
  }
  $("#b_close").addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/sell")));
  $("#f_lastbuy")?.addEventListener("change", paintGrid);
  $(".pfilter").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  for (const id of ["f_status", "f_group", "f_brand", "f_limit"]) $("#" + id).addEventListener("change", search);
  // Ctrl + click picks several rows (for Multi Edit / Print Only Select Item), like SabuySoft
  $("#pgrid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    if (e.ctrlKey || e.metaKey) {
      if (!$$("#pgrid tbody tr.csel").length && sel >= 0) $(`#pgrid tr[data-i="${sel}"]`)?.classList.add("csel");
      tr.classList.toggle("csel");
    }
    selectRow(+tr.dataset.i);
  });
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
  // like SabuySoft: the list is filled as soon as the window opens (first page of 100, sorted by name)
  search().catch((e) => toast(e.message, "err"));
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

// Product Add / Edit (เพิ่ม / แก้ไขรายการสินค้า): laid out like SabuySoft's window of the same name.
// Clone opens the Add window filled from the chosen product (SabuySoft keeps name and code, clears barcode and picture).
export async function editProduct(p, { groups, brands, suppliers, clone }) {
  const isNew = !p || !p.id;
  const mgr = auth.can(isNew ? "AddProduct" : "EditProduct");
  p = p ? { ...p } : { active: true, vat: true, allow_decimal: false, unit: "ชิ้น" };
  const [last, units, br] = await Promise.all([
    isNew ? col("products").list({ sort: "-legacy_pn", perPage: 1, fields: "legacy_pn", skipTotal: 1 }).catch(() => null) : null,
    col("units").all({ sort: "name" }).catch(() => []),
    myBranch().catch(() => null),
  ]);
  const pid = isNew ? (last?.items?.[0]?.legacy_pn || 0) + 1 : p.legacy_pn || "";
  // Alert (เตือนเมื่อใกล้หมด) is per branch (Data > Product Extended > Set Reorder Point): the branch worked in
  const alert = !isNew && br ? await col("product_alerts").first(`product = ${q(p.id)} && branch = ${q(br.id)}`).catch(() => null) : null;
  const alertOn = alert && !alert.cancelled;
  const n2 = (v) => Number(v || 0).toFixed(2);
  const num = (name, v, extra = "") => `<input class="pe-n" type="number" step="any" min="0" name="${name}" value="${n2(v ?? p[name])}" ${extra}>`;
  const sup = suppliers.find((x) => x.id === p.main_supplier);
  const unitOpts = [...new Set([p.unit, ...units.map((u) => u.name)].filter(Boolean))];
  const costEx = Number(p.last_buy_cost || 0);
  const costIn = costEx * 1.07;
  const profit = (v) => (costIn > 0 ? `กำไร ${(((Number(v) || 0) - costIn) / costIn * 100).toFixed(2)}%` : "");
  const priceHead = (lab, name) => `<div class="pe-ph">${!isNew && mgr ? `<span class="pe-pf" data-pf="${name}">${profit(p[name])}</span>` : ""}<span>${lab}</span></div>`;
  let picFile = null;
  const ok = await dialog({
    title: isNew ? "Product Add ( เพิ่มรายการสินค้า )" : "Product Edit ( แก้ไขรายการสินค้า )",
    wide: true,
    body: `<fieldset ${mgr ? "" : "disabled"} class="pe">
      <div class="pe-top">
        <div class="pe-l">
          <label class="pe-r req">* Name (ชื่อสินค้า)</label><input name="name" value="${esc(p.name || "")}" required autofocus class="pe-w3">
          <label class="pe-r">Product Code</label><input name="code" value="${esc(p.code || "")}" class="pe-w1"><span></span>
          <label class="pe-r">Main Barcode (บาร์โค้ดหลัก)</label><input name="barcode" value="${esc(p.barcode || "")}" class="pe-w1">${isNew ? `<label class="chk"><input type="checkbox" id="pe_auto"> Auto Generate Code (Same as ID)</label>` : "<span></span>"}
          <button type="button" class="pe-picbtn" id="pe_pic">Picture Location (ไฟล์รูปภาพ)</button><input id="pe_picname" readonly class="pe-w3" value="${esc(p.image || "")}">
          <label class="pe-r">Product Group (กลุ่มสินค้า)</label><select name="group" class="pe-w2">${[["", "- ไม่ระบุกลุ่มสินค้า -"], ...groups.filter((g) => g.active !== false || g.id === p.group).map((g) => [g.id, g.name])].map(([v, t]) => `<option value="${esc(v)}" ${v === (p.group || "") ? "selected" : ""}>${esc(t)}</option>`).join("")}</select><span></span>
          <label class="pe-r">Brand (ยี่ห้อสินค้า)</label><select name="brand" class="pe-w2">${[["", "- ไม่ระบุยี่ห้อสินค้า -"], ...brands.filter((g) => g.active !== false || g.id === p.brand).map((g) => [g.id, g.name])].map(([v, t]) => `<option value="${esc(v)}" ${v === (p.brand || "") ? "selected" : ""}>${esc(t)}</option>`).join("")}</select><span></span>
          <label class="pe-r">Main Supplier (ผู้จำหน่ายหลัก)</label><div class="pe-sup"><input id="pe_sup" readonly value="${esc(sup?.name || "")}" title="ดับเบิลคลิกเพื่อล้าง"><input type="hidden" name="main_supplier" value="${esc(p.main_supplier || "")}"><button type="button" id="pe_f5" class="pe-f5">[F5] Select From List</button></div><span></span>
          <label class="pe-r">Small Unit (หน่วยเล็กที่สุด)</label><div class="pe-unit"><input name="unit" value="${esc(p.unit || "")}" list="pe_units" required><datalist id="pe_units">${unitOpts.map((u) => `<option value="${esc(u)}">`).join("")}</datalist><span class="pe-hint">&lt;- ถ้าไม่มีให้เลือกสามารถพิมพ์เข้าไปได้</span></div>
          <label class="chk pe-hot"><input type="checkbox" name="hot" ${p.hot ? "checked" : ""}> Hot Product</label>
          <span></span><label class="chk"><input type="checkbox" name="allow_decimal" ${p.allow_decimal ? "checked" : ""}> Allow Decimal (จำนวนสินค้าเป็นทศนิยมได้)</label>
        </div>
        <div class="pe-id"><div><label>Product ID</label><output class="pe-pid">${esc(String(pid))}</output></div><div class="pe-picbox" id="pe_picbox">${!clone && p.id && imageUrl(p) ? `<img src="${imageUrl(p)}" alt="">` : ""}</div></div>
      </div>
      <div class="pe-price">
        <div class="pe-cost">${!isNew && auth.can("CanViewCost") ? `<label>ซื้อล่าสุดก่อน Vat</label><output>${fm(costEx)}</output><label>ซื้อล่าสุดรวม Vat</label><output>${fm(costIn)}</output>` : ""}</div>
        <div class="pe-plab"><b>Standard Price</b><br>(ราคาขายมาตรฐาน)</div>
        ${[1, 2, 3, 4, 5].map((n) => `<div>${priceHead("ราคาขาย " + n, "price" + n)}${num("price" + n)}</div>`).join("")}<div>${priceHead("ราคาขายต่ำสุด", "min_price")}${num("min_price")}</div>
        <div class="pe-plab"><b>Volume</b> (จำนวนที่สัมพันธ์ กับช่องราคาขาย)</div>
        <div><div class="pe-ph"><span>จำนวนที่ได้ราคาช่อง 1</span></div><output class="pe-v1">มากกว่า 0 ขึ้นไป</output></div>
        ${NUMS.map((n) => `<div><div class="pe-ph"><span>จำนวนที่ได้ราคาช่อง ${n}</span></div>${num("num_price" + n, undefined, 'class="pe-n g"')}</div>`).join("")}
        <div><div class="pe-ph"><span>Use Extra Volume</span></div><select name="extra_volume"><option value="">- ไม่ใช้ -</option></select></div>
      </div>
      <div class="pe-more">
        <label class="pe-r">Standard Cost (ต้นทุนมาตรฐาน)</label>${num("std_cost")}<span></span><span></span><span></span><span></span>
        <label class="chk pe-vat"><input type="checkbox" name="vat" ${p.vat !== false ? "checked" : ""}> VAT (คิดภาษีในใบขายที่มีภาษี)</label>
        <label class="pe-r">Member Discount (ส่วนลดสมาชิก 1)</label><span class="pe-pc">${num("member_disc1")} %</span><label class="pe-r">(ส่วนลดสมาชิก 2)</label><span class="pe-pc">${num("member_disc2")} %</span><label class="pe-r">(ส่วนลดสมาชิก 3)</label><span class="pe-pc">${num("member_disc3")} %</span>
        <label class="chk"><input type="checkbox" id="pe_alert" ${alertOn ? "checked" : ""}> Alert (เตือนเมื่อใกล้หมด)</label>
        <label class="pe-r">Dimension (ขนาด) - Width (กว้าง) - W</label>${num("width")}<label class="pe-r">Length (ยาว) - L</label>${num("length")}<label class="pe-r">Height (สูง) - H</label>${num("height")}
        <span class="pe-al">${num("", alert?.alert_qty, `id="pe_aq" ${alertOn ? "" : "disabled"}`)} <i>&lt;- จำนวนที่เตือน</i></span>
        <label class="pe-r">Net Weight (น้ำหนัก)</label>${num("net_weight")}<span></span><label class="pe-r pe-gw">Gross Weight (น้ำหนักรวมบรรจุภัณฑ์)</label>${num("gross_weight")}
        <span class="pe-al">${num("", alert?.must_have_qty, `id="pe_mq" ${alertOn ? "" : "disabled"}`)} <i>&lt;- จำนวนที่ต้องการให้มี</i></span>
      </div>
      <div class="pe-loc">
        <label class="pe-r">Location (ที่เก็บสินค้า)</label><input name="location" value="${esc(p.location || "")}" class="pe-locin">
        <div class="pe-r pe-mlc"><label class="chk"><input type="checkbox" id="pe_ml" ${String(p.comment || "").includes("\n") ? "checked" : ""}> (Multi Line)</label><span>Comment (หมายเหตุ)</span></div><span id="pe_cm">${String(p.comment || "").includes("\n") ? `<textarea name="comment" rows="3">${esc(p.comment || "")}</textarea>` : `<input name="comment" value="${esc(p.comment || "")}">`}</span>
      </div>
      ${!isNew ? `<div class="pe-st"><label class="pe-r">Status (สถานะ)</label><label class="chk"><input type="checkbox" id="pe_notuse" ${p.active === false ? "checked" : ""}> Not use (ไม่ใช้แล้ว)</label></div>` : ""}
      </fieldset>`,
    buttons: mgr
      ? [{ label: isNew ? "✔ OK (เพิ่ม)" : "✔ OK (แก้ไข)", value: true, cls: "p pe-ok", submit: true }, { label: isNew ? "✖ Close" : "✖ Cancel", value: null, cls: "pe-close" }]
      : [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      dlg.classList.add("pedlg");
      const fs = dlg.querySelector("fieldset");
      // buttons on the right like SabuySoft: OK first, then Close / Cancel
      dlg.querySelector(".dlg-btns").classList.add("pe-btns");
      const pickSup = async () => {
        const s = await pickContact("suppliers", "เลือกผู้จำหน่าย (Supplier)");
        if (!s) return;
        $("#pe_sup", dlg).value = s.name;
        $("[name=main_supplier]", dlg).value = s.id;
      };
      $("#pe_f5", dlg).addEventListener("click", pickSup);
      $("#pe_sup", dlg).addEventListener("click", pickSup);
      $("#pe_sup", dlg).addEventListener("dblclick", () => { $("#pe_sup", dlg).value = ""; $("[name=main_supplier]", dlg).value = ""; });
      dlg.addEventListener("keydown", (e) => { if (e.key === "F5") { e.preventDefault(); pickSup(); } });
      $("#pe_pic", dlg).addEventListener("click", async () => {
        const f = (await pickFiles())[0];
        if (!f) return;
        picFile = f;
        $("#pe_picname", dlg).value = f.name;
        $("#pe_picbox", dlg).innerHTML = `<img src="${URL.createObjectURL(f)}" alt="">`;
      });
      $("#pe_alert", dlg).addEventListener("change", (e) => { $("#pe_aq", dlg).disabled = $("#pe_mq", dlg).disabled = !e.target.checked; });
      $("#pe_ml", dlg).addEventListener("change", (e) => {
        const v = $("[name=comment]", dlg).value;
        $("#pe_cm", dlg).innerHTML = e.target.checked ? `<textarea name="comment" rows="3"></textarea>` : `<input name="comment">`;
        $("[name=comment]", dlg).value = e.target.checked ? v : v.replace(/\s*\n\s*/g, " ");
      });
      $("#pe_auto", dlg)?.addEventListener("change", (e) => { const c = $("[name=code]", dlg); c.disabled = e.target.checked; if (e.target.checked) c.value = String(pid); });
      // profit % above each price, from the last buy price with VAT (edit only)
      fs.addEventListener("input", (e) => {
        const f = dlg.querySelector(`[data-pf="${e.target.name}"]`);
        if (f) f.textContent = profit(e.target.value);
      });
      fs.querySelectorAll(".pe-n").forEach((i) => i.addEventListener("focus", () => i.select()));
    },
    async onSubmit(dlg) {
      const fs = dlg.querySelector("fieldset");
      const data = formData(fs);
      delete data[""];
      if ($("#pe_notuse", dlg)) data.active = !$("#pe_notuse", dlg).checked;
      if ($("#pe_auto", dlg)?.checked) { data.auto_code = true; data.code = ""; }
      const rec = isNew ? await col("products").create(data) : await col("products").update(p.id, data);
      addUnitName(data.unit);
      if (picFile) await uploadImage(rec.id, picFile).catch((e) => toast("บันทึกสินค้าแล้ว แต่บันทึกรูปไม่ได้: " + e.message, "err"));
      // Alert for the branch worked in
      if (br) {
        const on = $("#pe_alert", dlg).checked;
        const a = { alert_qty: Number($("#pe_aq", dlg).value) || 0, must_have_qty: Number($("#pe_mq", dlg).value) || 0 };
        if (on && alert) await col("product_alerts").update(alert.id, { ...a, cancelled: false });
        else if (on) await col("product_alerts").create({ ...a, product: rec.id, branch: br.id, cancelled: false });
        else if (alertOn) await col("product_alerts").update(alert.id, { cancelled: true });
      }
      toast("บันทึกสินค้าแล้ว");
      return rec;
    },
  });
  return ok;
}
