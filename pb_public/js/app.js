import "./busy.js"; // the "กำลังประมวลผล" sign for anything slower than 1 second
import { api, auth, login, refreshAuth, googleProvider, startGoogleLogin, finishGoogleLogin } from "./api.js";
import { $, $$, esc, toast, dialog } from "./ui.js";
import { branches, homeBranch, workBranch, setWorkBranch, switchableBranches } from "./branch.js";
import { openSmartMenu } from "./smartmenu.js";

// Full screen at once when the web opens (owner's request). Browsers allow full screen only after a click or a key
// press, so the first click or key on the page turns it on. Leaving it with the ⛶ button keeps the window next time
// too; leaving it with Esc only for this visit.
const FS_KEY = "amnatpos.fullscreen";
let fsDeclined = false;
let fsByButton = false;
const autoFs = () => {
  if (fsDeclined || localStorage.getItem(FS_KEY) === "0" || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement.requestFullscreen().catch(() => {});
};
document.addEventListener("pointerdown", autoFs, true);
document.addEventListener("keydown", (e) => e.key !== "Escape" && autoFs(), true);

// Install as an app with one click (owner's request). Chrome/Edge fire beforeinstallprompt when the site can be
// installed and is not installed yet; keep it and show the button on the login page. Steps stay there in case it doesn't.
let installEvt = null;
const runningAsApp = () => matchMedia("(display-mode: fullscreen), (display-mode: standalone), (display-mode: minimal-ui)").matches;
const paintInstall = () => {
  const b = document.getElementById("installBtn");
  if (b) b.hidden = !installEvt || runningAsApp();
  const h = document.getElementById("installHelp");
  if (h) h.hidden = runningAsApp();
};
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  paintInstall();
});
window.addEventListener("appinstalled", () => {
  installEvt = null;
  paintInstall();
  toast("ติดตั้งแล้ว เปิดได้จากไอคอน AmnatPOS บนเดสก์ท็อป", "ok");
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// Menu bar copied item for item from SabuySoft (File, Data, Buy, Stock, Sell, Money, Report, Windows, Help)
// so staff find everything where it used to be and nothing is forgotten when screens are reworked later.
// h: page; soon: phase it is planned for (opens a placeholder page); off: greyed out like in SabuySoft;
// sub: flyout submenu; act: action; p: Access Level right needed (Data > Officer > Access Level); x: AmnatPOS-only item (not in SabuySoft)
const S = (t, phase = 2, extra = {}) => ({ t, soon: phase, ...extra });
// a menu item's right; "A|B" = either right opens it
const canP = (p) => String(p).split("|").some((k) => auth.can(k));
const MENU = [
  { t: "File (ไฟล์)", items: [
    { t: "Smart Menu (เมนูแบบใช้งานง่าย)", act: "smart", k: "F12" },
    "-",
    { t: "LOG OFF", act: "logout" },
    { t: "เปลี่ยนสาขา", act: "branch", x: true, br: true },
    "-",
    { t: "Backup Database (สำรอง ฐานข้อมูล)", h: "#/backup", p: "BackupDatabase" },
    "-",
    S("Export Data To Website (ส่งออกข้อมูลเพื่อนำไปเข้า เวปไซด์)", 0),
    "-",
    { t: "Update Program (Update Program ให้เป็น Version ใหม่ล่าสุด)", h: "#/update", p: "UpdateProgram" },
    "-",
    { t: "Program Config (กำหนดค่าการใช้งานของโปรแกรม จะมีผลเฉพาะเครื่องนี้เท่านั้น)", h: "#/config", p: "ProgramConfig" },
    S("Manage Connections (จัดการการเชื่อมต่อ จะมีผลเฉพาะเครื่องนี้เท่านั้น)", 0),
    "-",
    { t: "Exit", act: "logout" },
  ] },
  { t: "Data (ข้อมูล)", p: "GroupData", items: [
    { t: "Product (สินค้า)", h: "#/products", p: "Product" },
    { t: "Product Extended (ส่วนเพิ่มเติมของสินค้า)", sub: [
      { t: "Product Group (กลุ่มสินค้า)", h: "#/groups", p: "ProductGroup" },
      { t: "Brand (ยี่ห้อสินค้า)", h: "#/brands", p: "Brand" },
      { t: "Unit (หน่วย)", h: "#/units", p: "Unit" },
      { t: "Set Reorder Point (กำหนดจุดสั่งซื้อ / ตั้งเตือนสินค้าใกล้หมด)", h: "#/reorder", p: "ProductAlert" },
    ] },
    { t: "Service (บริการ)", h: "#/services", p: "Service" },
    S("Embedded Barcode (ตั้งค่าบาร์โค้ดสำหรับเครื่องชั่งน้ำหนัก)", 3),
    { t: "Label Printing (พิมพ์ฉลาก)", sub: [] , soon: 2 },
    "-",
    S("Promotion (กำหนดโปรโมชั่น)", 3), // greyed out in SabuySoft; AmnatPOS will make it work later
    S("Collect Point (สะสมแต้ม)", 3), // greyed out in SabuySoft; AmnatPOS will make it work later
    S("Money Card (บัตรเงินสด)", 3), // greyed out in SabuySoft; AmnatPOS will make it work later
    S("Coupon (คูปอง)", 3), // greyed out in SabuySoft; AmnatPOS will make it work later
    S("Set Customer Price (กำหนดราคา และ ส่วนลด ที่จะขายให้กับลูกค้าแต่ละราย)", 2),
    "-",
    { t: "Supplier (เจ้าหนี้, ผู้จำหน่าย)", h: "#/suppliers", p: "Supplier" },
    { t: "Customer (ลูกหนี้, ลูกค้า)", h: "#/customers", p: "Customer" },
    { t: "Money System (ระบบเงิน)", sub: [
      { t: "BFI (สถาบันการเงิน)", h: "#/bfis", p: "BFI" },
    ] },
    { t: "Domestic Delivery (การขนส่งในประเทศ)", h: "#/deliveries", p: "Delivery" },
    "-",
    { t: "Officer (พนักงาน)", h: "#/users", p: "Officer" },
    "-",
    { t: "Branch (สาขา)", h: "#/branches", p: "Branch" },
    { t: "Company (บริษัท)", h: "#/settings", p: "Company" },
    { t: "Autorun Bill Number (กำหนดวิธี สร้างเลขที่บิลแบบอัตโนมัติ)", h: "#/settings?s=docno", p: "AutorunBillNumber" },
    "-",
    { t: "Change Password (เปลี่ยนรหัสผ่าน)", h: "#/password", p: "ChangePassword" },
    "-",
    { t: "Preferences (ตั้งค่าทั่วไป)", h: "#/settings?s=pref", p: "Preferences" },
  ] },
  { t: "Buy (ซื้อ)", p: "GroupBuy", items: [
    { t: "Buy (ซื้อสินค้า)", h: "#/buy", p: "Buy" },
    { t: "Buy View (รายการซื้อสินค้า)", h: "#/purchases", p: "BuyDetail" },
    { t: "Buy Item View (รายการซื้อ แยกตามสินค้า)", h: "#/purchase-items", p: "BuyItemDetail" },
    "-",
    S("Purchase Order (สั่งซื้อสินค้า)", 2),
    S("Purchase Order View (รายการสั่งซื้อสินค้า)", 2),
    "-",
    S("Print Buy Billing Note (พิมพ์ใบรับวางบิล)", 2),
    "-",
    { t: "Credit Note Supplier (ลดหนี้,คืนสินค้า [ผู้จำหน่าย])", h: "#/cn-supplier", p: "CNSupplier" },
    { t: "Credit Note Supplier No Refer (ลดหนี้,คืนสินค้า [ผู้จำหน่าย] ไม่อ้างอิงใบซื้อ)", h: "#/cn-supplier?norefer=1", p: "CNSupplierNoRefer" },
    { t: "Credit Note Supplier View (รายการลดหนี้,คืนสินค้า [ผู้จำหน่าย])", h: "#/cn-suppliers", p: "CNSupplierDetail" },
  ] },
  { t: "Stock (คลังสินค้า)", p: "GroupStock", items: [
    { t: "Stock View (คลังสินค้า)", h: "#/stock", p: "Stock" },
    "-",
    { t: "Produce (ผลิตสินค้า)", h: "#/produce", p: "Produce" },
    { t: "Produce View (รายการผลิตสินค้า)", h: "#/produces", p: "ProduceView" },
    "-",
    { t: "Inventory Count (ตรวจนับสินค้า ในคลังสินค้า)", h: "#/stock-count", p: "InventoryCount" },
    { t: "Stock Adjustment (ปรับปรุงจำนวนสินค้าในคลังสินค้า)", h: "#/stock-adjust", p: "StockAdjustment" },
    { t: "Stock Adjustment View (ดูรายการปรับปรุงจำนวนสินค้าในคลังสินค้า)", h: "#/stock-adjusts", p: "StockAdjustmentDetail" },
    "-",
    { t: "Stock Out (โอนสินค้าออก)", h: "#/stock-out", p: "StockOut|StockTransfer" },
    { t: "Stock In (รับสินค้าเข้า)", h: "#/stock-in", p: "StockIn|StockTransfer" },
    { t: "Stock In Out View (รายการโอนสินค้า เข้า-ออก)", h: "#/transfers", p: "StockInOutDetail|StockTransfer" },
    { t: "ยืมสินค้าข้ามร้าน/สาขา", h: "#/loans", x: true, p: "StockLoan" },
  ] },
  { t: "Sell (ขาย)", p: "GroupSell", items: [
    { t: "Sell (ขาย)", h: "#/sell", k: "F2", p: "Sell" },
    { t: "Sell View (รายการขาย)", h: "#/sales", p: "SellDetail" },
    { t: "Sell Item View (รายการขาย แยกตามสินค้า)", h: "#/sale-items", p: "SellItemDetail" },
    "-",
    { t: "Quotation (เสนอราคา)", h: "#/sell?mode=quote", p: "Quotation" },
    { t: "Quotation View (รายการใบเสนอราคา)", h: "#/quotes", p: "QuotationDetail" },
    "-",
    { t: "Sell Billing Note (วางบิล)", h: "#/billing-note", p: "SellBillNote" },
    { t: "Sell Billing Note View (รายการวางบิล)", h: "#/billing-notes", p: "SellBillNoteDetail" },
    "-",
    { t: "Credit Note Customer (ลดหนี้,รับคืน [ลูกค้า])", h: "#/cn-customer", p: "CNCustomer" },
    { t: "Credit Note Customer View (รายการลดหนี้,รับคืน [ลูกค้า])", h: "#/cn-customers", p: "CNCustomerDetail" },
    "-",
    { t: "Open Working Time (เปิดกะ)", h: "#/shift-open", p: "WorkingTimeOpen" },
    { t: "Close Working Time (ปิดกะ)", h: "#/shift-close", p: "WorkingTimeClose" },
    { t: "Working Time View (รายการ เปิด-ปิด กะ)", h: "#/shifts", p: "WorkingTimeDetail" },
    "-",
    { t: "ใบส่งของ", h: "#/sell?mode=delivery", x: true, p: "DeliveryNote" },
  ] },
  { t: "Money (การเงิน)", p: "GroupMoney", items: [
    { t: "Drawer (ลิ้นชักเก็บเงิน)", h: "#/shift", p: "Drawer" },
    S("Credit Card Receive (รายการรับบัตรเครดิต)", 2),
    S("Loan Receive (รายการรับเงินผ่อน)", 2),
    S("Cheque Receive (รายการรับเช็ค)", 2),
    S("Transfer Receive (รายการรับเงินโอน)", 2),
    S("Customer Advance CN Usage (รายการลูกค้าใช้เงินที่ชำระไว้ล่วงหน้า)", 2),
    "-",
    S("Cash Pay (รายการจ่ายเงินสดให้ผู้จำหน่าย)", 2),
    S("Cheque Pay (รายการจ่ายเช็คให้ผู้จำหน่าย)", 2),
    S("Cheque Pay Transfer (รายการนำเงินเข้าบัญชีเพื่อให้มีพอจ่ายเช็ค)", 2),
    S("Transfer Pay (รายการโอนเงินให้ผู้จำหน่าย)", 2),
    "-",
    S("Expensed (ค่าใช้จ่าย)", 2),
  ] },
  { t: "Report (รายงาน)", p: "GroupReport", items: [
    { t: "Report Buy Product (รายงานเกี่ยวกับการซื้อสินค้า)", sub: [], soon: 2 },
    { t: "Report Sell Product (รายงานเกี่ยวกับการขายสินค้า)", sub: [
      { t: "ยอดขายและกำไร รายวัน/เดือน", h: "#/report-sales", p: "ReportSellProduct" },
    ] },
    { t: "Report Sell Service (รายงานเกี่ยวกับการขายบริการ)", sub: [], soon: 2 },
    S("Report Sell By Compare Sale (รายงานเปรียบเทียบยอดขาย ของพนักงานขาย)", 2),
    { t: "Report Profit (รายงานกำไร เป็นช่วงเวลา)", h: "#/report-profit", p: "ReportProfit" },
    { t: "Report Profit Daily, Monthly, Yearly (รายงานกำไร รายวัน, รายเดือน, รายปี)", h: "#/report-profit-dmy", p: "ReportProfitDayMonthYear" },
    { t: "Report Vat Buy (รายงานภาษีซื้อ)", h: "#/report-vat-buy", p: "ReportVatBuy" },
    { t: "Report Vat Sell (รายงานภาษีขาย)", h: "#/report-vat-sell", p: "ReportVatSell" },
    { t: "Report Stock Card (รายงานความเคลื่อนไหวของสินค้าและวัตถุดิบ)", h: "#/moves", p: "ReportStockCard" },
    { t: "Report Stock Left (รายงานสินค้าคงเหลือ และ สินค้าที่หมด)", h: "#/report-stock", p: "ReportStockLeft" },
    { t: "Report Reorder Point (รายงานจุดสั่งซื้อ / เตือนสินค้าที่ใกล้หมด)", h: "#/report-reorder", p: "ReportStockMinNumber" },
    S("Report Product Last Buy Price (รายงานราคาซื้อสินค้าล่าสุด)", 2),
    S("Report Product Last Sell Price (รายงานราคาขายสินค้าล่าสุด)", 2),
    { t: "Report Unpaid Supplier (รายงานเจ้าหนี้ค้างชำระ)", h: "#/report-unpaid-supplier", p: "ReportUnpaidSupplier" },
    { t: "Report Unpaid Customer (รายงานลูกหนี้ค้างชำระ)", h: "#/report-unpaid-customer", p: "ReportUnpaidCustomer" },
    { t: "Report Delete Item in Sell Page (รายงานการลบรายการในหน้าขาย)", h: "#/report-removed", p: "ReportSellDeleteItem" },
    { t: "Report LogIn LogOut Time (รายงานเวลาเปิดปิดโปรแกรม)", h: "#/report-logins", p: "ReportLogInLogOutTime" },
    { t: "Report Specific (รายงานที่เฉพาะเจาะจง)", sub: [], soon: 2 },
  ] },
  { t: "Windows", items: [
    S("Cascade", 0),
    S("Tile Horizontal", 0),
    S("Tile Vertical", 0),
    "-",
    { t: "1. หน้าปัจจุบัน", act: "current" },
  ] },
  { t: "Help (ช่วยเหลือ)", items: [
    S("Online Help (คู่มือการใช้งานออนไลน์)", 3),
    S("Online Video Help (วิดีโอแนะนำการใช้งานออนไลน์)", 3),
    "-",
    { t: "Update Detail", h: "#/update-detail" },
    { t: "About AmnatPOS", act: "about" },
  ] },
];

const ROUTES = {
  "/soon": () => Promise.resolve({ render: renderSoon }),
  "/sell": () => import("./pages/sell.js"),
  "/sales": () => import("./pages/sales.js"),
  "/sale-items": () => import("./pages/sales.js").then((m) => ({ render: m.renderItems })),
  "/shift": () => import("./pages/shift.js"),
  "/buy": () => import("./pages/buy.js"),
  "/purchases": () => import("./pages/buy.js").then((m) => ({ render: m.renderList })),
  "/purchase-items": () => import("./pages/buy.js").then((m) => ({ render: m.renderItems })),
  "/stock": () => import("./pages/stock.js"),
  "/stock-count": () => import("./pages/stockadjust.js").then((m) => ({ render: m.renderCount })),
  "/stock-adjust": () => import("./pages/stockadjust.js"),
  "/stock-adjusts": () => import("./pages/stockadjust.js").then((m) => ({ render: m.renderList })),
  "/produce": () => import("./pages/produce.js"),
  "/produces": () => import("./pages/produce.js").then((m) => ({ render: m.renderList })),
  "/cn-supplier": () => import("./pages/cnsupplier.js"),
  "/cn-suppliers": () => import("./pages/cnsupplier.js").then((m) => ({ render: m.renderList })),
  "/cn-customer": () => import("./pages/cncustomer.js"),
  "/cn-customers": () => import("./pages/cncustomer.js").then((m) => ({ render: m.renderList })),
  "/billing-note": () => import("./pages/billing.js"),
  "/billing-notes": () => import("./pages/billing.js").then((m) => ({ render: m.renderList })),
  "/quotes": () => import("./pages/sales.js").then((m) => ({ render: m.renderQuotes })),
  "/moves": () => import("./pages/stock.js").then((m) => ({ render: m.renderMoves })),
  "/loans": () => import("./pages/loans.js"),
  "/loan-new": () => import("./pages/loans.js").then((m) => ({ render: m.renderNew })),
  "/transfer": () => import("./pages/transfer.js").then((m) => ({ render: m.renderOut })),
  "/stock-out": () => import("./pages/transfer.js").then((m) => ({ render: m.renderOut })),
  "/stock-in": () => import("./pages/transfer.js").then((m) => ({ render: m.renderIn })),
  "/transfers": () => import("./pages/transfer.js").then((m) => ({ render: m.renderView })),
  "/shift-open": () => import("./pages/shift.js").then((m) => ({ render: m.renderOpen })),
  "/shift-close": () => import("./pages/shift.js").then((m) => ({ render: m.renderClose })),
  "/shifts": () => import("./pages/shift.js").then((m) => ({ render: m.renderView })),
  "/products": () => import("./pages/products.js"),
  "/masters": () => import("./pages/masters.js"),
  "/groups": () => import("./pages/extended.js").then((m) => ({ render: m.renderGroups })),
  "/brands": () => import("./pages/extended.js").then((m) => ({ render: m.renderBrands })),
  "/units": () => import("./pages/extended.js").then((m) => ({ render: m.renderUnits })),
  "/reorder": () => import("./pages/extended.js").then((m) => ({ render: m.renderReorder })),
  "/services": () => import("./pages/extended.js").then((m) => ({ render: m.renderServices })),
  "/deliveries": () => import("./pages/extended.js").then((m) => ({ render: m.renderDeliveries })),
  "/bfis": () => import("./pages/extended.js").then((m) => ({ render: m.renderBfis })),
  "/branches": () => import("./pages/masters.js").then((m) => ({ render: m.renderBranches })),
  "/customers": () => import("./pages/contacts.js").then((m) => ({ render: m.renderCustomers })),
  "/suppliers": () => import("./pages/contacts.js").then((m) => ({ render: m.renderSuppliers })),
  "/users": () => import("./pages/officer.js"),
  "/settings": () => import("./pages/settings.js"),
  "/password": () => import("./pages/settings.js").then((m) => ({ render: m.renderPassword })),
  "/backup": () => import("./pages/settings.js").then((m) => ({ render: m.renderBackup })),
  "/update": () => import("./pages/settings.js").then((m) => ({ render: m.renderUpdate })),
  "/update-detail": () => import("./pages/settings.js").then((m) => ({ render: m.renderUpdateDetail })),
  "/config": () => import("./pages/settings.js").then((m) => ({ render: m.renderConfig })),
  "/report-sales": () => import("./pages/reports.js"),
  "/report-stock": () => import("./pages/reports.js").then((m) => ({ render: m.renderStock })),
  "/report-reorder": () => import("./pages/reports.js").then((m) => ({ render: m.renderReorder })),
  "/report-removed": () => import("./pages/reports.js").then((m) => ({ render: m.renderRemoved })),
  "/report-logins": () => import("./pages/reports.js").then((m) => ({ render: m.renderLogins })),
  "/report-profit": () => import("./pages/reports.js").then((m) => ({ render: m.renderProfit })),
  "/report-profit-dmy": () => import("./pages/reports.js").then((m) => ({ render: m.renderProfitDMY })),
  "/report-vat-sell": () => import("./pages/reports.js").then((m) => ({ render: m.renderVatSell })),
  "/report-vat-buy": () => import("./pages/reports.js").then((m) => ({ render: m.renderVatBuy })),
  "/report-unpaid-customer": () => import("./pages/reports.js").then((m) => ({ render: m.renderUnpaidCustomer })),
  "/report-unpaid-supplier": () => import("./pages/reports.js").then((m) => ({ render: m.renderUnpaidSupplier })),
};

// placeholder for a SabuySoft menu item that is not built yet
function renderSoon(app) {
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const phase = Number(qs.get("p"));
  app.innerHTML = `<div class="card"><h2>${esc(qs.get("t") || "")}</h2><p>${
    phase ? `เมนูนี้ยังไม่ได้ทำ อยู่ในแผน <b>เฟส ${phase}</b>` : "เมนูนี้ไม่ต้องใช้ในระบบเว็บ (ระบบอัปเดตเองและใช้แท็บของเบราว์เซอร์แทนหน้าต่าง)"
  }</p><p class="mut">วางไว้ตำแหน่งเดียวกับ SabuySoft เพื่อไม่ให้ลืมว่ามีเมนูนี้</p></div>`;
}

const menuHref = (i) => (i.h ? i.h : i.soon !== undefined ? `#/soon?t=${encodeURIComponent(i.t)}&p=${i.soon}` : "");
function menuItems(items, mgr) {
  return items
    .filter((i) => i === "-" || ((!i.m || mgr) && (!i.p || canP(i.p)) && (!i.br || canSwitch)))
    .map((i) => {
      if (i === "-") return "<hr>";
      if (i.off) return `<span class="off">${esc(i.t)}</span>`;
      if (i.sub) {
        const inner = menuItems(i.sub, mgr);
        return `<div class="sub"><a ${!inner && menuHref(i) ? `href="${menuHref(i)}"` : ""}>${esc(i.t)}<b class="arr">▸</b></a>${inner ? `<div class="dd2">${inner}</div>` : ""}</div>`;
      }
      if (i.act) return `<a href="#" data-act="${i.act}" class="${i.x ? "x" : ""}">${esc(i.t)}${i.k ? `<kbd>${i.k}</kbd>` : ""}</a>`;
      return `<a href="${menuHref(i)}" class="${i.x ? "x" : ""}">${esc(i.t)}${i.k ? `<kbd>${i.k}</kbd>` : ""}</a>`;
    })
    .join("");
}
// May this person open the current page? Yes when any menu item leading to it is allowed
// (e.g. #/moves is both Stock Adjustment View and Report Stock Card). Pages without a menu item: yes.
function pageAllowed() {
  const h = location.hash.split("&")[0];
  const all = [];
  const walk = (items) => items.forEach((i) => { if (i !== "-") { all.push(i); if (i.sub) walk(i.sub); } });
  MENU.forEach((g) => walk(g.items));
  let hits = all.filter((i) => i.h === h);
  if (!hits.length) hits = all.filter((i) => i.h && i.h === h.split("?")[0]);
  return !hits.length || hits.some((i) => !i.p || canP(i.p));
}
// the menu item that opened the current page, for the title line and Windows > 1.
function currentItem() {
  const h = location.hash.split("&")[0];
  const all = [];
  const walk = (items) => items.forEach((i) => { if (i !== "-") { all.push(i); if (i.sub) walk(i.sub); } });
  MENU.forEach((g) => walk(g.items));
  return all.find((i) => i.h === h) || all.find((i) => i.h && i.h === h.split("?")[0]);
}
function paintWindowTitle() {
  const name = location.hash.startsWith("#/soon") ? new URLSearchParams(location.hash.split("?")[1]).get("t") : currentItem()?.t || "";
  $("#wtitle").textContent = name ? `- [${name}]` : "";
  const cur = $('#menu [data-act="current"]');
  if (cur) cur.textContent = `1. ${name || "หน้าปัจจุบัน"}`;
  document.title = name ? `AmnatPOS - [${name}]` : "AmnatPOS";
}
let canSwitch = false;
async function buildMenu() {
  const mgr = auth.isManager;
  canSwitch = (await switchableBranches().catch(() => [])).length > 1;
  $("#menu").innerHTML = MENU.filter((g) => (!g.m || mgr) && (!g.p || canP(g.p)))
    .map((g) => `<div class="mi"><button type="button">${esc(g.t)}</button><div class="dd">${menuItems(g.items, mgr)}</div></div>`)
    .join("") + `<button type="button" id="fsbtn" class="fsbtn" title="ย่อ/ขยาย เต็มจอ (F11)">⛶ เต็มจอ</button>`;
  // full screen on/off, next to Help (owner's request)
  const fs = $("#fsbtn");
  const paintFs = () => (fs.textContent = document.fullscreenElement ? "🗗 ย่อจอ" : "⛶ เต็มจอ");
  fs.addEventListener("click", async () => {
    try {
      // the button also sets what happens next time: left full screen by the button = stay in a window
      localStorage.setItem(FS_KEY, document.fullscreenElement ? "0" : "1");
      fsByButton = true;
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast("เบราว์เซอร์นี้เปิดเต็มจอจากปุ่มไม่ได้ ใช้ปุ่ม F11 แทน", "err");
    }
  });
  document.onfullscreenchange = () => {
    if (!document.fullscreenElement && !fsByButton) fsDeclined = true; // left with Esc: not again on this visit
    fsByButton = false;
    paintFs();
  };
  paintFs();
  $$(".mi > button").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const mi = b.parentElement;
      const was = mi.classList.contains("open");
      $$(".mi.open").forEach((x) => x.classList.remove("open"));
      if (!was) mi.classList.add("open");
    })
  );
  // like a Windows menu bar: once one menu is open, hovering another opens it
  $$(".mi").forEach((mi) =>
    mi.addEventListener("mouseenter", () => {
      if (!$(".mi.open") || mi.classList.contains("open")) return;
      $$(".mi.open").forEach((x) => x.classList.remove("open"));
      mi.classList.add("open");
    })
  );
  $$("#menu [data-act]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const act = a.dataset.act;
      runAct(act);
    })
  );
  $$("#menu .sub > a:not([href])").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
  // title line like SabuySoft's window title: (Welcome name) branch - [page]
  const role = { admin: "ผู้ดูแล", manager: "ผู้จัดการ", cashier: "พนักงานขาย" }[auth.user?.role] || "";
  $("#who").textContent = `(Welcome ${auth.user?.name || auth.user?.email}${role ? " · " + role : ""})`;
  whoBase = "";
  paintBranch();
}
function runAct(act) {
  if (act === "logout") logout();
  if (act === "branch") pickBranch();
  if (act === "smart") smartMenu();
  if (act === "about") showAbout();
}
// File > Smart Menu (F12): the same menu as big buttons, group by group, like SabuySoft's Smart Menu window
function smartGroups() {
  const mgr = auth.isManager;
  const ok = (i) => (!i.m || mgr) && (!i.p || canP(i.p)) && (!i.br || canSwitch);
  const flat = (items) =>
    items.flatMap((i) => {
      if (i === "-" || !ok(i) || i.act === "smart" || i.act === "current") return [];
      if (i.sub) {
        const inner = flat(i.sub);
        return inner.length ? inner : menuHref(i) ? [{ t: i.t, href: menuHref(i) }] : [];
      }
      return [{ t: i.t, href: menuHref(i), act: i.act, off: i.off, x: i.x }];
    });
  return MENU.filter((g) => g.t !== "Windows" && (!g.m || mgr) && (!g.p || canP(g.p)))
    .map((g) => ({ key: g.t.split(" ")[0], t: g.t, items: flat(g.items) }))
    .filter((g) => g.items.length);
}
async function smartMenu() {
  if (!auth.token || $("#top").hidden) return;
  const w = await workBranch().catch(() => null);
  openSmartMenu({
    groups: smartGroups(),
    branchLine: w ? `${w.code ? "สาขาที่ " + w.code + " " : ""}( ${w.name} )` : "",
    welcome: `ยินดีต้อนรับ ${auth.user?.name || auth.user?.username || ""}`,
    onAct: runAct,
  });
}
// title line ends with the branch being worked in (File > เปลี่ยนสาขา)
let whoBase = "";
async function paintBranch() {
  if (!whoBase) whoBase = $("#who").textContent;
  try {
    const [w, home] = await Promise.all([workBranch(), homeBranch()]);
    $("#who").textContent = whoBase + (w ? ` ${w.name}` : "");
    $("#who").classList.toggle("away", !!(w && home && w.id !== home.id));
  } catch {}
}
// File > เปลี่ยนสาขา: managers/owners (and staff allowed to sell in a VAT shop's name) pick the branch to work in.
// The sell page and the default branch of reports, stock and reorder follow it.
async function pickBranch() {
  const [list, w, home] = await Promise.all([switchableBranches(), workBranch(), homeBranch()]);
  const body = `<p>ทำงานในนามสาขา:</p><div class="brlist">${list
    .map((b) => `<label class="radio"><input type="radio" name="br" value="${b.id}" ${b.id === w?.id ? "checked" : ""}> ${esc(b.code ? b.code + " " : "")}${esc(b.name)}${b.id === home?.id ? ' <span class="mut">(สาขาของคุณ)</span>' : ""}</label>`)
    .join("")}</div><p class="mut">หน้าขายจะตัดสต็อกและนับยอดขายที่สาขาที่เลือก</p>`;
  const id = await dialog({
    title: "เปลี่ยนสาขา",
    body,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "ตกลง", value: null, submit: true, cls: "p" }],
    onSubmit: (root) => root.querySelector('input[name="br"]:checked')?.value || null,
  });
  if (!id || id === w?.id) return;
  setWorkBranch(id === home?.id ? "" : id);
  const nb = list.find((b) => b.id === id);
  toast("เปลี่ยนเป็น " + (nb?.name || ""));
  await paintBranch();
  // reopen the page so it picks up the new branch (a sale in progress stays as a draft)
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
document.addEventListener("click", () => $$(".mi.open").forEach((x) => x.classList.remove("open")));

