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

// File > เปลี่ยนสาขา: the branch this person is working in now, kept per user on this computer.
// Managers/admins may pick any branch; staff with can_cross_shop may pick their own or a VAT-registered shop
// (to sell in its name). Everything else falls back to the user's own branch.
const workKey = () => "amnatpos.workBranch." + (auth.user?.id || "");
export async function switchableBranches() {
  const list = await branches();
  const home = await homeBranch();
  if (auth.isManager) return list;
  if (auth.user?.can_cross_shop) return list.filter((b) => b.id === home?.id || b.vat_registered);
  return home ? [home] : [];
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

// The branch pages start on: the switched branch for managers, the own branch for staff
// (staff may only sell in another shop's name; stock and the rest stay their own).
export async function myBranch() {
  return auth.isManager ? workBranch() : homeBranch();
}

export const branchName = (list, id) => list.find((b) => b.id === id)?.name || "";

// <select> of branches. It always starts on the branch the person works in (their own, or the one picked in
// File > เปลี่ยนสาขา); never on "every branch". withAll adds "ทุกสาขา" (value "") at the end of the list,
// only for managers/admins, who must pick it on purpose. Staff only get their own branch unless any=true.
export async function branchSelect(label, name, value, { withAll = false, any = false, attrs = "" } = {}) {
  const list = await branches();
  const mine = await myBranch();
  const opts = auth.isManager || any ? list : list.filter((b) => b.id === mine?.id);
  const all = withAll && auth.isManager;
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
