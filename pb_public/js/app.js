import { api, auth, login, refreshAuth, googleProvider, startGoogleLogin, finishGoogleLogin } from "./api.js";
import { $, $$, esc, toast } from "./ui.js";

// Menu follows the old SabuySoft layout so staff find things where they used to.
// m: true = managers/admins only
const MENU = [
  { t: "ขาย", items: [
    { h: "#/sell", t: "ขายสินค้า (POS)", k: "F2" },
    { h: "#/sell?mode=delivery", t: "ใบส่งของ" },
    { h: "#/sell?mode=quote", t: "ใบเสนอราคา" },
    { h: "#/sales", t: "รายการขาย" },
    { h: "#/sale-items", t: "รายการขาย แยกตามสินค้า" },
    "-",
    { h: "#/shift", t: "เปิด/ปิดกะ และลิ้นชักเงิน" },
  ] },
  { t: "ซื้อ", m: true, items: [
    { h: "#/buy", t: "ซื้อสินค้า (รับเข้า)" },
    { h: "#/purchases", t: "รายการซื้อ" },
  ] },
  { t: "คลังสินค้า", items: [
    { h: "#/stock", t: "ดูคลังสินค้า / ปรับปรุง / ตรวจนับ" },
    { h: "#/transfer", t: "โอนสินค้าระหว่างสาขา" },
    { h: "#/loans", t: "ยืมสินค้าข้ามร้าน/สาขา" },
    { h: "#/moves", t: "ความเคลื่อนไหวสินค้า (Stock Card)", m: true },
  ] },
  { t: "ข้อมูล", items: [
    { h: "#/products", t: "สินค้า" },
    { h: "#/masters", t: "กลุ่มสินค้า / ยี่ห้อ / หน่วย", m: true },
    "-",
    { h: "#/customers", t: "ลูกค้า (ลูกหนี้)" },
    { h: "#/suppliers", t: "ผู้จำหน่าย (เจ้าหนี้)", m: true },
    "-",
    { h: "#/users", t: "พนักงาน", m: true },
    { h: "#/branches", t: "สาขา", m: true },
    { h: "#/settings", t: "บริษัท / VAT / เลขที่บิลอัตโนมัติ", m: true },
    { h: "#/password", t: "เปลี่ยนรหัสผ่าน" },
    { h: "#/backup", t: "สำรองฐานข้อมูล (Backup)", m: true },
  ] },
  { t: "รายงาน", m: true, items: [
    { h: "#/report-sales", t: "ยอดขายและกำไร รายวัน/เดือน" },
    { h: "#/report-stock", t: "สินค้าคงเหลือ และมูลค่า" },
    { h: "#/report-reorder", t: "จุดสั่งซื้อ / สินค้าใกล้หมด" },
    { h: "#/report-removed", t: "การลบรายการในหน้าขาย" },
    { h: "#/report-logins", t: "เวลาเข้าใช้งานโปรแกรม" },
  ] },
];

const ROUTES = {
  "/sell": () => import("./pages/sell.js"),
  "/sales": () => import("./pages/sales.js"),
  "/sale-items": () => import("./pages/sales.js").then((m) => ({ render: m.renderItems })),
  "/shift": () => import("./pages/shift.js"),
  "/buy": () => import("./pages/buy.js"),
  "/purchases": () => import("./pages/buy.js").then((m) => ({ render: m.renderList })),
  "/stock": () => import("./pages/stock.js"),
  "/moves": () => import("./pages/stock.js").then((m) => ({ render: m.renderMoves })),
  "/loans": () => import("./pages/loans.js"),
  "/loan-new": () => import("./pages/loans.js").then((m) => ({ render: m.renderNew })),
  "/transfer": () => import("./pages/stock.js").then((m) => ({ render: m.renderTransfer })),
  "/products": () => import("./pages/products.js"),
  "/masters": () => import("./pages/masters.js"),
  "/branches": () => import("./pages/masters.js").then((m) => ({ render: m.renderBranches })),
  "/customers": () => import("./pages/contacts.js").then((m) => ({ render: m.renderCustomers })),
  "/suppliers": () => import("./pages/contacts.js").then((m) => ({ render: m.renderSuppliers })),
  "/users": () => import("./pages/settings.js").then((m) => ({ render: m.renderUsers })),
  "/settings": () => import("./pages/settings.js"),
  "/password": () => import("./pages/settings.js").then((m) => ({ render: m.renderPassword })),
  "/backup": () => import("./pages/settings.js").then((m) => ({ render: m.renderBackup })),
  "/report-sales": () => import("./pages/reports.js"),
  "/report-stock": () => import("./pages/reports.js").then((m) => ({ render: m.renderStock })),
  "/report-reorder": () => import("./pages/reports.js").then((m) => ({ render: m.renderReorder })),
  "/report-removed": () => import("./pages/reports.js").then((m) => ({ render: m.renderRemoved })),
  "/report-logins": () => import("./pages/reports.js").then((m) => ({ render: m.renderLogins })),
};