let current = null; // page cleanup function
let routeSeq = 0;
async function route() {
  const my = ++routeSeq;
  const path = location.hash.replace(/^#/, "").split("?")[0] || (archiveYear ? "/sales" : "/sell");
  if (typeof current === "function") current();
  current = null;
  const app = $("#app");
  app.className = "";
  if (!auth.token) return renderLogin();
  if (path === "/login") {
    location.hash = archiveYear ? "#/sales" : "#/sell"; // already signed in (e.g. back from Google)
    return;
  }
  $("#top").hidden = false;
  // staff brought over from SabuySoft set their own password before anything else
  if (auth.user?.must_change_pw && path !== "/password") {
    location.hash = "#/password";
    return;
  }
  const load = ROUTES[path];
  paintWindowTitle();
  // a page whose menu item needs a right this person lacks (typed or bookmarked address)
  if (!pageAllowed()) {
    app.innerHTML = `<div class="card"><h2>ไม่มีสิทธิ์ใช้เมนูนี้</h2><p class="mut">ให้ผู้ดูแลเปิดสิทธิ์ที่ Data &gt; Officer (พนักงาน) &gt; Access Level</p></div>`;
    return;
  }
  if (!load) {
    location.hash = "#/sell";
    return;
  }
  app.innerHTML = '<p class="mut">กำลังโหลด...</p>';
  try {
    const mod = await load();
    if (my !== routeSeq) return; // a newer navigation started
    const cleanup = await mod.render(app);
    // a newer navigation started while this page was loading: undo its listeners and timers
    if (my !== routeSeq) return typeof cleanup === "function" && cleanup();
    current = cleanup;
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="card"><b>เปิดหน้านี้ไม่ได้</b><p>${esc(err.message)}</p></div>`;
  }
}

async function renderLogin() {
  $("#top").hidden = true;
  const app = $("#app");
  let needSetup = false;
  try {
    needSetup = (await api("/pos/setup")).needed;
  } catch {}
  app.innerHTML = `<form class="card login" id="f"><img class="login-logo" src="/img/app-logo.png?v=2" alt="AmnatPOS"><h2>Log In (เข้าสู่ระบบ AmnatPOS)</h2>
    <label>User Name (ชื่อผู้ใช้ หรือ อีเมล)<input name="identity" required autofocus></label>
    <label>Password (รหัสผ่าน)<input name="password" type="password" required></label>
    <label class="chk remember"><input type="checkbox" id="remember"> จำข้อมูลเข้าใช้บนเครื่องนี้ (เครื่องประจำตัว)</label>
    <p><button class="p big" style="width:100%">✔ OK (Log In)</button></p>
    <div id="gbox" hidden><p class="mut" style="text-align:center">หรือ</p><button type="button" id="gbtn" class="big" style="width:100%">เข้าสู่ระบบด้วย Google</button></div>
    <div class="login-more">
      ${needSetup ? `<button type="button" id="setupBtn" class="p">สร้างร้าน (ใช้งานครั้งแรก)</button>` : ""}
      <button type="button" id="regBtn" title="พนักงานใหม่ขอใช้งาน ผู้ดูแลต้องอนุมัติก่อนจึงเข้าได้">ลงทะเบียน (Sign up)</button>
      <a class="btn adm" id="adminBtn" href="/_/" target="_blank" rel="noopener" title="ผู้ดูแลระบบ (superuser) เข้าหน้าจัดการฐานข้อมูล PocketBase แยกจากพนักงาน">Admin</a>
    </div>
    ${needSetup ? `<p class="mut">ยังไม่มีร้านในระบบ กด "สร้างร้าน" เพื่อตั้งค่าครั้งแรกก่อน</p>` : ""}
    <button type="button" id="installBtn" class="install" hidden>📥 ติดตั้งเป็นแอปบนเครื่องนี้ (กดครั้งเดียว)</button>
    <details id="installHelp" class="install-help"><summary>วิธีติดตั้งเป็นแอป</summary><ol>
      <li>เปิดเว็บใน Chrome หรือ Edge</li>
      <li>กดไอคอน "ติดตั้ง" ที่ท้ายช่อง URL (หรือเมนู ⋮ &gt; แคสต์ บันทึก และแชร์ &gt; ติดตั้งหน้าเว็บเป็นแอป)</li>
      <li>จะได้ไอคอน AmnatPOS ที่มีโลโก้บริษัทบนเดสก์ท็อป กดเปิดแล้วเต็มจอทันที</li>
    </ol></details></form>`;
  paintInstall();
  // "remember me": ticked = the browser fills and keeps the log in on this machine (staff mostly have their own
  // machine), and the user name is kept; unticked = empty fields and the browser is told not to fill them.
  // The app itself never stores a password.
  const REM = "amnatpos.remember";
  const idEl = $("[name=identity]");
  const pwEl = $("[name=password]");
  const rem = $("#remember");
  const setMode = (on) => {
    idEl.autocomplete = on ? "username" : "off";
    pwEl.autocomplete = on ? "current-password" : "new-password";
    if (!on) {
      // Chrome fills saved logins a moment after the page opens: keep the fields read-only until clicked, then clear
      for (const el of [idEl, pwEl]) { el.readOnly = true; el.value = ""; }
      const clear = () => { if (!rem.checked && !typed) { idEl.value = ""; pwEl.value = ""; } };
      setTimeout(clear, 300);
      // after the browser's fill moment the fields are normal again (typing, Tab, password managers)
      setTimeout(() => { clear(); idEl.readOnly = pwEl.readOnly = false; }, 1000);
    } else {
      idEl.readOnly = pwEl.readOnly = false;
      if (!idEl.value) idEl.value = localStorage.getItem(REM + ".user") || "";
    }
  };
  let typed = false;
  for (const el of [idEl, pwEl]) {
    el.addEventListener("focus", () => { el.readOnly = false; });
    el.addEventListener("pointerdown", () => { el.readOnly = false; });
    el.addEventListener("input", () => { typed = true; });
  }
  rem.checked = localStorage.getItem(REM) === "1";
  setMode(rem.checked);
  rem.addEventListener("change", () => {
    localStorage.setItem(REM, rem.checked ? "1" : "0");
    if (!rem.checked) localStorage.removeItem(REM + ".user");
    setMode(rem.checked);
    idEl.focus();
  });
  $("#installBtn").addEventListener("click", async () => {
    if (!installEvt) return;
    const ev = installEvt;
    installEvt = null;
    ev.prompt();
    await ev.userChoice.catch(() => null);
    paintInstall();
  });
  googleProvider().then((g) => {
    if (!g) return;
    $("#gbox").hidden = false;
    $("#gbtn").addEventListener("click", () => startGoogleLogin(g));
  });
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      await login(fd.identity, fd.password);
      if ($("#remember").checked) localStorage.setItem("amnatpos.remember.user", fd.identity);
      if (location.hash === "#/login" || !location.hash) location.hash = "#/sell";
      start();
    } catch (err) {
      toast(err.status === 400 ? "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" : err.message, "err"); // 403: waiting for approval / switched off
    }
  });
  // first-time setup (create the shop and the owner's account): its own button, not mixed into the login form
  $("#setupBtn")?.addEventListener("click", async () => {
    let creds = null;
    const ok = await dialog({
      title: "สร้างร้าน (ใช้งานครั้งแรก)",
      body: `<p class="mut">สร้างบัญชีผู้ดูแลระบบ (เจ้าของร้าน)</p>
        <label>ชื่อร้าน / บริษัท<input name="company_name" required autofocus></label>
        <label>ชื่อผู้ดูแล<input name="name" required></label>
        <label>อีเมล (ใช้เข้าสู่ระบบ)<input name="email" type="email" required></label>
        <label>รหัสผ่าน (อย่างน้อย 8 ตัว)<input name="password" type="password" minlength="8" required></label>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "สร้างและเข้าสู่ระบบ", value: true, cls: "p", submit: true }],
      async onSubmit(dlg) {
        const fd = Object.fromEntries([...dlg.querySelectorAll("input")].map((i) => [i.name, i.value.trim()]));
        await api("/pos/setup", { method: "POST", body: fd });
        creds = fd;
      },
    });
    if (!ok || !creds) return;
    try {
      await login(creds.email, creds.password);
      location.hash = "#/settings";
      start();
    } catch (err) {
      toast(err.message, "err");
    }
  });
  $("#regBtn").addEventListener("click", async () => {
    const ok = await dialog({
      title: "ลงทะเบียนพนักงานใหม่",
      body: `<label>ชื่อ-นามสกุล<input name="name" required autofocus></label>
        <label>ชื่อผู้ใช้ (ตัวอังกฤษ/ตัวเลข ใช้เข้าระบบ)<input name="username" required pattern="[A-Za-z0-9._\\-]{3,40}"></label>
        <label>อีเมล (ไม่บังคับ)<input name="email" type="email"></label>
        <label>รหัสผ่าน (อย่างน้อย 8 ตัว)<input name="password" type="password" minlength="8" required></label>
        <p class="mut">ส่งแล้วต้องรอผู้ดูแลระบบอนุมัติและกำหนดสิทธิ์ก่อน จึงจะเข้าใช้งานได้</p>`,
      buttons: [{ label: "ยกเลิก", value: null }, { label: "ส่งคำขอ", value: true, cls: "p", submit: true }],
      async onSubmit(dlg) {
        const d = Object.fromEntries([...dlg.querySelectorAll("input")].map((i) => [i.name, i.value.trim()]));
        await api("/pos/register", { method: "POST", body: d });
      },
    });
    if (ok) toast("ส่งคำขอแล้ว รอผู้ดูแลระบบอนุมัติ", "ok");
  });
  idEl.focus();
}

