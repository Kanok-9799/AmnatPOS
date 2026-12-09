// Duplicate products (AmnatPOS, not in SabuySoft): the manager ticks what must match (code, main barcode, name, brand),
// checks each group and merges one group or all of them. Groups are never chained together. A product whose base unit
// differs from the main one is never ticked (the server refuses it: its stock would not add up).
import { api, col } from "../api.js";
import { $, $$, esc, fm, dialog, toast, confirmBox } from "../ui.js";
import { branches, myBranch } from "../branch.js";

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const CRIT = [
  ["code", "1. รหัสสินค้า", (p) => norm(p.code)],
  ["barcode", "2. Barcode หลัก", (p) => norm(p.barcode)],
  ["name", "3. ชื่อสินค้า", (p) => norm(p.name).replace(/\s/g, "")],
  ["brand", "4. ยี่ห้อ", (p) => p.brand || "-"], // "no brand" is a value too, but only together with another condition
];
const when = (s) => (s ? new Date(s.replace(" ", "T")).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "");

export async function findProductDuplicates(crit) {
  const on = CRIT.filter(([k]) => crit[k]);
  if (!on.length || (on.length === 1 && on[0][0] === "brand")) return [];
  const list = await col("products").all({ filter: 'merged_into = ""', sort: "legacy_pn", fields: "id,legacy_pn,code,barcode,name,unit,brand,group,stock_qty,price1,active,updated" });
  const byKey = new Map();
  for (const p of list) {
    const parts = on.map(([, , f]) => f(p));
    if (parts.some((v) => !v)) continue; // an empty code, barcode or name never matches
    const key = parts.join("|");
    (byKey.get(key) || byKey.set(key, []).get(key)).push(p);
  }
  return [...byKey.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => b.active - a.active || String(b.updated).localeCompare(String(a.updated)))) // a cancelled product is never the default main one
    .sort((a, b) => (a[0].legacy_pn || 0) - (b[0].legacy_pn || 0));
}

