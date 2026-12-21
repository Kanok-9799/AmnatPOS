// "กำลังประมวลผล" sign: any request to the server that takes longer than 1 second shows a spinner at the top of
// the screen (and a progress cursor), so nobody thinks the program has hung. Past 5 seconds it also counts the seconds.
// Background checks (session, health, title bar info) never show it.
const QUIET = /\/api\/(health|pos\/info|realtime)/;
const DELAY = 1000;
let running = 0;
let since = 0;
let timer = 0;
let tick = 0;
let el = null;

const paint = () => {
  if (!el) {
    el = document.createElement("div");
    el.id = "busy";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  const s = Math.floor((Date.now() - since) / 1000);
  el.innerHTML = `<span class="spin"></span> กำลังประมวลผล${s >= 5 ? ` ${s} วินาที กรุณารอสักครู่` : "..."}`;
  el.hidden = false;
  document.documentElement.classList.add("busy");
};
const hide = () => {
  clearTimeout(timer);
  clearInterval(tick);
  timer = tick = 0;
  if (el) el.hidden = true;
  document.documentElement.classList.remove("busy");
};

export function busyStart() {
  if (running++ === 0) {
    since = Date.now();
    timer = setTimeout(() => {
      paint();
      tick = setInterval(paint, 1000);
    }, DELAY);
  }
}
export function busyEnd() {
  running = Math.max(0, running - 1);
  if (!running) hide();
}
/** Show the sign while a long job in the page itself runs (wrap the promise). */
export async function busy(promise) {
  busyStart();
  try {
    return await promise;
  } finally {
    busyEnd();
  }
}

// every fetch of the page goes through here
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input?.url || "";
  if (QUIET.test(url)) return realFetch(input, init);
  busyStart();
  return realFetch(input, init).finally(busyEnd);
};