// admins: install the newest version from GitHub right now (no waiting for the 5-minute check)
async function updateNow() {
  const btn = $("#upd-now");
  btn.disabled = true;
  btn.textContent = "กำลังตรวจ...";
  try {
    const info = await api("/pos/update");
    if (info.latest && info.current === info.latest) {
      toast("เป็นเวอร์ชันล่าสุดอยู่แล้ว โหลดหน้าใหม่", "ok");
      setTimeout(() => location.reload(), 600);
      return;
    }
    btn.textContent = "กำลังติดตั้ง...";
    await api("/pos/update", { method: "POST" });
    api("/pos/restart", { method: "POST" }).catch(() => {});
    await new Promise((r) => setTimeout(r, 3000));
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch("/api/health", { cache: "no-store" })).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 2000));
    }
    toast("อัปเดตเรียบร้อย", "ok");
    location.reload();
  } catch (err) {
    toast(err.message, "err");
    btn.disabled = false;
    btn.textContent = "⟳ อัปเดตทันที";
  }
}

// Help > About AmnatPOS, laid out like About SabuySoft: program version and database version
async function showAbout() {
  let a = {};
  try { a = await api("/pos/about"); } catch (_) {}
  const d = (iso) => (iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "numeric", year: "numeric" }) : "");
  dialog({
    title: "About AmnatPOS",
    body: `<div class="aboutwin"><img src="img/app-logo.png" alt=""><div><b>AmnatPOS</b><br>Program Version ${esc(a.version ? a.version.slice(0, 7) : "ไม่ทราบ (เครื่องทดสอบ)")} ${a.version_date ? `( ${d(a.version_date)} )` : ""}<br>Database Version ${esc(a.db_version || "-")} ${a.db_date ? `( ${d(a.db_date)} )` : ""}<br>ระบบขายหน้าร้านบนเว็บ สำหรับ บริษัท อำนาจวัสดุก่อสร้าง จำกัด</div></div>`,
    buttons: [{ label: "⏻ Close", value: null }],
  });
}