export async function productDuplicateWindow({ brandName, groupName, onDone }) {
  const crit = { code: false, barcode: false, name: true, brand: true };
  let groups = [];
  let counts = new Map();
  // the main branch (สาขาหลัก): in each group the product held by this branch is the main one by default, so the
  // others (a branch 2 copy of the same product) are merged into it and its prices stay. Starts on the working branch.
  const brList = await branches();
  let mainBr = (await myBranch())?.id || "";
  const brIds = (p) => (counts.get(p.id)?.b || "").split(",").filter(Boolean);
  const brText = (p) => brIds(p).map((id) => { const b = brList.find((x) => x.id === id); return b ? b.code || b.name : "?"; }).join(",");
  const inMain = (p) => brIds(p).includes(mainBr);
  const order = () => groups.forEach((g) => g.sort((a, b) => inMain(b) - inMain(a) || b.active - a.active || String(b.updated).localeCompare(String(a.updated))));
  const load = async () => {
    groups = await findProductDuplicates(crit);
    counts = new Map(Object.entries(await api("/pos/products/sale-counts", { method: "POST", body: { ids: groups.flat().map((p) => p.id) } })));
    order();
  };
  await load();
  const row = (g, gi, p, i) => {
    const bad = i > 0 && p.unit.trim() !== g[0].unit.trim();
    const other = !inMain(p);
    return `<tr class="${p.active ? "" : "void"}"><td class="c"><input type="radio" name="pk${gi}" value="${p.id}" ${i === 0 ? "checked" : ""}></td>
      <td class="c"><input type="checkbox" value="${p.id}" ${i === 0 ? "disabled" : bad ? "" : "checked"}></td>
      <td class="n">${p.legacy_pn || ""}</td><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td>${esc(p.name)}</td>
      <td class="unit ${bad ? "bad" : ""}">${esc(p.unit)}${bad ? " ≠" : ""}</td><td>${esc(brandName.get(p.brand) || "")}</td><td>${esc(groupName.get(p.group) || "")}</td>
      <td class="br ${other ? "bad" : ""}">${esc(brText(p))}</td><td class="n">${fm(p.stock_qty)}</td><td class="n">${fm(p.price1)}</td><td class="n">${counts.get(p.id)?.n || 0}</td><td>${when(p.updated)}</td></tr>`;
  };
  const paint = (dlg) => {
    const on = CRIT.filter(([k]) => crit[k]);
    $(".dupbody", dlg).innerHTML = groups.length
      ? groups
          .map(
            (g, gi) => `<fieldset class="dupg" data-g="${gi}"><legend>กลุ่มที่ ${gi + 1} · ${esc(g[0].name)}</legend>
          <table><thead><tr><th>หลัก</th><th>รวม</th><th>ID</th><th>รหัสสินค้า</th><th>Barcode หลัก</th><th>ชื่อสินค้า</th><th>หน่วย</th><th>ยี่ห้อ</th><th>กลุ่ม</th><th title="รหัสสาขาที่มีสต็อกสินค้านี้">รหัสสาขา</th><th class="n">Stock</th><th class="n">ราคาขาย 1</th><th class="n">ขายแล้ว (บรรทัด)</th><th>Update Time</th></tr></thead>
          <tbody>${g.map((p, i) => row(g, gi, p, i)).join("")}</tbody></table>
          <div class="row"><span class="mut">ข้อมูลหลักตั้งเป็นสินค้าของสาขาหลักไว้ให้ เปลี่ยนได้ · หน่วยไม่ตรงกับหลัก (≠) รวมไม่ได้ · สาขาสีแดง = ไม่มีในสาขาหลัก</span><button type="button" class="p" data-merge="${gi}">รวมกลุ่มนี้</button></div></fieldset>`
          )
          .join("")
      : `<p>${!on.length ? "ติ๊กเงื่อนไขอย่างน้อย 1 ข้อ" : on.length === 1 && on[0][0] === "brand" ? "ยี่ห้ออย่างเดียวไม่ใช่สินค้าซ้ำ ติ๊กเงื่อนไขอื่นด้วย" : "ไม่พบสินค้าที่ซ้ำกันตามเงื่อนไขที่ติ๊ก"}</p>`;
    const n = $$(".dupbody input[type=checkbox]:checked", dlg).length;
    $(".dupcount", dlg).textContent = `${groups.length} กลุ่ม (ติ๊กรวมไว้ ${n} รายการ)`;
    $("#pdupall", dlg).disabled = !groups.length;
  };
  const planOf = (fs) => {
    const keep = $("input[type=radio]:checked", fs)?.value;
    return { keep, merge: $$("input[type=checkbox]:checked", fs).map((x) => x.value).filter((x) => x !== keep) };
  };
  const mergeAll = async (dlg) => {
    const plan = $$(".dupg", dlg).map(planOf).filter((p) => p.keep && p.merge.length);
    const total = plan.reduce((a, p) => a + p.merge.length, 0);
    if (!total) return toast('ไม่มีรายการที่ติ๊ก "รวม"', "err");
    const what = CRIT.filter(([k]) => crit[k]).map(([, l]) => l.replace(/^\d\. /, "")).join(" + ");
    if (!(await confirmBox(`รวมสินค้าทั้งหมด ${plan.length} กลุ่ม ${total} รายการ (ตรงกัน: ${what} · สาขาหลัก: ${brList.find((b) => b.id === mainBr)?.name || "-"})?\nบิล การซื้อ และสต็อกทุกสาขาจะย้ายไปรวมที่สินค้าหลัก สินค้าที่รวมจะถูกยกเลิก (ไม่ลบ) และบาร์โค้ดเดิมยังสแกนได้`, "รวมทั้งหมด"))) return;
    const btn = $("#pdupall", dlg);
    btn.disabled = true;
    let done = 0, failed = 0;
    const errs = [];
    for (const p of plan) {
      try {
        await api("/pos/products/merge", { method: "POST", body: p });
        done += p.merge.length;
      } catch (err) {
        failed++;
        errs.push(err.message);
      }
      btn.textContent = `กำลังรวม ${done}/${total}`;
    }
    btn.textContent = "รวมทั้งหมด";
    toast(`รวมแล้ว ${done} รายการ${failed ? ` · ไม่สำเร็จ ${failed} กลุ่ม: ${errs[0]}` : ""}`, failed ? "err" : undefined);
    await load();
    paint(dlg);
    onDone?.();
  };
  await dialog({
    title: "ตรวจสินค้าซ้ำ / รวมสินค้า",
    wide: true,
    body: `<div class="dupcrit">ถือว่าซ้ำเมื่อตรงกันทุกข้อที่ติ๊ก:
        ${CRIT.map(([k, l]) => `<label><input type="checkbox" data-crit="${k}" ${crit[k] ? "checked" : ""}> ${l}</label>`).join("")}
        <label>สาขาหลัก <select id="pdupbr">${brList.map((b) => `<option value="${b.id}" ${b.id === mainBr ? "selected" : ""}>${esc(b.name)}${b.code ? ` (${esc(b.code)})` : ""}</option>`).join("")}</select></label>
        <span class="mut">พบ <b class="dupcount"></b></span>
        <button type="button" id="pdupall" class="p">รวมทั้งหมด</button></div>
      <p class="mut">ช่องว่างไม่นับว่าตรงกัน (ยกเว้นยี่ห้อ: ไม่ระบุยี่ห้อทั้งคู่นับว่าตรง) · รวมแล้ว บิลขาย การซื้อ ความเคลื่อนไหวสต็อก หน่วยและบาร์โค้ด ย้ายไปที่สินค้าหลัก สต็อกแต่ละสาขาบวกรวมกัน สินค้าที่รวมจะถูกยกเลิก (ไม่ลบ) บาร์โค้ดเดิมกลายเป็นบาร์โค้ดเพิ่มของสินค้าหลัก · "รวมทั้งหมด" รวมทุกกลุ่มตามที่ติ๊ก "หลัก" และ "รวม" ไว้บนจอ</p>
      <div class="dupbody"></div>`,
    buttons: [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      paint(dlg);
      dlg.addEventListener("change", async (e) => {
        if (e.target.matches("[data-crit]")) {
          crit[e.target.dataset.crit] = e.target.checked;
          $$("[data-crit]", dlg).forEach((x) => (x.disabled = true));
          $(".dupbody", dlg).innerHTML = "<p>กำลังค้นหา...</p>";
          try {
            await load();
          } catch (err) {
            toast(err.message, "err");
          }
          $$("[data-crit]", dlg).forEach((x) => (x.disabled = false));
          return paint(dlg);
        }
        if (e.target.id === "pdupbr") {
          mainBr = e.target.value;
          order();
          return paint(dlg);
        }
        if (!e.target.matches("input[type=radio]")) return;
        const fs = e.target.closest("fieldset");
        const g = groups[+fs.dataset.g];
        const main = g.find((p) => p.id === e.target.value);
        $$("tbody tr", fs).forEach((tr) => {
          const cb = $("input[type=checkbox]", tr);
          const p = g.find((m) => m.id === cb.value);
          const isMain = p === main;
          const bad = !isMain && p.unit.trim() !== main.unit.trim();
          if (cb.disabled && !isMain) cb.checked = !bad; // the old main one joins the merge
          if (isMain || bad) cb.checked = false;
          cb.disabled = isMain;
          const u = $(".unit", tr);
          u.classList.toggle("bad", bad);
          u.textContent = p.unit + (bad ? " ≠" : "");
        });
      });
      dlg.addEventListener("click", async (e) => {
        if (e.target.closest("#pdupall")) return mergeAll(dlg);
        const b = e.target.closest("[data-merge]");
        if (!b) return;
        const fs = b.closest("fieldset");
        const p = planOf(fs);
        if (!p.merge.length) return toast('ติ๊ก "รวม" อย่างน้อย 1 รายการ', "err");
        const k = groups[+b.dataset.merge].find((x) => x.id === p.keep);
        if (!(await confirmBox(`รวม ${p.merge.length} รายการ เข้ากับ "${k.name}" (ID ${k.legacy_pn})?\nบิล การซื้อ และสต็อกจะย้ายไปที่สินค้าหลัก`, "รวมสินค้า"))) return;
        try {
          b.disabled = true;
          const r = await api("/pos/products/merge", { method: "POST", body: p });
          toast(`รวมแล้ว ย้ายข้อมูลที่เกี่ยวข้อง ${r.moved} รายการ`);
          await load();
          paint(dlg);
          onDone?.();
        } catch (err) {
          b.disabled = false;
          toast(err.message, "err");
        }
      });
    },
  });
}
