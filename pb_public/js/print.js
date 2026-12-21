// Receipt (58/80 mm thermal) and A4 tax invoice printing.
import { col } from "./api.js";
import { $, esc, fm, fq, thDate, label, PAY_METHODS } from "./ui.js";

let settingsCache = null;
export async function getSettings(force) {
  if (!settingsCache || force) settingsCache = (await col("settings").first("id != ''")) || {};
  return settingsCache;
}

const PAPER_KEY = "amnatpos.paper";
export const paper = {
  get: () => localStorage.getItem(PAPER_KEY) || "80",
  set: (v) => localStorage.setItem(PAPER_KEY, v),
};
// File > Program Config: print each sale slip twice on this machine (SabuySoft "พิมพ์ใบขาย 2 ครั้ง")
const TWICE_KEY = "amnatpos.print2";
export const printTwice = {
  get: () => localStorage.getItem(TWICE_KEY) === "1",
  set: (v) => localStorage.setItem(TWICE_KEY, v ? "1" : "0"),
};

export async function doPrint(html) {
  const area = $("#print-area");
  area.innerHTML = html;
  // wait for the logo (cached after the first time) so it is on the paper; never more than 1.5 s
  const imgs = [...area.querySelectorAll("img")].filter((i) => !i.complete);
  await Promise.race([Promise.all(imgs.map((i) => new Promise((ok) => { i.onload = i.onerror = ok; }))), new Promise((ok) => setTimeout(ok, 1500))]);
  setTimeout(() => {
    window.print();
    area.innerHTML = "";
  }, 50);
}

export async function printSale(saleId, kind = "receipt") {
  const [sale, items, s0] = await Promise.all([
    col("sales").get(saleId, { expand: "customer,user,branch" }),
    col("sale_items").all({ filter: `sale = "${saleId}"`, sort: "line" }),
    getSettings(),
  ]);
  // each branch prints its own address and Revenue Department branch number when it has them
  const b = sale.expand?.branch || {};
  const s = Object.assign({}, s0, b.company_name ? { company_name: b.company_name } : {}, b.tax_id ? { company_tax_id: b.tax_id } : {}, b.address ? { company_address: b.address } : {}, b.rd_branch ? { company_rd_branch: b.rd_branch } : {}, b.tel ? { company_tel: b.tel } : {});
  if (kind === "invoice") return doPrint(invoiceHtml(sale, items, s));
  const r = receiptHtml(sale, items, s);
  doPrint(printTwice.get() ? `${r}<div style="break-before:page"></div>${r}` : r);
}

function vatLabel(t) {
  return { include: "ราคารวม VAT", exclude: "ราคาไม่รวม VAT", none: "ไม่คิดภาษี" }[t] || "";
}

function receiptHtml(sale, items, s) {
  const w = paper.get() === "58" ? "w58" : "";
  const abb = sale.doc_type === "sale_abb";
  const cash = sale.doc_type === "sale_cash";
  return `<div class="rcpt ${w}">
  <img class="plogo" src="/img/logo.png" alt="">
  <h1>${esc(s.company_name || "")}</h1>
  <div class="c">${esc(s.company_address || "")}</div>
  ${s.company_tax_id ? `<div class="c">เลขประจำตัวผู้เสียภาษี ${esc(s.company_tax_id)}</div>` : ""}
  ${s.company_tel ? `<div class="c">โทร ${esc(s.company_tel)}</div>` : ""}
  <hr><div class="c"><b>${abb ? "ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ" : cash ? "บิลเงินสด" : "ใบเสร็จรับเงิน"}</b></div>
  <div>เลขที่ ${esc(sale.doc_no)}${sale.edit_count ? ` (แก้ไขครั้งที่ ${sale.edit_count})` : ""}</div>
  <div>วันที่ ${thDate(sale.date)}</div>
  <div>ลูกค้า ${esc(sale.customer_name)}</div>
  <div>พนักงาน ${esc(sale.expand?.user?.name || "")}</div>
  <hr><table>${items
    .map(
      (i) => `<tr><td colspan="2">${esc(i.name)}</td></tr><tr><td>&nbsp; ${fq(i.qty)} ${esc(i.unit)} x ${fm(i.price)}${i.disc_pct ? ` (ลด ${fq(i.disc_pct)}%)` : ""}</td><td style="text-align:right">${fm(i.amount)}</td></tr>`
    )
    .join("")}</table><hr>
  <table>
    <tr><td>รวม ${items.length} รายการ</td><td style="text-align:right">${fm(sale.subtotal)}</td></tr>
    ${sale.discount_amt ? `<tr><td>ส่วนลด</td><td style="text-align:right">-${fm(sale.discount_amt)}</td></tr>` : ""}
    ${sale.charge_amt ? `<tr><td>Service Charge</td><td style="text-align:right">${fm(sale.charge_amt)}</td></tr>` : ""}
    ${sale.vat_type !== "none" ? `<tr><td>มูลค่าก่อน VAT</td><td style="text-align:right">${fm(sale.before_vat)}</td></tr><tr><td>VAT ${fq(sale.vat_rate)}%</td><td style="text-align:right">${fm(sale.vat_amt)}</td></tr>` : ""}
    <tr><td><b>รวมทั้งสิ้น</b></td><td style="text-align:right"><b>${fm(sale.total)}</b></td></tr>
    <tr><td>${esc(label(PAY_METHODS, sale.pay_method))}</td><td style="text-align:right">${fm(sale.pay_method === "cash" ? sale.cash_received : sale.total)}</td></tr>
    ${sale.pay_method === "cash" ? `<tr><td>เงินทอน</td><td style="text-align:right">${fm(sale.change)}</td></tr>` : ""}
  </table><hr>
  <div class="c">${esc(vatLabel(sale.vat_type))}</div>
  ${s.receipt_footer ? `<div class="c">${esc(s.receipt_footer)}</div>` : ""}
  ${sale.status !== "active" ? `<div class="c"><b>*** ยกเลิกแล้ว ***</b></div>` : ""}
  </div>`;
}

