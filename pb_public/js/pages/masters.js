// Product groups, brands, units, branches
import { auth, col } from "../api.js";
import { $, esc, table, dialog, toast, field, checkbox, formData, confirmBox } from "../ui.js";

export async function render(app) {
  app.innerHTML = `<h2>กลุ่มสินค้า / ยี่ห้อ / หน่วย</h2><div class="row" style="align-items:flex-start">
    <div class="card" id="c_groups"></div><div class="card" id="c_brands"></div><div class="card" id="c_units"></div></div>`;
  await Promise.all([
    simpleList($("#c_groups"), "product_groups", "กลุ่มสินค้า"),
    simpleList($("#c_brands"), "brands", "ยี่ห้อ"),
    simpleList($("#c_units"), "units", "หน่วยนับ"),
  ]);
}

async function simpleList(box, collection, title) {
  const load = async () => {
    const items = await col(collection).all({ sort: "name" });
    box.innerHTML = `<h3>${title} (${items.length})</h3><form class="row" style="margin-bottom:8px"><input name="name" placeholder="เพิ่ม${title}" required><button class="p auto">เพิ่ม</button></form>
      ${table(["ชื่อ", ""], items.map((i) => `<tr><td>${esc(i.name)}</td><td style="text-align:right"><button class="link" data-ren="${i.id}" data-name="${esc(i.name)}">แก้ไข</button> <button class="d" data-del="${i.id}">ลบ</button></td></tr>`))}`;
    box.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await col(collection).create({ name: e.target.name.value.trim() });
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    });
  };
  box.addEventListener("click", async (e) => {
    const ren = e.target.closest("[data-ren]");
    const del = e.target.closest("[data-del]");
    try {
      if (ren) {
        const name = await dialog({
          title: "แก้ไขชื่อ",
          body: field("ชื่อ", "name", ren.dataset.name, "required"),
          buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", submit: true }],
          onSubmit: (dlg) => $("[name=name]", dlg).value.trim(),
        });
        if (name) { await col(collection).update(ren.dataset.ren, { name }); load(); }
      }
      if (del && (await confirmBox("ลบรายการนี้?", "ลบ"))) {
        await col(collection).remove(del.dataset.del);
        load();
      }
    } catch (err) {
      toast(err.message, "err");
    }
  });
  await load();
}