function logout() {
  if (auth.token) api("/pos/logout", { method: "POST" }).catch(() => {});
  auth.save(null);
  location.hash = "#/login";
}
// stay logged in (even after closing the browser) until LOG OFF, but log out automatically 4 hours after log in
let warned = false;
function checkSession() {
  if (!auth.token) return;
  const left = auth.msLeft;
  if (left <= 0) {
    logout();
    toast("ครบ 4 ชั่วโมงแล้ว ระบบออกจากระบบให้อัตโนมัติ กรุณาเข้าสู่ระบบใหม่ (รายการที่ค้างในหน้าขายยังอยู่)", "err");
    warned = false;
  } else if (left <= 5 * 60 * 1000 && !warned) {
    warned = true;
    toast("อีกไม่ถึง 5 นาทีจะครบ 4 ชั่วโมง ระบบจะออกจากระบบอัตโนมัติ บันทึกบิลที่ทำอยู่ให้เรียบร้อย", "err");
  }
}
setInterval(checkSession, 30 * 1000);
$("#logout").addEventListener("click", logout);

// on window, so a page's own F2 (Buy: Auto Input, Stock Out: Add Barcode) runs first and keeps the key
window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented) return;
  if (e.key === "F2") {
    e.preventDefault();
    location.hash = "#/sell";
  }
  if (e.key === "F12" && !document.querySelector("dialog.smmdlg")) {
    e.preventDefault();
    smartMenu();
  }
});

