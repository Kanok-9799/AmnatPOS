// File > Smart Menu (F12), like SabuySoft's "Smart Menu": a window with the main menu groups as big buttons on top
// (File, Data, Buy, Stock, Sell, Money, Report, Help) and, under a blue line, every item of the chosen group as a
// big tile. Built from the same MENU as the menu bar, so rights (Access Level) and placeholders stay identical.
import { esc } from "./ui.js";

const GROUP_ICON = { File: "📘", Data: "🗄️", Buy: "🛍️", Stock: "🏠", Sell: "🛒", Money: "💰", Report: "📒", Help: "⚙️", Windows: "🪟" };
const LAST = "amnatpos.smartmenu.group";

// a picture for each tile, picked from the item's English name (SabuySoft draws one per item)
function itemIcon(t, group) {
  const rules = [
    [/^Smart Menu/, "🧭"], [/LOG OFF|^Exit/, "🚪"], [/เปลี่ยนสาขา/, "🔁"], [/Backup/, "💾"], [/Update Program/, "⬆️"],
    [/Config|Preferences|Connections/, "🔧"], [/Export/, "🌐"],
    [/Product Group|Brand|Unit|Reorder/, "🏷️"], [/^Product/, "📦"], [/^Service/, "🧰"], [/Barcode|Label/, "🔖"],
    [/Promotion|Collect Point|Coupon|Money Card/, "🎁"], [/Customer Price/, "💲"], [/Supplier \(|^Supplier/, "🚚"],
    [/^Customer \(/, "👥"], [/Money System/, "🏦"], [/Delivery|ใบส่งของ/, "🚛"], [/Officer/, "🧑‍💼"], [/Branch/, "🏬"],
    [/Company/, "🏢"], [/Autorun/, "🔢"], [/Password/, "🔑"],
    [/Credit Note/, "↩️"], [/Purchase Order/, "📝"], [/Billing Note/, "📋"], [/Quotation/, "📄"],
    [/Working Time/, "🕒"], [/Drawer/, "🗃️"], [/Credit Card/, "💳"], [/Cheque/, "🧾"], [/Transfer|โอน/, "🔀"],
    [/Loan|ยืม/, "🤝"], [/Cash Pay/, "💵"], [/Expensed/, "💸"], [/Produce/, "🏭"], [/Inventory Count/, "🔢"],
    [/Stock Adjustment/, "⚖️"], [/^Stock View/, "🏠"], [/^Report/, "📊"], [/^Buy/, "🛍️"], [/^Sell/, "🛒"],
    [/Help|Update Detail/, "❓"], [/About/, "ℹ️"],
  ];
  const hit = rules.find(([re]) => re.test(t));
  return hit ? hit[1] : GROUP_ICON[group] || "▫️";
}
const isView = (t) => /View|Report|รายการ/.test(t.split("(")[0]) && !/^Report/.test(t);

// groups: [{ key, t, items:[{t, href, act, off}] }] already filtered by the caller's rights.
// onAct(act) runs menu actions (LOG OFF, เปลี่ยนสาขา, ...).
export function openSmartMenu({ groups, branchLine, welcome, onAct }) {
  document.querySelector("dialog.smmdlg")?.remove();
  if (!groups.length) return;
  let cur = localStorage.getItem(LAST);
  if (!groups.some((g) => g.key === cur)) cur = (groups.find((g) => g.key === "Sell") || groups[0]).key;

  const dlg = document.createElement("dialog");
  dlg.className = "smmdlg";
  dlg.innerHTML = `<div class="smm">
    <div class="smm-title"><span>Smart Menu - AmnatPOS</span><button type="button" class="smm-x" title="ปิด (Esc)">✕</button></div>
    <div class="smm-head">
      <img src="/img/app-logo.png?v=2" alt="AmnatPOS">
      <div class="smm-hi"><div class="smm-br">${esc(branchLine)}</div><div class="smm-wel">${esc(welcome)}</div></div>
      <div class="smm-sp"></div>
    </div>
    <div class="smm-groups">${groups
      .map((g) => `<button type="button" class="smm-g" data-g="${esc(g.key)}"><span class="smm-ic">${GROUP_ICON[g.key] || "▫️"}<b>&gt;&gt;</b></span><span class="smm-t">${esc(g.t)}</span></button>`)
      .join("")}</div>
    <div class="smm-items"></div>
  </div>`;
  document.body.appendChild(dlg);

  const close = () => { dlg.close(); dlg.remove(); document.removeEventListener("keydown", keys, true); };
  const paint = () => {
    localStorage.setItem(LAST, cur);
    dlg.querySelectorAll(".smm-g").forEach((b) => b.classList.toggle("on", b.dataset.g === cur));
    const g = groups.find((x) => x.key === cur);
    dlg.querySelector(".smm-items").innerHTML = g.items
      .map((i, n) => {
        const ic = itemIcon(i.t, g.key);
        const lab = `<span class="smm-ic">${ic}${isView(i.t) ? '<i class="smm-q">🔍</i>' : ""}</span><span class="smm-t">${esc(i.t.replace(/^(.*?)\s*\((.*)\)$/, "$1 ($2)"))}</span>`;
        if (i.off) return `<span class="smm-i off" title="ยังไม่เปิดใช้">${lab}</span>`;
        return `<button type="button" class="smm-i${i.x ? " x" : ""}" data-n="${n}">${lab}</button>`;
      })
      .join("") || '<p class="mut">ไม่มีเมนูที่ใช้ได้ในกลุ่มนี้</p>';
  };
  dlg.querySelector(".smm-x").addEventListener("click", close);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.querySelector(".smm-groups").addEventListener("click", (e) => {
    const b = e.target.closest(".smm-g");
    if (!b) return;
    cur = b.dataset.g;
    paint();
  });
  dlg.querySelector(".smm-items").addEventListener("click", (e) => {
    const b = e.target.closest(".smm-i[data-n]");
    if (!b) return;
    const it = groups.find((x) => x.key === cur).items[+b.dataset.n];
    close();
    if (it.act) onAct(it.act);
    else if (it.href) location.hash = it.href;
  });
  // F12 again closes it, like a toggle
  const keys = (e) => { if (e.key === "F12") { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener("keydown", keys, true);
  paint();
  dlg.showModal();
  dlg.querySelector(".smm-g.on")?.focus();
}
