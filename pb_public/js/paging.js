// Page through long lists (100 per page) with |< < page n / N > >| placed in a list caption.
// pagerHtml(id) goes in the caption; makePager(id, go, scrollEl) wires it; set(page, pages) repaints it.
// With scrollEl (the list's scrolling box), the mouse wheel turns the page too: keep scrolling down at the end of
// the list for the next page, up at the top for the page before.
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
 * Mouse wheel paging for a scrolling list box. Scrolling down into the end of the list does not turn the page: the
 * person stops, then turns the wheel again at the end (a pause of 0.3 s or more). So one long fast scroll never skips
 * pages. Going back lands at the end of the page before.
 */
export function wheelPaging(box, { page, pages, go }) {
  let last = 0; // time of the previous wheel event
  let atEdge = false; // the previous wheel event was already at this end
  let busy = false;
  box.addEventListener(
    "wheel",
    async (e) => {
      const now = Date.now();
      const gap = now - last;
      last = now;
      if (busy || !e.deltaY || pages() <= 1) return;
      const down = e.deltaY > 0;
      const edge = down ? box.scrollTop + box.clientHeight >= box.scrollHeight - 2 && page() < pages() : box.scrollTop <= 0 && page() > 1;
      if (!edge) {
        atEdge = false;
        return;
      }
      if (!atEdge || gap < 300) {
        atEdge = true; // reached the end: wait for the person to stop and turn the wheel again
        return;
      }
      atEdge = false;
      busy = true;
      try {
        await go(page() + (down ? 1 : -1));
        box.scrollTop = down ? 0 : box.scrollHeight;
      } finally {
        busy = false;
        last = Date.now();
      }
    },
    { passive: true }
  );
}