let archiveYear = "";
async function start() {
  try {
    if (await finishGoogleLogin()) toast("เข้าสู่ระบบด้วย Google แล้ว");
  } catch (err) {
    toast(err.message, "err");
  }
  try {
    const info = await api("/pos/info");
    archiveYear = info.archive;
    // everyone sees when an admin switched on "website being updated" (File > Update Program)
    $("#upd-flag")?.remove();
    if (info.updating) {
      $("#wtitle").insertAdjacentHTML("afterend", ` <span id="upd-flag" title="ระบบอาจเริ่มใหม่เองสักครู่เมื่อมีเวอร์ชันใหม่">🔧 กำลังปรับปรุงเว็บไซต์${auth.can("UpdateProgram") ? ' <button type="button" id="upd-now" class="updnow">⟳ อัปเดตทันที</button>' : ""}</span>`);
      $("#upd-now")?.addEventListener("click", updateNow);
    }
  } catch {}
  if (archiveYear) {
    document.title = `AmnatPOS ปี ${archiveYear} (ดูย้อนหลัง)`;
    $(".brand").textContent = `ปี ${archiveYear} · ดูอย่างเดียว`;
    $("#top").style.background = "#7a1f1f";
  }
  checkSession();
  if (auth.token) {
    await refreshAuth();
    if (auth.token) buildMenu();
    if (auth.token && auth.can("EditCancelOfficer")) {
      // remind the admin of staff waiting for approval
      import("./api.js").then(({ col }) => col("users").list({ filter: "pending = true", perPage: 1 })).then((r) => {
        if (r.totalItems) toast(`มีพนักงานใหม่รออนุมัติ ${r.totalItems} คน ที่ Data > Officer (พนักงาน)`);
      }).catch(() => {});
    }
  }
  route();
}
window.addEventListener("hashchange", route);
start();
