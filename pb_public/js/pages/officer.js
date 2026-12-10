// Data > Officer (พนักงาน), laid out like SabuySoft's Officer window: officer list, the branches each may log in to,
// Add / Edit / Cancel, Access Level (เมนูที่ใช้งานได้), Set User Name Password. AmnatPOS adds: approving staff who
// signed up themselves (or with Google), and the user level (พนักงานขาย / ผู้จัดการ / ผู้ดูแลระบบ) that sets the starting rights.
import { api, auth, col, q } from "../api.js";
import { $, $$, esc, fm, thDate, dialog, toast, confirmBox } from "../ui.js";
import { branches } from "../branch.js";
import { pagerHtml, makePager, sortableHeads } from "../paging.js";

// status light: green = in use, yellow = waiting for approval, grey = not used any more
const dot = (k) => `<i class="odot ${k}"></i>`;
const light = (u) => (u.pending ? dot("wait") : u.active ? dot("on") : dot("off"));

const STATUS = [["1", "ดูเฉพาะที่ใช้อยู่"], ["0", "ดูเฉพาะที่ยกเลิก"], ["p", "รออนุมัติ (สมัครเอง)"], ["", "ดูทั้งหมด"]];
const ROLES = [["cashier", "พนักงานขาย"], ["manager", "ผู้จัดการ"], ["admin", "ผู้ดูแลระบบ"]];
const SEX = { male: "ชาย", female: "หญิง" };
const NOPERM = "ไม่มีสิทธิ์ (ตั้งที่ Data > Officer > Access Level)";
const head = (h) => (h[0] === "#" ? `<th class="n">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`);
const roleName = (r) => (ROLES.find((x) => x[0] === r) || ["", r || ""])[1];
const opt = (pairs, v) => pairs.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("");
const picUrl = (u, thumb = "0x300") => (u?.picture ? `/api/files/users/${u.id}/${encodeURIComponent(u.picture)}${thumb ? `?thumb=${thumb}` : ""}` : "");
const PER = 100;

