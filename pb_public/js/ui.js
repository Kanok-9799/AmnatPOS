import { wheelForPager } from "./paging.js";
import { auth } from "./api.js";
// Small UI helpers shared by all pages.
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const fm = (n, d = 2) =>
  (Number(n) || 0).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fq = (n) => (Number(n) || 0).toLocaleString("th-TH", { maximumFractionDigits: 4 });
export const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

// Thai date: 19/11/2569 15:48
export function thDate(iso, withTime = true) {
  if (!iso) return "";
  const d = new Date(iso.replace(" ", "T"));
  if (isNaN(d)) return "";
  const p = (x) => String(x).padStart(2, "0");
  const s = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear() + 543}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}
// yyyy-mm-dd in local time, for <input type=date>
export const ymd = (d = new Date()) => {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
// local yyyy-mm-dd -> UTC string PocketBase filters understand
export const utcStart = (day) => new Date(day + "T00:00:00").toISOString().replace("T", " ");
export const utcEnd = (day) => new Date(new Date(day + "T00:00:00").getTime() + 86400000).toISOString().replace("T", " ");

export function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "on " + kind;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ""), kind === "err" ? 5000 : 2500);
}

export const debounce = (fn, ms = 250) => {
  let h;
  return (...a) => {
    clearTimeout(h);
    h = setTimeout(() => fn(...a), ms);
  };
};

// Every popup gets an X at its top-right corner. It acts like Esc (the dialog's own "cancel"
// handler decides what closing means), so no page has to add it itself.
const showModal0 = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  if (!this.querySelector(":scope > .dlg-x, .smm-x")) {
    const x = document.createElement("button");
    x.type = "button";
    x.className = "dlg-x";
    x.tabIndex = -1; // never the first focus: Enter must not close the window
    x.title = "ปิด (Esc)";
    x.textContent = "✕";
    x.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.dispatchEvent(new Event("cancel", { cancelable: true }))) this.close();
    });
    this.appendChild(x);
  }
  return showModal0.call(this);
};