function invoiceHtml(sale, items, s) {
  const cr = sale.expand?.customer || {};
  // details typed on the bill (sell screen Detail 2) win over the customer record
  const c = { tax_id: sale.bill_tax_id || cr.tax_id, rd_branch: sale.bill_tax_id ? sale.bill_rd_branch : cr.rd_branch };
  const addr = sale.bill_address || [cr.address, cr.sub_district, cr.district, cr.province, cr.zipcode].filter(Boolean).join(" ");
  const tel = sale.bill_tel || cr.tel || cr.mobile || "";
  const ship = [sale.ship_address, sale.ship_contact && "ผู้ติดต่อ " + sale.ship_contact, sale.ship_tel && "โทร " + sale.ship_tel, sale.ship_date && "วันส่ง " + thDate(sale.ship_date, false), sale.ship_note].filter(Boolean).join(" · ");
  const isTax = sale.vat_type !== "none";
  const quote = sale.status === "quote" || sale.status === "quote_used" || sale.doc_type === "quote";
  const title = quote ? "ใบเสนอราคา" : sale.doc_type === "sale_do" ? (isTax ? "ใบกำกับภาษี / ใบส่งของ" : "ใบส่งของ") : isTax ? "ใบกำกับภาษี / ใบส่งของ" : "ใบส่งของ / ใบแจ้งหนี้";
  const dated = quote ? (sale.due_date ? `ยืนราคาถึง ${thDate(sale.due_date, false)}<br>` : "") : sale.credit_days ? `เครดิต ${sale.credit_days} วัน ครบกำหนด ${thDate(sale.due_date, false)}<br>` : "";
  const signs = quote ? ["ผู้เสนอราคา", "ผู้อนุมัติ", "ลูกค้ายืนยันสั่งซื้อ"] : ["ผู้รับสินค้า", "ผู้ส่งสินค้า", "ผู้รับเงิน"];
  return `<div class="inv">
  <div class="hdr"><img class="plogo" src="/img/logo.png" alt=""><div><h1>${esc(s.company_name || "")}</h1>${esc(s.company_address || "")}<br>
    ${s.company_tax_id ? `เลขประจำตัวผู้เสียภาษี ${esc(s.company_tax_id)} ${esc(s.company_rd_branch || "สำนักงานใหญ่")}<br>` : ""}${s.company_tel ? `โทร ${esc(s.company_tel)}` : ""}</div>
    <div style="text-align:right"><h1>${title}</h1>
    เลขที่ ${esc(sale.doc_no)}<br>วันที่ ${thDate(sale.date, false)}<br>${dated}${sale.po_no ? `PO ${esc(sale.po_no)}` : ""}</div></div>
  <p><b>ลูกค้า</b> ${esc(sale.customer_name)} ${c.tax_id ? `<br>เลขประจำตัวผู้เสียภาษี ${esc(c.tax_id)} ${esc(c.rd_branch || "")}` : ""}${addr ? `<br>${esc(addr)}` : ""}${tel ? `<br>โทร ${esc(tel)}` : ""}${ship ? `<br><b>สถานที่ส่ง</b> ${esc(ship)}` : ""}</p>
  <table><thead><tr><th>#</th><th>รายการ</th><th>จำนวน</th><th>หน่วย</th><th>ราคา/หน่วย</th><th>ส่วนลด</th><th>จำนวนเงิน</th></tr></thead><tbody>
  ${items
    .map(
      (i) => `<tr><td>${i.line}</td><td>${esc(i.name)}${i.note ? ` <small>(${esc(i.note)})</small>` : ""}</td><td style="text-align:right">${fq(i.qty)}</td><td>${esc(i.unit)}</td><td style="text-align:right">${fm(i.price_before_disc)}</td><td style="text-align:right">${i.disc_pct ? fq(i.disc_pct) + "%" : ""}</td><td style="text-align:right">${fm(i.amount)}</td></tr>`
    )
    .join("")}
  </tbody></table>
  <table class="tot" style="width:45%;margin-left:auto">
    <tr><td>รวมเงิน</td><td style="text-align:right">${fm(sale.subtotal)}</td></tr>
    ${sale.discount_amt ? `<tr><td>ส่วนลด</td><td style="text-align:right">${fm(sale.discount_amt)}</td></tr>` : ""}
    ${sale.charge_amt ? `<tr><td>Service Charge</td><td style="text-align:right">${fm(sale.charge_amt)}</td></tr>` : ""}
    ${isTax ? `<tr><td>มูลค่าสินค้า</td><td style="text-align:right">${fm(sale.before_vat)}</td></tr><tr><td>ภาษีมูลค่าเพิ่ม ${fq(sale.vat_rate)}%</td><td style="text-align:right">${fm(sale.vat_amt)}</td></tr>` : ""}
    <tr><td><b>รวมทั้งสิ้น</b></td><td style="text-align:right"><b>${fm(sale.total)}</b></td></tr>
  </table>
  ${sale.comment ? `<p>หมายเหตุ: ${esc(sale.comment)}</p>` : ""}
  <div style="display:flex;justify-content:space-around;margin-top:50px;text-align:center">${signs.map((x) => `<div>________________<br>${x}</div>`).join("")}</div>
  ${sale.status === "void" || sale.status === "replaced" ? `<p style="text-align:center"><b>*** เอกสารนี้ถูกยกเลิก ***</b></p>` : ""}
  </div>`;
}