export async function render(app) {
  if (!auth.can("Officer")) return (app.innerHTML = `<p>${NOPERM}</p>`);
  app.className = "full";
  const blist = await branches(true).catch(() => []);
  app.innerHTML = `<div class="ssp steel officer">
    <div class="sfilter">
      <label class="w3">Officer Name (ชื่อพนักงาน)<input id="f_name" autofocus></label>
      <label class="w3">Status<select id="f_status">${opt(STATUS, "1")}</select></label>
    </div>
    <div class="obody">
      <div class="ocol">
        <div class="cap"><span>Officer Detail (รายการพนักงาน) <span class="olegend">${dot("on")} ใช้งาน ${dot("wait")} รออนุมัติ ${dot("off")} ยกเลิก</span></span>${pagerHtml("opager")}<span id="cnt">0 รายการ</span></div>
        <div class="grid" id="grid"></div>
      </div>
      <div class="ocol">
        <div class="cap"><span>Branch (สาขาที่ login ได้)</span><span id="bcnt">0 รายการ</span></div>
        <div class="grid" id="bgrid"></div>
      </div>
    </div>
    <div class="btnrow">
      <button type="button" id="b_add" class="ic greenbtn"><i class="g">✚</i>Add (เพิ่ม)</button>
      <button type="button" id="b_edit" class="ic greenbtn"><i>✎</i>Edit (แก้ไข)</button>
      <button type="button" id="b_cancel" class="ic greenbtn"><i class="r">✖</i>Cancel (ยกเลิก)</button>
      <button type="button" id="b_access" class="ic violet">Access Level (เมนูที่ใช้งานได้)</button>
      <button type="button" id="b_pw" class="ic violet">Set User Name Password (ตั้งรหัสผ่าน)</button>
      ${auth.isAdmin ? '<button type="button" id="b_unpw" class="ic violet" title="พนักงานที่นำเข้าจาก SabuySoft และยังไม่เคยตั้งรหัสเอง: ตั้งรหัสผ่านให้เท่ากับชื่อผู้ใช้ เข้าระบบแบบโปรแกรมเดิม">รหัสผ่าน = ชื่อผู้ใช้ (พนักงานเก่า)</button>' : ""}
      <span class="sp"></span>
      <button type="button" id="b_search" class="ic plain">🔍 Search (ค้นหา)</button>
    </div>
    <div class="obottom">
      <div class="pic" id="pic"></div>
      <div class="ocmds">
        <button type="button" id="b_limit" class="ic pinkbtn" title="เฟส 2: จำกัดจำนวนวันย้อนหลังที่พนักงานค้นหาเอกสารได้">Set Limit Search (ตั้งค่าการจำกัดการค้นหา)</button>
        <p id="pendnote" class="pendnote" hidden></p>
        <button type="button" id="b_close" class="cancelbtn">⏻ Close</button>
      </div>
    </div>
  </div>`;

  let items = [];
  let sel = -1;
  let page = 1;
  let pages = 1;
  // a click on a column head sorts the whole list on the server (all pages)
  const SORTF = ["pending", "legacy_no", "code", "barcode", "sex", "name", "position", "people_id", "salary", "tel", "mobile", "address", "picture", "active", "username", "email", "role", null, "created"];
  let sortBy = "";
  const sorter = sortableHeads($("#grid"), () => SORTF, (s2) => { sortBy = s2; search(); });
  const cur = () => items[sel] || null;
  const pg = makePager("opager", (p) => { page = p; return search(false); }, $("#grid"));

  const paintBranches = () => {
    const u = cur();
    const ids = u ? (u.role === "admin" ? blist.map((b) => b.id) : [...new Set([u.branch, ...(u.branches || [])].filter(Boolean))]) : [];
    const rows = blist.filter((b) => ids.includes(b.id));
    $("#bgrid").innerHTML = `<table class="narrow"><thead><tr>${["ID", "Branch Name (ชื่อสาขา)"].map(head).join("")}</tr></thead><tbody>${rows
      .map((b) => `<tr><td class="n">${esc(b.code || "")}</td><td class="nm">${esc(b.name)}${b.id === u.branch ? ' <span class="tag">ประจำ</span>' : ""}</td></tr>`)
      .join("")}</tbody></table>`;
    $("#bcnt").textContent = `${rows.length} รายการ`;
    const img = picUrl(u);
    $("#pic").innerHTML = img ? `<img src="${img}" alt="">` : "";
  };
  const paint = () => {
    const H = ["●", "ID", "รหัสพนักงาน", "Barcode", "เพศ", "ชื่อพนักงาน", "ตำแหน่ง", "เลขบัตรประชาชน", "#เงินเดือน", "เบอร์โทรศัพท์", "เบอร์มือถือ", "ที่อยู่", "ชื่อรูป", "Status", "ชื่อผู้ใช้ (login)", "อีเมล", "ระดับผู้ใช้", "Create Officer", "Create Time"];
    $("#grid").innerHTML = `<table><thead><tr>${H.map(head).join("")}</tr></thead><tbody>${items
      .map(
        (u, i) => `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${u.active && !u.pending ? "" : "void"}"><td class="c">${light(u)}</td><td class="n">${u.legacy_no || ""}</td><td>${esc(u.code || "")}</td><td>${esc(u.barcode || "")}</td><td class="c">${esc(SEX[u.sex] || "")}</td><td class="nm">${esc(u.name || "")}</td><td>${esc(u.position || "")}</td><td>${esc(u.people_id || "")}</td><td class="n">${fm(u.salary || 0)}</td><td>${esc(u.tel || "")}</td><td>${esc(u.mobile || "")}</td><td class="addr">${esc(u.address || "")}</td><td>${esc(u.picture || "")}</td><td>${u.pending ? '<span class="tag void">รออนุมัติ</span>' : u.active ? "" : "ยกเลิก"}</td><td>${esc(u.username || "")}${u.must_change_pw ? ' <span class="tag">ยังไม่ได้ตั้งรหัสเอง</span>' : ""}</td><td>${esc(u.email || "")}</td><td>${esc(roleName(u.role))}</td><td>${esc(u.created_by_name || "")}</td><td>${thDate(u.created, false)}</td></tr>`
      )
      .join("")}</tbody></table>`;
    sorter.mark();
    paintBranches();
  };
  const search = async (reset = true) => {
    if (reset) page = 1;
    const parts = [];
    $("#f_name").value.trim().split(/\s+/).filter(Boolean).forEach((w) => parts.push(`(name ~ ${q(w)} || code ~ ${q(w)} || username ~ ${q(w)})`));
    const st = $("#f_status").value;
    if (st === "1") parts.push("active = true && pending != true");
    if (st === "0") parts.push("active = false && pending != true");
    if (st === "p") parts.push("pending = true");
    const r = await col("users").list({ filter: parts.join(" && "), sort: sortBy || "-pending,legacy_no,code,name", page, perPage: PER });
    const keep = cur()?.id; // stay on the same officer after a save
    items = r.items;
    pages = r.totalPages || 1;
    pg.set(page, pages);
    sel = items.findIndex((x) => x.id === keep);
    if (sel < 0) sel = items.length ? 0 : -1;
    $("#cnt").textContent = `${r.totalItems.toLocaleString("th-TH")} รายการ`;
    paint();
  };
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = +tr.dataset.i;
    $$("#grid tr.sel").forEach((x) => x.classList.remove("sel"));
    tr.classList.add("sel");
    paintBranches();
  });
  $("#grid").addEventListener("dblclick", (e) => e.target.closest("tr[data-i]") && edit(cur()));
  $("#f_name").addEventListener("keydown", (e) => e.key === "Enter" && search());
  $("#f_status").addEventListener("change", () => search());
  $("#b_search").addEventListener("click", () => search());
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  $("#b_limit").addEventListener("click", () => toast("Set Limit Search จะเปิดใช้ในเฟส 2"));

  const need = () => cur() || (toast("เลือกพนักงานก่อน", "err"), null);
  const edit = async (u) => {
    if (u ? !auth.can("EditCancelOfficer") : !auth.can("AddOfficer")) return toast(NOPERM, "err");
    if (u && u.role === "admin" && !auth.isAdmin) return toast("แก้ไขผู้ดูแลระบบได้เฉพาะผู้ดูแลระบบ", "err");
    if (await officerDialog(u, blist)) search(false);
  };
  $("#b_add").addEventListener("click", () => edit(null));
  $("#b_edit").addEventListener("click", () => { const u = need(); if (u) edit(u); });
  $("#b_cancel").addEventListener("click", async () => {
    const u = need();
    if (!u) return;
    if (!auth.can("EditCancelOfficer")) return toast(NOPERM, "err");
    if (u.id === auth.user.id) return toast("ยกเลิกตัวเองไม่ได้", "err");
    try {
      if (u.pending) {
        if (!(await confirmBox(`ปฏิเสธคำขอของ ${u.name}? (ลบคำขอ เรียกคืนไม่ได้)`, "ปฏิเสธ (ลบคำขอ)"))) return;
        await col("users").remove(u.id);
        toast("ลบคำขอแล้ว");
      } else if (u.active) {
        if (!(await confirmBox(`ยกเลิกพนักงาน ${u.name}? (เข้าระบบไม่ได้อีก ประวัติยังอยู่ เปิดใช้คืนได้ที่ Edit)`, "ยกเลิกพนักงาน"))) return;
        await col("users").update(u.id, { active: false });
        toast("ยกเลิกแล้ว");
      } else {
        if (!(await confirmBox(`เปิดใช้ ${u.name} อีกครั้ง?`, "เปิดใช้"))) return;
        await col("users").update(u.id, { active: true });
        toast("เปิดใช้แล้ว");
      }
      search(false);
    } catch (err) {
      toast(err.message, "err");
    }
  });
  $("#b_access").addEventListener("click", async () => {
    const u = need();
    if (!u) return;
    if (!auth.can("ManageAccessLevel")) return toast(NOPERM, "err");
    if (u.role === "admin") return toast("ผู้ดูแลระบบ (admin) ใช้ได้ทุกเมนูเสมอ");
    if (await accessLevel(u)) search(false);
  });
  $("#b_unpw")?.addEventListener("click", async () => {
    try {
      const r = await api("/pos/officers/username-passwords", { method: "POST", body: {} });
      if (!r.count) return toast("ไม่มีพนักงานที่ยังใช้รหัสสุ่มอยู่ (ทุกคนตั้งรหัสเองแล้ว)");
      if (!(await confirmBox(`ตั้งรหัสผ่าน = ชื่อผู้ใช้ ให้พนักงาน ${r.count} คนที่ยังไม่เคยตั้งรหัสเอง?\n${r.names.join(", ")}\n(ไม่แตะ admin และคนที่ตั้งรหัสเองแล้ว)`, "ตั้งรหัส"))) return;
      await api("/pos/officers/username-passwords", { method: "POST", body: { apply: true } });
      toast(`ตั้งรหัสผ่าน = ชื่อผู้ใช้ ให้ ${r.count} คนแล้ว`, "ok");
      search(false);
    } catch (err) { toast(err.message, "err"); }
  });
  $("#b_pw").addEventListener("click", async () => {
    const u = need();
    if (!u) return;
    if (!auth.can("ManageUserNamePassword")) return toast(NOPERM, "err");
    if (u.role === "admin" && !auth.isAdmin && u.id !== auth.user.id) return toast("ตั้งรหัสผ่านผู้ดูแลระบบได้เฉพาะผู้ดูแลระบบ", "err");
    if (await passwordDialog(u)) search(false);
  });

  // new staff waiting: say so, and show them first
  try {
    const w = await col("users").list({ filter: "pending = true", perPage: 1 });
    if (w.totalItems) {
      $("#pendnote").hidden = false;
      $("#pendnote").innerHTML = `มีพนักงานใหม่รออนุมัติ <b>${w.totalItems}</b> คน: เลือก Status "รออนุมัติ" แล้วกด Edit เพื่อตรวจและอนุมัติ`;
    }
  } catch {}
  await search();
}

// ---------- Add / Edit Officer (แก้ไขรายการพนักงาน) ----------
async function officerDialog(u, blist) {
  const isNew = !u;
  const pending = !!u?.pending;
  u = u || { role: "cashier", active: true, branch: auth.user.branch, branches: [], sex: "male" };
  // a new officer shows the ID it will get (SabuySoft shows the next number)
  const nextNo = isNew ? ((await col("users").first("legacy_no > 0", { sort: "-legacy_no", fields: "legacy_no" }).catch(() => null))?.legacy_no || 0) + 1 : 0;
  const home = u.branch || blist[0]?.id || "";
  const login = new Set([home, ...(u.branches || [])].filter(Boolean));
  const roles = auth.isAdmin ? ROLES : ROLES.filter((r) => r[0] !== "admin");
  const canCred = isNew || auth.can("ManageUserNamePassword");
  const f = (label, name, v, attrs = "") => `<label class="ofl"><span>${label}</span><input name="${name}" value="${esc(v ?? "")}" ${attrs}></label>`;
  const body = `<div class="offdlg">
    <div class="tabs"><button type="button" class="on" data-t="a">Officer Data</button><button type="button" data-t="b">Web Application (เข้าระบบ)</button></div>
    <div class="tpane" data-p="a">
      <div class="ofleft">
        <div class="ofl"><span>Officer ID (ID พนักงาน)</span><output class="ro n">${esc(u.legacy_no || nextNo || "")}</output></div>
        ${f('<b class="req">* Name (ชื่อพนักงาน)</b>', "name", u.name, "required autofocus")}
        <div class="ofrow">${f("Officer Code (รหัสพนักงาน)", "code", u.code, 'maxlength="20"')}<label class="chk"><input type="checkbox" id="autocode"> Auto Generate Code</label></div>
        ${f("BarCode", "barcode", u.barcode, 'maxlength="40"')}
        <label class="ofl"><span>Sex (เพศ)</span><select name="sex">${opt([["male", "ชาย"], ["female", "หญิง"], ["", "-"]], u.sex || "")}</select></label>
        <label class="ofl"><span>Address (ที่อยู่)</span><textarea name="address" rows="2">${esc(u.address || "")}</textarea></label>
        <div class="ofrow"><button type="button" id="picbtn" class="picname">Picture Name (ไฟล์รูปภาพ)</button><input type="file" id="picfile" accept="image/*" hidden><span id="picnm" class="mut">${esc(u.picture || "")}</span></div>
        <div class="ofrow2"><div>
          ${f("Tel (เบอร์โทรศัพท์)", "tel", u.tel)}
          ${f("Mobile (เบอร์โทรศัพท์มือถือ)", "mobile", u.mobile)}
          ${f("People ID (เลขบัตรประชาชน)", "people_id", u.people_id, 'maxlength="13" inputmode="numeric"')}
          ${f("Position (ตำแหน่ง)", "position", u.position)}
          ${f("Salary (เงินเดือน)", "salary", u.salary || 0, 'type="number" step="any" min="0" class="n"')}
        </div><div class="pic" id="dpic">${picUrl(u) ? `<img src="${picUrl(u)}" alt="">` : ""}</div></div>
        <label class="ofl"><span>Status (สถานะ)</span><label class="chk"><input type="checkbox" name="_notuse" ${u.active || pending || isNew ? "" : "checked"}> Not use (ไม่ใช้แล้ว)</label></label>
      </div>
      <div class="ofright">
        <div class="cap"><span>Branch (สาขา)</span><span>${blist.length} รายการ</span></div>
        <div class="grid"><table class="narrow"><thead><tr><th>Login</th><th>ประจำ</th><th>ID</th><th>Branch Name (ชื่อสาขา)</th></tr></thead><tbody>${blist
          .map((b) => `<tr><td class="c"><input type="checkbox" class="blogin" value="${b.id}" ${login.has(b.id) ? "checked" : ""}></td><td class="c"><input type="radio" name="_home" value="${b.id}" ${b.id === home ? "checked" : ""} title="สาขาประจำ: หน้าต่าง ๆ เปิดที่สาขานี้ก่อน"></td><td class="n">${esc(b.code || "")}</td><td>${esc(b.name)}</td></tr>`)
          .join("")}</tbody></table></div>
        <div class="ofrow"><button type="button" id="buncheck" class="ic violet">Uncheck All</button><button type="button" id="bcheck" class="ic violet">Check All</button></div>
      </div>
    </div>
    <div class="tpane" data-p="b" hidden>
      ${pending ? '<p class="pendbox">พนักงานคนนี้ลงทะเบียนเอง (หรือเข้าด้วย Google ครั้งแรก) ตรวจว่าเป็นพนักงานจริง เลือกระดับผู้ใช้และสาขา แล้วกด "อนุมัติ" ถ้าไม่ใช่ ให้ปิดหน้าต่างแล้วกด Cancel (ยกเลิก) เพื่อลบคำขอ</p>' : ""}
      ${f("ชื่อผู้ใช้ (เข้าระบบ เช่น a0026)", "username", u.username, `pattern="[A-Za-z0-9._\\-]*" maxlength="40" ${canCred ? "" : "readonly class=\"ro\""}`)}
      ${f("อีเมล (เข้าระบบด้วยอีเมลหรือ Google ได้)", "email", u.email, `type="email" ${canCred ? "" : "readonly class=\"ro\""}`)}
      ${isNew ? f("รหัสผ่าน (อย่างน้อย 8 ตัว)", "password", "", 'type="password" minlength="8" required autocomplete="new-password"') : '<p class="mut">เปลี่ยนชื่อผู้ใช้หรือรหัสผ่านที่ปุ่ม Set User Name Password (ตั้งรหัสผ่าน)</p>'}
      <label class="ofl"><span>ระดับผู้ใช้</span><select name="role" ${u.id === auth.user.id ? "disabled" : ""}>${opt(roles, u.role)}</select></label>
      <p class="mut">ระดับผู้ใช้ใช้ตั้งสิทธิ์เริ่มต้น เปลี่ยนระดับแล้วสิทธิ์จะเปลี่ยนเป็นของระดับนั้น ปรับทีละเมนูได้ที่ปุ่ม Access Level</p>
    </div>
  </div>`;
  let picFile = null;
  const ok = await dialog({
    title: isNew ? "เพิ่มรายการพนักงาน ( Add new Officer )" : pending ? `อนุมัติพนักงานใหม่ ( Approve Officer ): ${u.name}` : "แก้ไขรายการพนักงาน ( Edit Officer )",
    wide: true,
    body,
    buttons: [{ label: pending ? "✔ อนุมัติ (Approve)" : isNew ? "✔ OK (เพิ่ม)" : "✔ OK (แก้ไข)", value: true, cls: "p okbtn", submit: true }, { label: "✖ Cancel", value: null, cls: "cxbtn" }],
    onOpen(dlg) {
      dlg.classList.add("offwin");
      $$(".tabs button", dlg).forEach((b) => b.addEventListener("click", () => {
        $$(".tabs button", dlg).forEach((x) => x.classList.toggle("on", x === b));
        $$(".tpane", dlg).forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
      }));
      if (pending) $('.tabs [data-t="b"]', dlg).click();
      $("#bcheck", dlg).addEventListener("click", () => $$(".blogin", dlg).forEach((c) => (c.checked = true)));
      $("#buncheck", dlg).addEventListener("click", () => $$(".blogin", dlg).forEach((c) => (c.checked = c.value === $('[name="_home"]:checked', dlg)?.value)));
      $$('[name="_home"]', dlg).forEach((r) => r.addEventListener("change", () => { const c = $(`.blogin[value="${r.value}"]`, dlg); if (c) c.checked = true; }));
      $("#autocode", dlg).addEventListener("change", async (e) => {
        if (!e.target.checked) return;
        const last = await col("users").first("code ~ 'A0'", { sort: "-code", fields: "code" }).catch(() => null);
        const n = (parseInt(String(last?.code || "A0000").replace(/\D/g, ""), 10) || 0) + 1;
        $('[name="code"]', dlg).value = "A" + String(n).padStart(4, "0");
      });
      $("#picbtn", dlg).addEventListener("click", () => $("#picfile", dlg).click());
      $("#picfile", dlg).addEventListener("change", (e) => {
        picFile = e.target.files[0] || null;
        if (!picFile) return;
        $("#picnm", dlg).textContent = picFile.name;
        $("#dpic", dlg).innerHTML = `<img src="${URL.createObjectURL(picFile)}" alt="">`;
      });
    },
    async onSubmit(dlg) {
      const v = (n) => $(`[name="${n}"]`, dlg)?.value?.trim() ?? "";
      const homeId = $('[name="_home"]:checked', dlg)?.value || home;
      const d = {
        name: v("name"), code: v("code"), barcode: v("barcode"), sex: v("sex"), address: v("address"), tel: v("tel"), mobile: v("mobile"),
        people_id: v("people_id"), position: v("position"), salary: Number(v("salary")) || 0,
        branch: homeId, branches: $$(".blogin:checked", dlg).map((c) => c.value).filter((id) => id !== homeId),
      };
      if (u.id !== auth.user.id) d.role = v("role") || "cashier";
      if (pending) Object.assign(d, { pending: false, active: true });
      else if (u.id !== auth.user.id) d.active = !$('[name="_notuse"]', dlg).checked;
      if (canCred) {
        d.username = v("username");
        d.email = v("email");
        if (!d.username && !d.email) { toast("ใส่ชื่อผู้ใช้หรืออีเมลอย่างน้อยหนึ่งอย่าง (แท็บ Web Application)", "err"); return false; }
        if (d.email) d.emailVisibility = true;
      }
      if (isNew) Object.assign(d, { password: v("password"), passwordConfirm: v("password"), must_change_pw: true });
      const rec = isNew ? await col("users").create(d) : await col("users").update(u.id, d);
      if (picFile) await uploadPicture(rec.id, picFile);
      toast(pending ? "อนุมัติแล้ว" : "บันทึกแล้ว");
      return true;
    },
  });
  return !!ok;
}

async function uploadPicture(id, file) {
  const { shrink } = await import("../product-image.js");
  const fd = new FormData();
  fd.append("picture", await shrink(file));
  const res = await fetch(`/api/collections/users/records/${id}`, { method: "PATCH", headers: { Authorization: auth.token }, body: fd });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "อัปโหลดรูปไม่สำเร็จ");
}

// ---------- Set User Name Password (ตั้งรหัสผ่าน) ----------
async function passwordDialog(u) {
  const ok = await dialog({
    title: `Set User Name Password (ตั้งรหัสผ่าน): ${u.name}`,
    body: `<div class="g2"><label>ชื่อผู้ใช้ (เข้าระบบ)<input name="username" value="${esc(u.username || "")}" pattern="[A-Za-z0-9._\\-]*" maxlength="40"></label>
      <label>อีเมล (เข้าระบบได้เหมือนกัน)<input name="email" type="email" value="${esc(u.email || "")}"></label></div>
      <div class="g2"><label>รหัสผ่านใหม่ (อย่างน้อย 4 ตัว, เว้นว่าง = ไม่เปลี่ยน)<input name="password" type="password" minlength="4" autocomplete="new-password"></label>
      <label>ยืนยันรหัสผ่านใหม่<input name="passwordConfirm" type="password" minlength="4" autocomplete="new-password"></label></div>
      <p><label class="chk"><input type="checkbox" name="must_change_pw" ${u.must_change_pw ? "checked" : ""}> ให้พนักงานตั้งรหัสผ่านใหม่เองตอนเข้าระบบครั้งถัดไป</label></p>
      <p class="mut">ตั้งรหัสชั่วคราวให้พนักงาน แล้วติ๊กช่องนี้ไว้ พนักงานจะต้องตั้งรหัสของตัวเองก่อนใช้งาน</p>`,
    buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }],
    async onSubmit(dlg) {
      const g = (n) => $(`[name="${n}"]`, dlg);
      const d = { username: g("username").value.trim(), email: g("email").value.trim(), must_change_pw: g("must_change_pw").checked };
      if (!d.username && !d.email) { toast("ใส่ชื่อผู้ใช้หรืออีเมลอย่างน้อยหนึ่งอย่าง", "err"); return false; }
      const pw = g("password").value;
      if (pw && pw !== g("passwordConfirm").value) { toast("รหัสผ่านใหม่ไม่ตรงกัน", "err"); return false; }
      if (pw && u.id === auth.user.id) { toast("เปลี่ยนรหัสผ่านของตัวเองที่เมนู File > เปลี่ยนรหัสผ่าน", "err"); return false; }
      if (d.email) d.emailVisibility = true;
      await col("users").update(u.id, d);
      // a new password goes through the server (no old password needed when an admin sets it)
      if (pw) await api(`/pos/officers/${u.id}/password`, { method: "POST", body: { password: pw, passwordConfirm: pw, must_change_pw: d.must_change_pw } });
      toast("บันทึกแล้ว");
      return true;
    },
  });
  return !!ok;
}

// ---------- Access Level (ตั้งค่าระดับการใช้งานของพนักงาน) ----------
let catalog = null;
async function accessLevel(u) {
  catalog ||= await api("/pos/perms");
  const full = await col("users").get(u.id);
  let perms = { ...(full.perms || {}) };
  const others = (await col("users").all({ filter: `id != ${q(u.id)} && pending != true`, sort: "legacy_no,code,name", fields: "id,name,code,role,perms" })).filter((x) => x.role !== "admin");
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "alwin";
    const rows = catalog.groups
      .map(([g, items], gi) => `<tbody data-g="${gi}"><tr class="grp"><td colspan="3"><button type="button" class="tog">◢</button> Group Name: &nbsp;${esc(g)}</td></tr>${items
        .map(([no, key, en, th, , flag]) => `<tr class="it ${flag === "n" ? "na" : ""}"><td class="c"><input type="checkbox" data-k="${key}" ${perms[key] ? "checked" : ""}></td><td class="n">${no}</td><td>${esc(en)} ( ${esc(th)} )${flag === "n" ? ' <small class="natag">ยังไม่มีใน AmnatPOS</small>' : flag === "x" ? ' <small class="xtag">AmnatPOS</small>' : ""}</td></tr>`)
        .join("")}</tbody>`)
      .join("");
    dlg.innerHTML = `<form method="dialog" class="alform">
      <div class="altitle">Access Level (ตั้งค่าระดับการใช้งานของพนักงาน)</div>
      <div class="alhead"><label>Officer Number (รหัสพนักงาน)<input readonly value="${esc(u.legacy_no || u.code || "")}" class="num"></label>
        <label>Officer Name (ชื่อพนักงาน)<input readonly value="${esc(u.name || "")}" class="nm"></label></div>
      <div class="alcap">Access Level (เมนูที่พนักงานสามารถใช้ได้) <span class="mut">ระดับผู้ใช้: ${esc(roleName(u.role))}</span></div>
      <div class="algrid"><div class="algrp">Group Name ▴</div><table><thead><tr><th>Allow</th><th>Item</th><th>Detail</th></tr></thead>${rows}</table></div>
      <div class="albtns">
        <button type="button" data-a="save" class="alsave">💾 Save</button>
        <button type="button" data-a="clear" class="alclear">Clear</button>
        <button type="button" data-a="all" class="alall">Check All</button>
        <button type="button" data-a="cashier" class="alrole">พนักงานขาย</button>
        <button type="button" data-a="manager" class="alrole">ผู้จัดการ</button>
        <span class="alload">Load From Other Officer (โหลดการตั้งค่าจากพนักงานอื่น) <select data-a="from"><option value="">- เลือกพนักงาน -</option>${others.map((o) => `<option value="${o.id}">${esc((o.code ? o.code + " " : "") + o.name)}</option>`).join("")}</select></span>
        <span class="sp"></span>
        <button type="button" data-a="close" class="alclose">⏻ Close</button>
      </div></form>`;
    document.body.appendChild(dlg);
    const boxes = () => $$("input[data-k]", dlg);
    const setAll = (map) => boxes().forEach((c) => (c.checked = !!map[c.dataset.k]));
    let dirty = false;
    dlg.addEventListener("change", () => (dirty = true));
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); $('[data-a="close"]', dlg).click(); });
    $$(".tog", dlg).forEach((b) => b.addEventListener("click", () => {
      const tb = b.closest("tbody");
      tb.classList.toggle("shut");
      b.textContent = tb.classList.contains("shut") ? "▷" : "◢";
    }));
    $('[data-a="from"]', dlg).addEventListener("change", (e) => {
      const o = others.find((x) => x.id === e.target.value);
      if (o) { setAll(o.perms || {}); dirty = true; toast(`โหลดสิทธิ์ของ ${o.name} แล้ว กด Save เพื่อบันทึก`); }
    });
    dlg.querySelector(".albtns").addEventListener("click", async (e) => {
      const a = e.target.closest("button")?.dataset.a;
      if (!a) return;
      if (a === "clear") { boxes().forEach((c) => (c.checked = false)); dirty = true; }
      if (a === "all") { boxes().forEach((c) => (c.checked = true)); dirty = true; }
      if (a === "cashier" || a === "manager") { setAll(catalog.defaults[a]); dirty = true; toast(`ตั้งสิทธิ์แบบ${a === "cashier" ? "พนักงานขาย" : "ผู้จัดการ"}แล้ว กด Save เพื่อบันทึก`); }
      if (a === "close") {
        if (dirty && !(await confirmBox("ยังไม่ได้กด Save ปิดโดยไม่บันทึก?", "ปิดโดยไม่บันทึก"))) return;
        done(false);
      }
      if (a === "save") {
        const next = {};
        boxes().forEach((c) => (next[c.dataset.k] = c.checked));
        const btn = e.target.closest("button");
        btn.disabled = true;
        try {
          await col("users").update(u.id, { perms: next });
          toast("บันทึกสิทธิ์แล้ว (มีผลเมื่อพนักงานเปิดหน้าใหม่หรือเข้าระบบใหม่)", "ok");
          done(true);
        } catch (err) {
          toast(err.message, "err");
        } finally {
          btn.disabled = false;
        }
      }
    });
    dlg.showModal();
  });
}
