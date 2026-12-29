// Page through long lists (100 per page) with |< < page n / N > >| placed in a list caption.
// pagerHtml(id) goes in the caption; makePager(id, go, scrollEl) wires it; set(page, pages) repaints it.
// With scrollEl (the list's scrolling box), the mouse wheel turns the page too: keep turning the wheel down at the
// end of the list for the next page, up at the top for the page before.
export const pagerHtml = (id) =>
  `<span class="pager-in" id="${id}" hidden><button type="button" data-go="first" title="หน้าแรก">|◀</button><button type="button" data-go="prev" title="หน้าก่อน">◀</button> หน้า <input class="n" data-go="no" value="1"> / <b data-go="total">1</b> <button type="button" data-go="next" title="หน้าถัดไป">▶</button><button type="button" data-go="last" title="หน้าสุดท้าย">▶|</button></span>`;

export function makePager(id, go, scrollEl) {
  const el = document.getElementById(id);
  let page = 1;
  let pages = 1;
  const to = (n) => go(Math.max(1, Math.min(n, pages)));
  if (scrollEl) wheelPaging(scrollEl, { page: () => page, pages: () => pages, go: to });
  el.querySelector('[data-go="first"]').addEventListener("click", () => to(1));
  el.querySelector('[data-go="prev"]').addEventListener("click", () => to(page - 1));
  el.querySelector('[data-go="next"]').addEventListener("click", () => to(page + 1));
  el.querySelector('[data-go="last"]').addEventListener("click", () => to(pages));
  el.querySelector('[data-go="no"]').addEventListener("change", (e) => to(Number(e.target.value) || 1));
  return {
    set(p, n) {
      page = p;
      pages = Math.max(1, n || 1);
      el.hidden = pages <= 1;
      el.querySelector('[data-go="no"]').value = page;
      el.querySelector('[data-go="total"]').textContent = pages.toLocaleString("th-TH");
    },
  };
}

/**
 * Mouse wheel paging for a scrolling list box. At the end of the list, keep turning the wheel: after about three
 * more notches the next page opens at its top (at the top, turning up opens the page before at its end). A short
 * hint shows how it goes. quick: for short lists (10 rows) that have nothing to scroll: one notch turns the page.
 * extra: other elements (the pager bar) where the wheel turns the page too. After a page turn the wheel rests for 0.8 s, so one long fast scroll does not race through pages.
 */
export function wheelPaging(box, opts) {
  const step = wheelStepper(opts);
  for (const el of [box, ...(opts.extra || [])]) {
    el.addEventListener("wheel", (e) => step(e, box), { passive: true });
    touchPaging(el, () => ({ ...opts, box }));
  }
}

/**
 * The same with a finger (phone, tablet): at the end of the list, drag up and let go to open the next page; at the
 * top, drag down for the page before. In the middle of a list the finger scrolls it as usual, and dragging on past
 * its end turns the page too. Sideways always scrolls.
 * get(e) gives { box, page, pages, go, quick } for the touched list, or null.
 */
function touchPaging(el, get) {
  let t = null;
  const hint = makeHint();
  el.addEventListener("touchstart", (e) => {
    const o = e.touches.length === 1 ? get(e) : null;
    if (!o || o.pages() <= 1) return (t = null);
    const { box } = o;
    t = { o, x: e.touches[0].clientX, y: e.touches[0].clientY, dir: 0, from: null, ready: false };
    t.edge = (dir) => (dir > 0 ? box.scrollTop + box.clientHeight >= box.scrollHeight - 2 : box.scrollTop <= 1);
  }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (!t) return;
    if (e.touches.length !== 1) return (t = null);
    const y = e.touches[0].clientY;
    if (!t.dir) {
      const dx = e.touches[0].clientX - t.x;
      const dy = y - t.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      const dir = dy < 0 ? 1 : -1;
      if (Math.abs(dx) > Math.abs(dy) || (dir > 0 ? t.o.page() >= t.o.pages() : t.o.page() <= 1)) return (t = null);
      t.dir = dir;
      if (t.edge(dir)) t.from = t.y;
      t.held = t.from !== null; // nothing to scroll: this drag is ours
    }
    if (t.held && e.cancelable) e.preventDefault(); // no pull-to-refresh while turning a page
    if (!t.edge(t.dir)) t.from = null;
    else if (t.from === null) t.from = y; // the list just reached its end: count from here
    t.ready = t.from !== null && (t.from - y) * t.dir >= (t.o.quick ? 40 : 80);
    if (t.from === null) return;
    const to = t.o.page() + t.dir;
    hint(t.o.box, t.ready ? `ปล่อยนิ้วเพื่อไปหน้า ${to}` : `ลากต่อเพื่อไปหน้า ${to}`);
  }, { passive: false });
  el.addEventListener("touchend", async () => {
    const g = t;
    t = null;
    if (!g?.ready) return;
    const to = g.o.page() + g.dir;
    hint(g.o.box, `หน้า ${to}`);
    await g.o.go(to);
    g.o.box.scrollTop = g.dir > 0 ? 0 : g.o.box.scrollHeight;
  });
  el.addEventListener("touchcancel", () => (t = null));
}