// Modal dialog. `body` is HTML; buttons: [{label, value, cls}]. Resolves with the button value
// (or null on Esc). If `onOpen` is given it gets the dialog element.
export function dialog({ title, body, buttons = [{ label: "ปิด", value: null }], wide = false, onOpen, onSubmit }) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = wide ? "wide" : "";
    dlg.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3><div class="dlg-body">${body}</div>
      <div class="dlg-btns">${buttons.map((b, i) => `<button value="${i}" class="${b.cls || ""}" ${b.submit ? 'type="submit"' : 'type="button"'}>${esc(b.label)}</button>`).join("")}</div></form>`;
    document.body.appendChild(dlg);
    const done = (v) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      done(null);
    });
    dlg.querySelectorAll(".dlg-btns button").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        e.preventDefault();
        const b = buttons[+btn.value];
        if (b.submit && onSubmit) {
          const form = dlg.querySelector("form");
          if (!form.reportValidity()) return;
          btn.disabled = true;
          try {
            const r = await onSubmit(dlg);
            if (r !== false) done(r === undefined ? b.value : r);
          } catch (err) {
            toast(err.message, "err");
          } finally {
            btn.disabled = false;
          }
          return;
        }
        done(b.value);
      })
    );
    dlg.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const sub = [...dlg.querySelectorAll(".dlg-btns button")].find((x) => x.type === "submit");
      sub?.click();
    });
    dlg.showModal();
    onOpen?.(dlg);
    const first = dlg.querySelector("[autofocus], input, select, textarea");
    first?.focus();
    first?.select?.();
  });
}

export const confirmBox = (msg, okLabel = "ตกลง") =>
  dialog({ title: "ยืนยัน", body: `<p>${esc(msg)}</p>`, buttons: [{ label: "ยกเลิก", value: false }, { label: okLabel, value: true, cls: "p" }] });

// Read a form's named fields into an object. Numbers for type=number, booleans for checkboxes.
export function formData(root) {
  const o = {};
  $$("[name]", root).forEach((el) => {
    if (el.type === "checkbox") o[el.name] = el.checked;
    else if (el.type === "number") o[el.name] = el.value === "" ? 0 : Number(el.value);
    else o[el.name] = el.value.trim();
  });
  return o;
}

export function field(label, name, value = "", attrs = "") {
  return `<label>${esc(label)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
}
export function checkbox(label, name, checked) {
  return `<label class="chk"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}> ${esc(label)}</label>`;
}
export function select(label, name, options, value, attrs = "") {
  return `<label>${esc(label)}<select name="${name}" ${attrs}>${options
    .map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(t)}</option>`)
    .join("")}</select></label>`;
}

export function table(headers, rows, empty = "ยังไม่มีข้อมูล") {
  return `<div class="tw"><table><thead><tr>${headers
    .map((h) => (h.startsWith("#") ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`))
    .join("")}</tr></thead><tbody>${rows.length ? rows.join("") : `<tr><td colspan="${headers.length}" class="mut">${esc(empty)}</td></tr>`}</tbody></table></div>`;
}

/**
 * A long list that is already loaded, drawn 100 rows per page with the pager below (and wheel paging).
 * before: html above the table (totals...). Keeps the page fast however many rows there are.
 */
export function pagedTable(box, headers, rows, empty, before = "", perPage = 100) {
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  let page = 1;
  let order = rows; // rows in the order shown; a click on a column head sorts all of them, not only this page
  const sort = { i: -1, desc: false };
  const draw = (n) => {
    page = Math.max(1, Math.min(n, pages));
    box.innerHTML = before + table(headers, order.slice((page - 1) * perPage, page * perPage), empty);
    box.querySelectorAll("thead th").forEach((th, i) => {
      th.classList.add("sortable");
      th.title = "กดเพื่อเรียง น้อยไปมาก / มากไปน้อย · Ctrl + กด = ยกเลิกการเรียง";
      th.classList.toggle("asc", i === sort.i && !sort.desc);
      th.classList.toggle("desc", i === sort.i && sort.desc);
      th.onclick = (e) => sortBy(i, e.ctrlKey || e.metaKey);
    });
    if (pages > 1) box.appendChild(pager(page, pages, draw));
  };
  let cells = null; // each row's cell texts, read once on the first sort
  const sortBy = (i, cancel) => {
    if (!rows.length) return;
    if (cancel) { sort.i = -1; order = rows; return draw(1); } // Ctrl + click: back to the original order
    if (!cells) {
      const t = document.createElement("tbody");
      cells = new Map(rows.map((r) => {
        t.innerHTML = r;
        return [r, [...t.querySelectorAll("td")].map((td) => td.textContent.trim())];
      }));
    }
    sort.desc = sort.i === i ? !sort.desc : false;
    sort.i = i;
    const num = headers[i]?.startsWith("#");
    const key = (r) => {
      const v = cells.get(r)?.[i] ?? "";
      if (num) return Number(v.replace(/,/g, "")) || 0;
      const d = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(.*)$/.exec(v); // a Thai date d/m/yy sorts by year, month, day
      return d ? `${d[3].padStart(4, "0")}${d[2].padStart(2, "0")}${d[1].padStart(2, "0")}${d[4]}` : v;
    };
    order = [...rows].sort((a, b) => {
      const x = key(a), y = key(b);
      const c = num ? x - y : String(x).localeCompare(String(y), "th", { numeric: true });
      return sort.desc ? -c : c;
    });
    draw(1);
  };
  draw(1);
}

export function pager(page, totalPages, onGo) {
  const el = document.createElement("div");
  el.className = "pager";
  el.innerHTML = `<button ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">‹ ก่อนหน้า</button><span>หน้า ${page} / ${Math.max(1, totalPages)}</span><button ${page >= totalPages ? "disabled" : ""} data-p="${page + 1}">ถัดไป ›</button>`;
  el.addEventListener("click", (e) => {
    const p = e.target.dataset?.p;
    if (p) onGo(+p);
  });
  // the mouse wheel turns these pages too: keep turning it at the end of the list (see paging.js)
  wheelForPager(el, page, Math.max(1, totalPages), (p) => Promise.resolve(onGo(p)));
  return el;
}

export const VAT_TYPES = [["include", "รวมใน"], ["exclude", "แยกนอก"], ["none", "ไม่คิดภาษี"]];
export const PAY_METHODS = [["cash", "เงินสด"], ["transfer", "โอน"], ["credit", "เงินเชื่อ"], ["cheque", "เช็ค"], ["card", "บัตร"]];
export const label = (pairs, v) => (pairs.find((p) => p[0] === v) || [v, v])[1];

/**
 * Every list table sorts by a click on its column head (น้อยไปมาก, click again มากไปน้อย), with ▲/▼ on that column.
 * Lists paged on the server (sortableHeads, marked data-ssort) and pagedTable sort all rows themselves; this
 * catches every other table: it sorts the rows shown, as text, number or Thai date d/m/yyyy.
 * Tables being keyed in (inputs in the rows) and grouped lists (tr.grp) are left as they are.
 */
const sortKey = (v, num) => {
  if (num) return Number(v.replace(/[,฿%\s]/g, "")) || 0;
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(.*)$/.exec(v);
  return d ? `${d[3].padStart(4, "0")}${d[2].padStart(2, "0")}${d[1].padStart(2, "0")}${d[4]}` : v;
};
function canSort(th) {
  if (!th || th.classList.contains("sortable") || th.onclick || th.closest("[data-ssort]") || th.closest("table.kv")) return null;
  const table = th.closest("table");
  const tb = table?.tBodies[0];
  if (!tb || tb.rows.length < 2 || tb.querySelector("input,select,textarea,tr.grp,td[colspan]")) return null;
  return { table, tb };
}
document.addEventListener("mouseover", (e) => {
  const th = e.target.closest?.("thead th");
  if (th && !th.classList.contains("csort") && canSort(th)) { th.classList.add("csort"); th.title = th.title || "กดเพื่อเรียง น้อยไปมาก / มากไปน้อย · Ctrl + กด = ยกเลิกการเรียง"; }
});
document.addEventListener("click", (e) => {
  const th = e.target.closest?.("thead th");
  const t = canSort(th);
  if (!t) return;
  const i = [...th.parentElement.children].indexOf(th);
  [...t.tb.rows].forEach((r, k) => r.dataset.o ??= k); // remember the first order, for Ctrl + click
  if (e.ctrlKey || e.metaKey) { // Ctrl + click: cancel the sort (SabuySoft)
    th.parentElement.querySelectorAll("th").forEach((x) => x.classList.remove("asc", "desc"));
    return [...t.tb.rows].sort((a, b) => a.dataset.o - b.dataset.o).forEach((r) => t.tb.appendChild(r));
  }
  const desc = th.classList.contains("asc");
  th.parentElement.querySelectorAll("th").forEach((x) => x.classList.remove("asc", "desc"));
  th.classList.add(desc ? "desc" : "asc");
  const rows = [...t.tb.rows];
  const text = (r) => (r.cells[i]?.textContent || "").trim();
  const num = th.classList.contains("n") || rows.every((r) => !text(r) || /^-?[\d,]+(\.\d+)?%?$/.test(text(r)));
  rows
    .map((r) => [sortKey(text(r), num), r])
    .sort((a, b) => { const c = num ? a[0] - b[0] : String(a[0]).localeCompare(String(b[0]), "th", { numeric: true }); return desc ? -c : c; })
    .forEach(([, r]) => t.tb.appendChild(r));
});

/**
 * Right click on any list: "Select All Rows" and "Copy to Clipboard", like SabuySoft, to paste into Excel.
 * Copies the rows picked with Select All Rows (or the selected row), with the column heads, tab separated.
 */
let gridMenu = null;
const closeGridMenu = () => { gridMenu?.remove(); gridMenu = null; };
const rowText = (tr) => [...tr.cells].map((c) => (c.querySelector("input,select")?.value ?? c.textContent).replace(/\s+/g, " ").trim()).join("\t");
document.addEventListener("contextmenu", (e) => {
  if (e.target.closest("input,textarea,select,dialog .dlg-btns")) return;
  const table = e.target.closest("table");
  const tb = table?.tBodies[0];
  if (!tb || !tb.rows.length || table.classList.contains("kv")) return;
  if (!auth.user || !auth.can("CopyGridDataToClipboard")) return; // Access Level 9: Can Copy Grid Data To Clipboard
  e.preventDefault();
  closeGridMenu();
  gridMenu = document.createElement("div");
  gridMenu.className = "gridmenu";
  gridMenu.innerHTML = `<button type="button" data-a="all">Select All Rows (เลือกทุกบรรทัด)</button><button type="button" data-a="copy">Copy to Clipboard (คัดลอกไปวางใน Excel)</button>`;
  gridMenu.style.left = `${Math.min(e.clientX, innerWidth - 300)}px`;
  gridMenu.style.top = `${Math.min(e.clientY, innerHeight - 80)}px`;
  (e.target.closest("dialog[open]") || document.body).appendChild(gridMenu);
  gridMenu.addEventListener("click", async (ev) => {
    const a = ev.target.dataset.a;
    if (a === "all") [...tb.rows].forEach((r) => r.classList.add("csel"));
    if (a === "copy") {
      let rows = [...tb.querySelectorAll("tr.csel")];
      if (!rows.length) rows = [...tb.querySelectorAll("tr.sel")];
      if (!rows.length) rows = [e.target.closest("tr")].filter((r) => r && r.parentElement === tb);
      const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
      const txt = [headRow ? rowText(headRow) : "", ...rows.map(rowText)].filter(Boolean).join("\r\n");
      try {
        await navigator.clipboard.writeText(txt);
        toast(`คัดลอก ${rows.length.toLocaleString("th-TH")} บรรทัดแล้ว ไปวางใน Excel ได้เลย`);
      } catch {
        toast("คัดลอกไม่ได้ (เบราว์เซอร์ไม่อนุญาต)", "err");
      }
    }
    closeGridMenu();
  });
});
document.addEventListener("click", (e) => {
  if (gridMenu && !gridMenu.contains(e.target)) closeGridMenu();
  const tb = e.target.closest?.("tbody");
  if (tb && !e.ctrlKey && !e.metaKey && !gridMenu?.contains(e.target)) tb.querySelectorAll("tr.csel").forEach((r) => r.classList.remove("csel")); // a click on a row ends Select All Rows
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeGridMenu(); });

// Enter = double click on the picked row, everywhere: click (or arrow to) a row in any list, then Enter does
// what a double click does (Select Product puts it on the bill, lists open the bill or edit window).
// Works on the list last clicked; its row marked .sel wins (arrow keys move it), else the clicked row.
let enterBody = null;
let enterRow = null;
document.addEventListener("click", (e) => {
  const tr = e.target.closest?.("tbody tr");
  enterBody = tr ? tr.parentElement : null;
  enterRow = tr;
}, true);
window.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (!enterBody?.isConnected) return;
  const t = e.target;
  if (t?.closest?.("input,select,textarea,button,a[href],[contenteditable=true],summary")) return;
  const dlgs = [...document.querySelectorAll("dialog[open]")];
  const top = dlgs[dlgs.length - 1];
  if (top ? !top.contains(enterBody) : false) return;
  const row = enterBody.querySelector(":scope > tr.sel") || (enterRow?.isConnected && enterRow.parentElement === enterBody ? enterRow : null);
  if (!row) return;
  e.preventDefault();
  (row.cells[0] || row).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window }));
});

/** Version name with date and time (Bangkok, Buddhist year) like backup files: 2569-12-12-1123 (e0b832a) */
export function verName(sha, iso) {
  const short = sha && sha !== "unknown" ? String(sha).slice(0, 7) : "";
  if (!iso) return short || "ไม่ทราบ";
  const t = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  const name = `${t.getUTCFullYear() + 543}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}`;
  return short ? `${name} (${short})` : name;
}
