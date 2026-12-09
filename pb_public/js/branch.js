// Branch helpers: the list of branches, the user's own branch, stock per branch.
import { auth, col, q } from "./api.js";
import { esc } from "./ui.js";

let cache = null;
export async function branches(refresh = false) {
  if (!cache || refresh) cache = (await col("branches").all({ sort: "code,created" })).filter((b) => b.active !== false);
  return cache;
}

// The user's own branch, or the first branch when the user has none.
export async function homeBranch() {
  const list = await branches();
  return list.find((b) => b.id === auth.user?.branch) || list[0] || null;
}

// Branches this person may log in to and work in (Data > Officer > สาขาที่ login ได้). Admins: all.
export async function allowedBranches() {
  const list = await branches();
  if (auth.isAdmin) return list;
  const ids = new Set([auth.user?.branch, ...(auth.user?.branches || [])].filter(Boolean));
  // a session from before Access Level: managers kept every branch
  if (!auth.user?.perms && auth.isManager) return list;
  const mine = list.filter((b) => ids.has(b.id));
  return mine.length ? mine : list.slice(0, 1);
}

// File > เปลี่ยนสาขา: the branch this person is working in now, kept per user on this computer.
// Anyone may pick a branch they may log in to; with the CrossShopSell right also a VAT-registered shop
// (to sell in its name). Everything else falls back to the user's own branch.
const workKey = () => "amnatpos.workBranch." + (auth.user?.id || "");
export async function switchableBranches() {
  const list = await branches();
  const allowed = await allowedBranches();
  if (!auth.can("CrossShopSell")) return allowed;
  const ids = new Set(allowed.map((b) => b.id));
  return list.filter((b) => ids.has(b.id) || b.vat_registered);
}
export async function workBranch() {
  const id = localStorage.getItem(workKey());
  if (id) {
    const b = (await switchableBranches()).find((x) => x.id === id);
    if (b) return b;
  }
  return homeBranch();
}
export function setWorkBranch(id) {
  if (id) localStorage.setItem(workKey(), id);
  else localStorage.removeItem(workKey());
}

// The branch pages start on: the switched branch when it is one the person may work in; otherwise
// their own (a shop picked only to sell in its name keeps stock and the rest on the own branch).
export async function myBranch() {
  const w = await workBranch();
  return (await allowedBranches()).some((b) => b.id === w?.id) ? w : homeBranch();
}

export const branchName = (list, id) => list.find((b) => b.id === id)?.name || "";

// <select> of branches. It always starts on the branch the person works in (their own, or the one picked in
// File > เปลี่ยนสาขา); never on "every branch". The list has the branches the person may work in; any=true
// lists every branch, or any="<right>" (e.g. "ViewOtherBranchStock") does so for people with that right.
// withAll="<right>" adds "ทุกสาขา" (value "") at the end, only for people with that right, who must pick it on purpose.
export async function branchSelect(label, name, value, { withAll = false, any = false, attrs = "" } = {}) {
  const list = await branches();
  const mine = await myBranch();
  const wide = any === true || (typeof any === "string" && auth.can(any));
  const opts = wide ? list : await allowedBranches();
  const all = withAll === true ? auth.isManager : !!withAll && auth.can(withAll);
  const v = value === undefined || (value === "" && !all) ? mine?.id || "" : value;
  return `<label>${esc(label)}<select name="${name}" ${attrs}>${opts
    .map((b) => `<option value="${b.id}" ${b.id === v ? "selected" : ""}>${esc(b.name)}</option>`)
    .join("")}${all ? `<option value="" ${v === "" ? "selected" : ""}>ทุกสาขา (รวมทุกสาขา)</option>` : ""}</select></label>`;
}

// { productId: { branchId: qty } } for the given products
export async function stockByBranch(productIds) {
  const out = {};
  for (let i = 0; i < productIds.length; i += 80) {
    const ids = productIds.slice(i, i + 80);
    if (!ids.length) break;
    const rows = await col("branch_stock").all({ filter: ids.map((id) => `product = ${q(id)}`).join(" || "), fields: "product,branch,qty" });
    for (const r of rows) (out[r.product] ||= {})[r.branch] = r.qty;
  }
  return out;
}

export async function branchQty(productId, branchId) {
  const r = await col("branch_stock").list({ filter: `product = ${q(productId)} && branch = ${q(branchId)}`, perPage: 1, fields: "qty" });
  return r.items[0]?.qty || 0;
}