// a short note over the bottom of a list, gone after 0.9 s
function makeHint() {
  let hint = null;
  let hintTimer = 0;
  return (box, text) => {
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "wheelhint";
    }
    // inside an open dialog, or the dialog covers it
    const home = box.closest("dialog[open]") || document.body;
    if (hint.parentElement !== home) home.appendChild(hint);
    const r = box === document.scrollingElement ? { left: 0, width: innerWidth, bottom: innerHeight } : box.getBoundingClientRect();
    hint.textContent = text;
    hint.style.left = `${r.left + r.width / 2}px`;
    hint.style.top = `${Math.min(r.bottom, innerHeight) - 34}px`;
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hint.hidden = true), 900);
  };
}

function wheelStepper({ page, pages, go, quick = false }) {
  // wheel distance past the end: three notches of about 100, quick: one. A zoomed or scaled screen reports smaller notches
  const need = () => (quick ? 50 : 250) / Math.max(1, devicePixelRatio || 1);
  const REST = quick ? 250 : 800;
  let push = 0;
  let restUntil = 0;
  let busy = false;
  const showHint = makeHint();
  return async (e, box) => {
    if (busy || !e.deltaY || pages() <= 1 || Date.now() < restUntil) return;
    const down = e.deltaY > 0;
    const edge = down ? box.scrollTop + box.clientHeight >= box.scrollHeight - 2 && page() < pages() : box.scrollTop <= 0 && page() > 1;
    if (!edge || (push && Math.sign(push) !== Math.sign(e.deltaY))) {
      push = 0;
      if (!edge) return;
    }
    // a mouse notch is about 100; a touchpad sends many small steps
    push += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    const to = page() + (down ? 1 : -1);
    const NEED = need();
    if (Math.abs(push) < NEED) {
      const dots = Math.max(1, Math.round((Math.abs(push) / NEED) * 3));
      showHint(box, `${down ? "เลื่อนต่อ" : "เลื่อนขึ้นต่อ"} เพื่อไปหน้า ${to} ${"●".repeat(dots)}${"○".repeat(3 - dots)}`);
      return;
    }
    push = 0;
    busy = true;
    showHint(box, `หน้า ${to}`);
    try {
      await go(to);
      box.scrollTop = down ? 0 : box.scrollHeight;
    } finally {
      busy = false;
      restUntil = Date.now() + REST;
    }
  };
}

// ---- the same for the older lists that draw ui.js pager() under the table (sales, purchases, stock, loans...) ----
// The newest pager on the screen is the active one; the wheel works in whatever box scrolls that list.
let active = null; // { el, page, pages, go }
let globalStep = null;
const scrollBoxOf = (t) => {
  for (let n = t instanceof Element ? t : null; n && n !== document.body; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return document.scrollingElement;
};
export function wheelForPager(el, page, pages, go) {
  active = { el, page, pages, go };
  if (globalStep) return;
  globalStep = wheelStepper({ page: () => active.page, pages: () => active.pages, go: (n) => active.go(n) });
  document.addEventListener(
    "wheel",
    (e) => {
      if (!active?.el.isConnected || document.querySelector("dialog[open]")) return;
      const box = scrollBoxOf(e.target);
      const list = active.el.parentElement;
      if (box !== document.scrollingElement && !box.contains(list) && !list.contains(box)) return;
      globalStep(e, box);
    },
    { passive: true }
  );
  touchPaging(document, (e) => {
    if (!active?.el.isConnected || document.querySelector("dialog[open]")) return null;
    const box = scrollBoxOf(e.target);
    const list = active.el.parentElement;
    if (box !== document.scrollingElement && !box.contains(list) && !list.contains(box)) return null;
    return { ...active, box, page: () => active.page, pages: () => active.pages, go: (n) => active.go(n) };
  });
}

/**
 * Click a column head to sort the whole list (on the server, not just the page on screen): first click A→Z / small→big,
 * second click Z→A / big→small. fields() gives the PocketBase field for each column (null: not sortable).
 * onSort(sort) reloads page 1 with the new sort string; call mark() after each repaint to show ▲ / ▼.
 */
export function sortableHeads(grid, fields, onSort) {
  const st = { f: "", desc: false };
  grid.dataset.ssort = "1"; // the server sorts this list: ui.js leaves its heads alone
  grid.addEventListener("click", (e) => {
    const th = e.target.closest("thead th");
    if (!th) return;
    const f = fields()[[...th.parentElement.children].indexOf(th)];
    if (!f) return;
    if (e.ctrlKey || e.metaKey) { // Ctrl + click: cancel the sort (SabuySoft)
      if (!st.f) return;
      st.f = "";
      return onSort("");
    }
    st.desc = st.f === f ? !st.desc : false;
    st.f = f;
    onSort(api.sort());
  });
  const api = {
    sort: () => (st.f ? `${st.desc ? "-" : ""}${st.f},id` : ""),
    mark() {
      const fs = fields();
      grid.querySelectorAll("thead th").forEach((th, i) => {
        th.classList.toggle("sortable", !!fs[i]);
        th.classList.toggle("asc", !!fs[i] && fs[i] === st.f && !st.desc);
        th.classList.toggle("desc", !!fs[i] && fs[i] === st.f && st.desc);
        if (fs[i]) th.title = "กดเพื่อเรียง น้อยไปมาก / มากไปน้อย · Ctrl + กด = ยกเลิกการเรียง";
      });
    },
  };
  return api;
}
