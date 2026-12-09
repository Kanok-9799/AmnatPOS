// Search dialogs shared by the sell and buy screens.
import { col, q } from "./api.js";
import { $, $$, esc, fm, fq, dialog, debounce } from "./ui.js";

// Find a product by exact barcode/code (product or one of its units).
// Returns { product, unit } where unit is a product_units record or null.
export async function findByCode(code) {
  code = code.trim();
  if (!code) return null;
  const p = await col("products").first(`active = true && (barcode = ${q(code)} || code = ${q(code)})`);
  if (p) return { product: p, unit: null };
  const u = await col("product_units").first(`barcode = ${q(code)}`, { expand: "product" });
  if (u?.expand?.product) return { product: u.expand.product, unit: u };
  // join barcodes (บาร์โค้ดร่วม): more barcodes of the same product
  const j = await col("join_barcodes").first(`barcode = ${q(code)}`, { expand: "product" });
  if (j?.expand?.product?.active) return { product: j.expand.product, unit: null };
  return null;
}

export async function loadUnits(productId) {
  return col("product_units").all({ filter: `product = ${q(productId)}`, sort: "factor" });
}

function nameFilter(text) {
  // every word must appear in name, code or barcode
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `(name ~ ${q(w)} || code ~ ${q(w)} || barcode ~ ${q(w)})`)
    .join(" && ");
}

export async function pickProduct(initial = "", { showCost = false } = {}) {
  let chosen = null;
  await dialog({
    title: "ค้นหาสินค้า",
    wide: true,
    body: `<input id="pq" placeholder="พิมพ์ชื่อ รหัส หรือบาร์โค้ด แล้วกดลูกศรลงเพื่อเลือก" value="${esc(initial)}" autofocus>
      <div class="tw" style="max-height:60vh"><table><thead><tr><th>รหัส</th><th>บาร์โค้ด</th><th>ชื่อสินค้า</th><th>หน่วย</th><th class="n">ราคา 1</th><th class="n">ราคา 2</th><th class="n">คงเหลือ</th>${showCost ? '<th class="n">ทุนล่าสุด</th>' : ""}</tr></thead><tbody id="pr"></tbody></table></div>`,
    buttons: [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      const input = $("#pq", dlg);
      const tbody = $("#pr", dlg);
      let rows = [];
      let sel = 0;
      const paint = () => $$("tr", tbody).forEach((tr, i) => tr.classList.toggle("sel", i === sel));
      const choose = (i) => {
        chosen = rows[i];
        if (chosen) dlg.querySelector(".dlg-btns button").click();
      };
      const search = debounce(async () => {
        const text = input.value.trim();
        const filter = "active = true" + (text ? " && " + nameFilter(text) : "");
        const r = await col("products").list({ filter, sort: "name", perPage: 60, skipTotal: 1 });
        rows = r.items;
        sel = 0;
        tbody.innerHTML = rows.length
          ? rows
              .map(
                (p, i) => `<tr class="click" data-i="${i}"><td>${esc(p.code)}</td><td>${esc(p.barcode)}</td><td>${esc(p.name)}</td><td>${esc(p.unit)}</td><td class="n">${fm(p.price1)}</td><td class="n">${fm(p.price2)}</td><td class="n ${p.stock_qty <= p.reorder_point ? "low" : ""}">${fq(p.stock_qty)}</td>${showCost ? `<td class="n">${fm(p.last_buy_cost, 4)}</td>` : ""}</tr>`
              )
              .join("")
          : `<tr><td colspan="8" class="mut">ไม่พบสินค้า</td></tr>`;
        paint();
      }, 200);
      input.addEventListener("input", search);
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { sel = Math.min(rows.length - 1, sel + 1); paint(); e.preventDefault(); }
        if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      });
      tbody.addEventListener("click", (e) => {
        const tr = e.target.closest("tr[data-i]");
        if (tr) choose(+tr.dataset.i);
      });
      search();
    },
  });
  return chosen;
}

// Generic contact picker for customers / suppliers
export async function pickContact(collection, title) {
  let chosen = null;
  await dialog({
    title,
    wide: true,
    body: `<input id="cq" placeholder="พิมพ์ชื่อ รหัส หรือเบอร์โทร" autofocus>
      <div class="tw" style="max-height:60vh"><table><thead><tr><th>รหัส</th><th>ชื่อ</th><th>โทร</th><th class="n">เครดิต (วัน)</th>${collection === "customers" ? '<th class="n">ระดับราคา</th>' : ""}</tr></thead><tbody id="cr"></tbody></table></div>`,
    buttons: [{ label: "ปิด", value: null }],
    onOpen(dlg) {
      const input = $("#cq", dlg);
      const tbody = $("#cr", dlg);
      let rows = [];
      let sel = 0;
      const paint = () => $$("tr", tbody).forEach((tr, i) => tr.classList.toggle("sel", i === sel));
      const choose = (i) => {
        chosen = rows[i];
        if (chosen) dlg.querySelector(".dlg-btns button").click();
      };
      const search = debounce(async () => {
        const t = input.value.trim();
        const filter = "active = true" + (t ? ` && (name ~ ${q(t)} || code ~ ${q(t)} || tel ~ ${q(t)} || mobile ~ ${q(t)})` : "");
        rows = (await col(collection).list({ filter, sort: "name", perPage: 60, skipTotal: 1 })).items;
        sel = 0;
        tbody.innerHTML = rows.length
          ? rows.map((c, i) => `<tr class="click" data-i="${i}"><td>${esc(c.code)}</td><td>${esc(c.name)}</td><td>${esc(c.tel || c.mobile)}</td><td class="n">${c.credit_days || 0}</td>${collection === "customers" ? `<td class="n">${c.price_level || 1}</td>` : ""}</tr>`).join("")
          : `<tr><td colspan="5" class="mut">ไม่พบข้อมูล</td></tr>`;
        paint();
      }, 200);
      input.addEventListener("input", search);
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { sel = Math.min(rows.length - 1, sel + 1); paint(); e.preventDefault(); }
        if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
        if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      });
      tbody.addEventListener("click", (e) => {
        const tr = e.target.closest("tr[data-i]");
        if (tr) choose(+tr.dataset.i);
      });
      search();
    },
  });
  return chosen;
}
