// Page through long lists (100 per page) with |< < page n / N > >| placed in a list caption.
// pagerHtml(id) goes in the caption; makePager(id, go) wires it; set(page, pages) repaints it.
export const pagerHtml = (id) =>
  `<span class="pager-in" id="${id}" hidden><button type="button" data-go="first" title="หน้าแรก">|◀</button><button type="button" data-go="prev" title="หน้าก่อน">◀</button> หน้า <input class="n" data-go="no" value="1"> / <b data-go="total">1</b> <button type="button" data-go="next" title="หน้าถัดไป">▶</button><button type="button" data-go="last" title="หน้าสุดท้าย">▶|</button></span>`;

export function makePager(id, go) {
  const el = document.getElementById(id);
  let page = 1;
  let pages = 1;
  const to = (n) => go(Math.max(1, Math.min(n, pages)));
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