function buildMenu() {
  const mgr = auth.isManager;
  $("#menu").innerHTML = MENU.filter((g) => !g.m || mgr)
    .map(
      (g) => `<div class="mi"><button type="button">${esc(g.t)}</button><div class="dd">${g.items
        .filter((i) => i === "-" || !i.m || mgr)
        .map((i) => (i === "-" ? "<hr>" : `<a href="${i.h}">${esc(i.t)}${i.k ? `<kbd>${i.k}</kbd>` : ""}</a>`))
        .join("")}</div></div>`
    )
    .join("");
  $$(".mi > button").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const mi = b.parentElement;
      const was = mi.classList.contains("open");
      $$(".mi.open").forEach((x) => x.classList.remove("open"));
      if (!was) mi.classList.add("open");
    })
  );
  $("#who").textContent = `${auth.user?.name || auth.user?.email} (${{ admin: "ผู้ดูแล", manager: "ผู้จัดการ", cashier: "พนักงานขาย" }[auth.user?.role] || ""})`;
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
  if (path === "/login" || !auth.token) return renderLogin();
  $("#top").hidden = false;
  const load = ROUTES[path];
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
  if (needSetup) {
    app.innerHTML = `<form class="card login" id="f"><h2>เริ่มใช้งานครั้งแรก</h2>
      <p class="mut">สร้างบัญชีผู้ดูแลระบบ (เจ้าของร้าน)</p>
      <label>ชื่อร้าน / บริษัท<input name="company_name" required></label>
      <label>ชื่อผู้ดูแล<input name="name" required></label>
      <label>อีเมล (ใช้เข้าสู่ระบบ)<input name="email" type="email" required></label>
      <label>รหัสผ่าน (อย่างน้อย 8 ตัว)<input name="password" type="password" minlength="8" required></label>
      <p><button class="p big">สร้างและเข้าสู่ระบบ</button></p></form>`;
    $("#f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      try {
        await api("/pos/setup", { method: "POST", body: fd });
        await login(fd.email, fd.password);
        location.hash = "#/settings";
        start();
      } catch (err) {
        toast(err.message, "err");
      }
    });
    return;
  }
  app.innerHTML = `<form class="card login" id="f"><h2>เข้าสู่ระบบ AmnatPOS</h2>
    <label>อีเมล<input name="identity" autocomplete="username" required autofocus></label>
    <label>รหัสผ่าน<input name="password" type="password" autocomplete="current-password" required></label>
    <p><button class="p big">เข้าสู่ระบบ</button></p>
    <div id="gbox" hidden><p class="mut" style="text-align:center">หรือ</p><button type="button" id="gbtn" class="big" style="width:100%">เข้าสู่ระบบด้วย Google</button></div></form>`;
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
      if (location.hash === "#/login" || !location.hash) location.hash = "#/sell";
      start();
    } catch (err) {
      toast(err.status === 400 ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : err.message, "err");
    }
  });
  $("[name=identity]").focus();
}

$("#logout").addEventListener("click", () => {
  auth.save(null);
  location.hash = "#/login";
});

document.addEventListener("keydown", (e) => {
  if (e.key === "F2") {
    e.preventDefault();
    location.hash = "#/sell";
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
    archiveYear = (await api("/pos/info")).archive;
  } catch {}
  if (archiveYear) {
    document.title = `AmnatPOS ปี ${archiveYear} (ดูย้อนหลัง)`;
    $(".brand").textContent = `ปี ${archiveYear} · ดูอย่างเดียว`;
    $("#top").style.background = "#7a1f1f";
  }
  if (auth.token) {
    await refreshAuth();
    if (auth.token) buildMenu();
  }
  route();
}
window.addEventListener("hashchange", route);
start();