export async function renderBranches(app) {
  // laid out like SabuySoft's Branch (สาขา) window: Branch Name search, Branch Detail list, Edit, Set Default Property, Search, Close
  app.className = "full";
  const can = auth.can("EditBranch");
  app.innerHTML = `<div class="ssp grey">
    <div class="sfilter"><label class="w3">Branch Name (ชื่อสาขา)<input id="f_name" autofocus></label></div>
    <div class="cap"><span>Branch Detail (รายการสาขา)</span><span id="cnt">0 รายการ</span></div>
    <div class="grid" id="grid"></div>
    <div class="btnrow">
      ${can ? '<button type="button" id="b_add" class="ic"><i class="g">✚</i> Add (เพิ่มสาขา)</button>' : ""}
      <button type="button" id="b_edit" class="ic"><i>✎</i> Edit (แก้ไข)</button>
      <button type="button" id="b_pref" class="ic">Set Default Property (กำหนดค่าเริ่มต้นในการใช้โปรแกรมของสาขา)</button>
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
    </div>
    <div class="btnrow"><button type="button" id="b_close" class="cancelbtn">⏻ Close</button></div>
  </div>`;
  let items = [];
  let sel = 0;
  const H = ["#ID", "รหัสสาขา", "ชื่อกิจการ", "ชื่อสาขา", "สาขาตามกรมสรรพากร", "VAT", "เบอร์โทรศัพท์", "เบอร์โทรสาร", "เลขผู้เสียภาษี", "ที่อยู่", "Status"];
  const paint = () => {
    $("#grid").innerHTML = `<table><thead><tr>${H.map((h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join("")}</tr></thead><tbody>${items
      .map((b, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${b.active ? "" : "void"}"><td class="n">${b.legacy_no || ""}</td><td>${esc(b.code)}</td><td>${esc(b.company_name)}</td><td class="nm">${esc(b.name)}</td><td>${esc(b.rd_branch)}</td><td>${b.vat_registered ? "จด VAT" : "ไม่จด"}</td><td>${esc(b.tel)}</td><td>${esc(b.fax || "")}</td><td>${esc(b.tax_id)}</td><td class="addr">${esc(b.address)}</td><td>${b.active ? "" : "ไม่ใช้แล้ว"}</td></tr>`)
      .join("")}</tbody></table>`;
    $("#cnt").textContent = `${items.length} รายการ`;
  };
  const search = async () => {
    const w = $("#f_name").value.trim();
    items = await col("branches").all({ sort: "code", ...(w ? { filter: `name ~ ${JSON.stringify(w)} || code ~ ${JSON.stringify(w)}` } : {}) });
    sel = Math.min(sel, Math.max(0, items.length - 1));
    paint();
  };
  const row = (label, input, req) => `<label class="ssf-r"><span class="${req ? "req" : ""}">${req ? "* " : ""}${label}</span>${input}</label>`;
  const inp = (name, v, attrs = "") => `<input name="${name}" value="${esc(v ?? "")}" ${attrs}>`;
  const open = async (b) => {
    const isNew = !b;
    b = b || { active: true, vat_registered: true };
    const ok = await dialog({
      title: isNew ? "Add Branch (เพิ่มสาขา)" : "Edit Branch (แก้ไขสาขา)",
      wide: true,
      body: `<div class="ssf">
        ${row("Name (ชื่อกิจการ)", inp("company_name", b.company_name, 'placeholder="เว้นว่าง = ใช้ชื่อบริษัทในหน้า Company"'))}
        ${row("Branch Code (รหัสสาขา)", inp("code", b.code, 'maxlength="20" style="width:120px"'), true)}
        ${row("Branch Name (ชื่อสาขา)", inp("name", b.name, "required"), true)}
        ${row("Address (ที่อยู่)", `<textarea name="address" rows="2">${esc(b.address || "")}</textarea>`)}
        ${row("Tel (เบอร์โทรศัพท์)", inp("tel", b.tel))}
        ${row("FAX (เบอร์โทรสาร)", inp("fax", b.fax))}
        ${row("Tax Code (หมายเลขผู้เสียภาษี)", inp("tax_id", b.tax_id, 'maxlength="13"'))}
        ${row("สาขาตามกรมสรรพากร", inp("rd_branch", b.rd_branch, 'placeholder="เช่น สำนักงานใหญ่, 00001"'))}
        ${row("", `<label class="chk"><input type="checkbox" name="vat_registered" ${b.vat_registered ? "checked" : ""}> จดทะเบียน VAT (ออกใบกำกับภาษีได้)</label>`)}
        ${row("Status (สถานะ)", `<label class="chk"><input type="checkbox" name="_notuse" ${b.active ? "" : "checked"}> Not use (ไม่ใช้แล้ว)</label>`)}
        <p class="mut">ร้านที่ไม่ได้จด VAT ออกได้เฉพาะบิลเงินสด (CS) ถ้าลูกค้าต้องการใบกำกับภาษี ให้เลือก "ขายในนามร้าน" เป็นร้านที่จด VAT ในหน้าขาย</p></div>`,
      buttons: can ? [{ label: isNew ? "✔ OK (เพิ่ม)" : "✔ OK (แก้ไข)", cls: "p okbtn", value: true, submit: true }, { label: "✖ Cancel", value: null, cls: "cxbtn" }] : [{ label: "✖ Close", value: null, cls: "cxbtn" }],
      onOpen: (dlg) => dlg.classList.add("ssfdlg"),
      async onSubmit(dlg) {
        const v = (n) => dlg.querySelector(`[name="${n}"]`).value.trim();
        const data = { company_name: v("company_name"), code: v("code"), name: v("name"), address: v("address"), tel: v("tel"), fax: v("fax"), tax_id: v("tax_id"), rd_branch: v("rd_branch"),
          vat_registered: dlg.querySelector("[name=vat_registered]").checked, active: !dlg.querySelector("[name=_notuse]").checked };
        if (isNew) await col("branches").create(data);
        else await col("branches").update(b.id, data);
      },
    });
    if (ok) search();
  };
  const pick = () => items[sel] || (toast("เลือกสาขาก่อน", "err"), null);
  $("#b_add")?.addEventListener("click", () => open(null));
  $("#b_edit").addEventListener("click", () => { const b = pick(); if (b) open(b); });
  $("#b_pref").addEventListener("click", () => (location.hash = "#/settings?s=pref"));
  $("#b_search").addEventListener("click", search);
  $("#f_name").addEventListener("keydown", (e) => e.key === "Enter" && search());
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = +tr.dataset.i;
    app.querySelectorAll("#grid tbody tr").forEach((x) => x.classList.toggle("sel", +x.dataset.i === sel));
  });
  $("#grid").addEventListener("dblclick", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) open(items[+tr.dataset.i]); });
  await search();
}
