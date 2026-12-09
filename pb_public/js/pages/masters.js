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
  const load = async () => {
    const items = await col("branches").all({ sort: "code" });
    app.innerHTML = `<h2>สาขา</h2><div class="toolbar">${auth.can("EditBranch") ? '<button id="add" class="p">+ เพิ่มสาขา</button>' : ""}</div>
      ${table(["รหัส", "ชื่อสาขา", "กิจการ", "VAT", "สาขาตามสรรพากร", "โทร", "ใช้งาน"], items.map((b) => `<tr class="click" data-id="${b.id}"><td>${esc(b.code)}</td><td>${esc(b.name)}</td><td>${esc(b.company_name)}</td><td>${b.vat_registered ? "จด VAT" : "ไม่จด"}</td><td>${esc(b.rd_branch)}</td><td>${esc(b.tel)}</td><td>${b.active ? "✓" : ""}</td></tr>`))}`;
    const open = async (b) => {
      const isNew = !b;
      b = b || { active: true };
      const ok = await dialog({
        title: isNew ? "เพิ่มสาขา" : b.name,
        body: `<div class="g2">${field("รหัส", "code", b.code)}${field("ชื่อสาขา", "name", b.name, "required")}</div>${field("สาขาตามสรรพากร (เช่น สำนักงานใหญ่, 00001)", "rd_branch", b.rd_branch)}${field("ที่อยู่", "address", b.address)}<div class="g2">${field("โทร", "tel", b.tel)}${field("เลขผู้เสียภาษี", "tax_id", b.tax_id)}</div>
          ${field("ชื่อกิจการบนบิล (เว้นว่าง = ใช้ชื่อบริษัทในหน้าตั้งค่า)", "company_name", b.company_name)}
          ${checkbox("จดทะเบียน VAT (ออกใบกำกับภาษีได้)", "vat_registered", b.vat_registered)}
          <p class="mut">ร้านที่ไม่ได้จด VAT ออกได้เฉพาะบิลเงินสด (CS) ถ้าลูกค้าต้องการใบกำกับภาษี ให้เลือก "ขายในนามร้าน" เป็นร้านที่จด VAT ในหน้าขาย</p>
          ${checkbox("ใช้งาน", "active", b.active)}`,
        buttons: auth.can("EditBranch") ? [{ label: "ยกเลิก", value: null }, { label: "บันทึก", cls: "p", value: true, submit: true }] : [{ label: "ปิด", value: null }],
        async onSubmit(dlg) {
          const data = formData(dlg.querySelector(".dlg-body"));
          if (isNew) await col("branches").create(data);
          else await col("branches").update(b.id, data);
        },
      });
      if (ok) load();
    };
    $("#add")?.addEventListener("click", () => open(null));
    app.querySelector("tbody").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) open(items.find((x) => x.id === tr.dataset.id));
    });
  };
  await load();
}
