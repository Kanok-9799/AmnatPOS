// Company / VAT / bill numbering, staff (Officer), change password
import { api, auth, col, login } from "../api.js";
import { $, esc, thDate, table, dialog, toast, field, checkbox, select, formData, confirmBox, VAT_TYPES } from "../ui.js";
import { getSettings } from "../print.js";

const DOC_TYPES = [
  ["sale_abb", "ขาย: ใบกำกับภาษีอย่างย่อ", "ABB"],
  ["sale_iv", "ขาย: ใบกำกับภาษีเต็มรูป", "IV"],
  ["purchase", "ซื้อ: ใบรับสินค้า", "RC"],
  ["adjust", "ปรับปรุงสต็อก", "AJ"],
  ["transfer", "โอนสินค้าระหว่างสาขา", "TR"],
  ["loan", "ใบยืมสินค้า", "LN"],
];

export async function render(app) {
  if (!auth.isManager) return (app.innerHTML = "<p>เฉพาะผู้จัดการ</p>");
  const s = (await col("settings").first("id != ''")) || {};
  const seqs = await col("doc_sequences").all();
  app.innerHTML = `<h2>บริษัท / VAT / เลขที่บิลอัตโนมัติ</h2>
    <form class="card" id="sf"><h3>ข้อมูลบริษัท (พิมพ์บนใบเสร็จ)</h3>
      <div class="row">${field("ชื่อบริษัท / ร้าน", "company_name", s.company_name, "required")}${field("เลขประจำตัวผู้เสียภาษี", "company_tax_id", s.company_tax_id, 'maxlength="13"')}${field("สาขา", "company_rd_branch", s.company_rd_branch, 'placeholder="สำนักงานใหญ่"')}${field("โทร", "company_tel", s.company_tel)}</div>
      ${field("ที่อยู่", "company_address", s.company_address)}
      <div class="row" style="margin-top:8px">${field("อัตรา VAT %", "vat_rate", s.vat_rate ?? 7, 'type="number" step="any" min="0"')}${select("VAT ตั้งต้นในหน้าขาย", "default_vat_type", VAT_TYPES, s.default_vat_type || "include")}${field("ข้อความท้ายใบเสร็จ", "receipt_footer", s.receipt_footer)}</div>
      <p>${checkbox("ขายได้แม้สต็อกไม่พอ (สต็อกติดลบได้)", "allow_negative_stock", s.allow_negative_stock)}</p>
      <button class="p" ${auth.isAdmin ? "" : "disabled"}>บันทึก</button></form>
    <div class="card" id="docno-sec"><h3>เลขที่บิลอัตโนมัติ</h3><p class="mut">รูปแบบ: คำนำหน้า + ปี พ.ศ. 2 หลัก + เดือน + วัน + "-" + ลำดับ เช่น IV691207-001</p>
      ${table(["เอกสาร", "คำนำหน้า", "ใส่ปี", "ใส่เดือน", "ใส่วัน", "หลัก", "เริ่มนับใหม่", "เลขถัดไป", ""], DOC_TYPES.map(([t, name, def]) => {
        const r = seqs.find((x) => x.doc_type === t) || { prefix: def, use_year: true, use_month: true, use_day: true, digits: 3, reset: "daily", next_number: 1 };
        return `<tr data-t="${t}" data-id="${r.id || ""}"><td>${esc(name)}</td><td><input name="prefix" value="${esc(r.prefix)}" style="width:80px"></td><td><input type="checkbox" name="use_year" ${r.use_year ? "checked" : ""}></td><td><input type="checkbox" name="use_month" ${r.use_month ? "checked" : ""}></td><td><input type="checkbox" name="use_day" ${r.use_day ? "checked" : ""}></td><td><input type="number" name="digits" min="1" max="10" value="${r.digits}" style="width:60px"></td><td><select name="reset">${[["daily", "ทุกวัน"], ["monthly", "ทุกเดือน"], ["yearly", "ทุกปี"], ["never", "ไม่เริ่มใหม่"]].map(([v, l]) => `<option value="${v}" ${v === r.reset ? "selected" : ""}>${l}</option>`).join("")}</select></td><td><input type="number" name="next_number" min="1" value="${r.next_number}" style="width:80px"></td><td><button class="seq-save" ${auth.isAdmin ? "" : "disabled"}>บันทึก</button></td></tr>`;
      }))}</div>`;
  // Data > Autorun Bill Number opens this page at the numbering section
  if (location.hash.includes("s=docno")) $("#docno-sec")?.scrollIntoView();
  $("#sf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = formData(e.target);
    try {
      if (s.id) await col("settings").update(s.id, data);
      else await col("settings").create(data);
      await getSettings(true);
      toast("บันทึกแล้ว");
    } catch (err) {
      toast(err.message, "err");
    }
  });
  app.addEventListener("click", async (e) => {
    const b = e.target.closest(".seq-save");
    if (!b) return;
    const tr = b.closest("tr");
    const data = formData(tr);
    data.doc_type = tr.dataset.t;
    try {
      if (tr.dataset.id) await col("doc_sequences").update(tr.dataset.id, data);
      else tr.dataset.id = (await col("doc_sequences").create(data)).id;
      toast("บันทึกรูปแบบเลขที่แล้ว");
    } catch (err) {
      toast(err.message, "err");
    }
  });
}

const ROLES = [["cashier", "พนักงานขาย"], ["manager", "ผู้จัดการ"], ["admin", "ผู้ดูแลระบบ"]];

export async function renderUsers(app) {
  if (!auth.isManager) return (app.innerHTML = "<p>เฉพาะผู้จัดการ</p>");
  const branches = await col("branches").all({ sort: "code" });
  const load = async () => {
    const users = await col("users").all({ sort: "-pending,name", expand: "branch" });
    app.innerHTML = `<h2>พนักงาน</h2><p class="mut">พนักงานขาย: ขาย ดูสินค้า เปิด/ปิดกะ · ผู้จัดการ: เพิ่ม ซื้อ ปรับสต็อก ยกเลิก/แก้ไขบิล ดูรายงาน · ผู้ดูแล: ทุกอย่างรวมถึงตั้งค่าและผู้ใช้</p>
      <div class="toolbar">${auth.isAdmin ? '<button id="add" class="p">+ เพิ่มพนักงาน</button>' : ""}</div>
      ${table(["รหัส", "ชื่อ", "ชื่อผู้ใช้ (เข้าระบบ)", "อีเมล", "สิทธิ์", "สาขา", "ใช้งาน", "สร้างเมื่อ"], users.map((u) => `<tr class="click ${u.active ? "" : "void"}" data-id="${u.id}"><td>${esc(u.code)}</td><td>${esc(u.name)}</td><td>${esc(u.username || "")}${u.pending ? ' <span class="tag void">รออนุมัติ</span>' : ""}${u.must_change_pw ? ' <span class="tag">ยังไม่ได้ตั้งรหัสเอง</span>' : ""}</td><td>${esc(u.email)}</td><td>${esc((ROLES.find((r) => r[0] === u.role) || ["", u.role])[1])}</td><td>${esc(u.expand?.branch?.name || "")}</td><td>${u.active ? "✓" : ""}</td><td>${thDate(u.created, false)}</td></tr>`))}`;
    $("#add")?.addEventListener("click", () => open(null));
    app.querySelector("tbody").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) open(users.find((u) => u.id === tr.dataset.id));
    });
  };
  const open = async (u) => {
    if (!auth.isAdmin) return;
    const isNew = !u;
    u = u || { role: "cashier", active: true, branch: auth.user.branch };
    const ok = await dialog({
      title: isNew ? "เพิ่มพนักงาน" : u.pending ? `อนุมัติพนักงานใหม่: ${u.name}` : u.name,
      body: `${u.pending ? '<p class="card" style="background:#fff7d6">พนักงานคนนี้ลงทะเบียนเอง (หรือเข้าด้วย Google ครั้งแรก) ตรวจว่าเป็นพนักงานจริง กำหนดสิทธิ์และสาขา แล้วกด "อนุมัติ" ถ้าไม่ใช่ ให้กด "ปฏิเสธ"</p>' : ""}<div class="g2">${field("รหัสพนักงาน", "code", u.code)}${field("ชื่อ", "name", u.name, "required")}</div>
        <div class="g2">${field("ชื่อผู้ใช้ (เข้าระบบ เช่น a0026)", "username", u.username, 'pattern="[A-Za-z0-9._\\-]*" maxlength="40"')}${field("อีเมล (เข้าระบบได้เหมือนกัน)", "email", u.email, 'type="email"')}</div>
        <div class="g2">${select("สิทธิ์", "role", ROLES, u.role)}${select("สาขา", "branch", branches.map((b) => [b.id, b.name]), u.branch)}</div>
        ${field(isNew ? "รหัสผ่าน (อย่างน้อย 8 ตัว)" : "ตั้งรหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)", "password", "", `type="password" minlength="8" ${isNew ? "required" : ""}`)}
        ${checkbox("แก้ไขบิลและลงวันที่/เวลาบิลเองได้", "can_edit_bills", u.can_edit_bills)}
        ${checkbox("ส่งออเดอร์ข้ามร้านได้ (ขายในนามร้านที่จด VAT เมื่อลูกค้าต้องการใบกำกับภาษี)", "can_cross_shop", u.can_cross_shop)}
        ${checkbox("ให้ตั้งรหัสผ่านใหม่เองตอนเข้าระบบครั้งถัดไป", "must_change_pw", u.must_change_pw)}
        ${u.pending ? "" : checkbox("ใช้งาน (ไม่ติ๊ก = ห้ามเข้าระบบ)", "active", u.active)}`,
      buttons: u.pending
        ? [{ label: "ยกเลิก", value: null }, { label: "ปฏิเสธ (ลบคำขอ)", value: "reject", cls: "d" }, { label: "อนุมัติ", value: true, cls: "p", submit: true }]
        : [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }],
      async onSubmit(dlg) {
        const d = formData(dlg.querySelector(".dlg-body"));
        if (u.pending) Object.assign(d, { pending: false, active: true });
        if (!d.username && !d.email) { toast("ใส่ชื่อผู้ใช้หรืออีเมลอย่างน้อยหนึ่งอย่าง", "err"); return false; }
        if (d.password) d.passwordConfirm = d.password;
        else delete d.password;
        d.emailVisibility = true;
        if (isNew) await col("users").create(d);
        else await col("users").update(u.id, d);
        toast("บันทึกแล้ว");
      },
    });
    if (ok === "reject" && (await confirmBox(`ลบคำขอของ ${u.name}? (ลบแล้วเรียกคืนไม่ได้)`, "ลบคำขอ"))) {
      await col("users").remove(u.id);
      toast("ลบคำขอแล้ว");
    }
    if (ok) load();
  };
  await load();
}

export async function renderPassword(app) {
  const forced = !!auth.user?.must_change_pw;
  app.innerHTML = `<h2>เปลี่ยนรหัสผ่าน</h2>${forced ? '<p class="card" style="max-width:420px;background:#fff7d6">เข้าใช้ครั้งแรกในระบบใหม่ กรุณาตั้งรหัสผ่านของตัวเองก่อนใช้งาน</p>' : ""}<form class="card" id="pf" style="max-width:420px">
    ${forced ? "" : '<label>รหัสผ่านเดิม<input name="oldPassword" type="password" required></label>'}
    <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)<input name="password" type="password" minlength="8" required></label>
    <label>ยืนยันรหัสผ่านใหม่<input name="passwordConfirm" type="password" minlength="8" required></label>
    <p><button class="p">เปลี่ยนรหัสผ่าน</button></p></form>`;
  $("#pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (d.password !== d.passwordConfirm) return toast("รหัสผ่านใหม่ไม่ตรงกัน", "err");
    try {
      if (forced) {
        // first password: no old password needed (imported staff and Google sign-ins don't know one)
        const r = await api("/pos/first-password", { method: "POST", body: d });
        await login(r.username || r.email, d.password);
      } else {
        await api(`/collections/users/records/${auth.user.id}`, { method: "PATCH", body: d });
        await login(auth.user.username || auth.user.email, d.password);
      }
      toast("เปลี่ยนรหัสผ่านแล้ว");
      e.target.reset();
      if (forced) location.hash = "#/sell";
    } catch (err) {
      toast(err.message, "err");
    }
  });
}

export async function renderBackup(app) {
  app.innerHTML = `<h2>สำรองฐานข้อมูล</h2><div class="card"><p>ระบบสำรองให้อัตโนมัติวันละครั้งหลัง 20:00 น. (เก็บ 60 ไฟล์ล่าสุด) ไปที่โฟลเดอร์ที่ตั้งไว้ใน start.bat เช่น Google Drive "AmnatPOS\\backups"</p>
    <p><button id="bk" class="p big" ${auth.isAdmin ? "" : "disabled"}>สำรองตอนนี้</button></p><p id="res" class="mut"></p>
    <p class="mut">กู้คืน: ปิดโปรแกรม แล้วคัดลอกไฟล์สำรองไปทับ pb_data\\data.db (เก็บไฟล์เดิมไว้ก่อน)</p></div>`;
  $("#bk").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("/pos/backup", { method: "POST" });
      $("#res").textContent = "บันทึกแล้ว: " + r.file;
      toast("สำรองข้อมูลแล้ว");
    } catch (err) {
      toast(err.message, "err");
    } finally {
      e.target.disabled = false;
    }
  });
}

// File > Update Program: admins update the program from GitHub here, no Terminal needed.
export async function renderUpdate(app) {
  app.innerHTML = `<h2>Update Program</h2><div class="card" style="max-width:640px"><p id="ust" class="mut">กำลังตรวจสอบเวอร์ชัน...</p>
    <p><button id="ubtn" class="p big" disabled>อัปเดตเป็นเวอร์ชันล่าสุด</button></p>
    <p class="mut">ระบบจะสำรองฐานข้อมูลก่อน (ถ้าข้อมูลเปลี่ยนจากไฟล์สำรองล่าสุด) แล้วดาวน์โหลดโปรแกรมใหม่ และเริ่มระบบใหม่เอง ข้อมูลไม่หาย ควรอัปเดตตอนไม่มีใครขายอยู่</p></div>
    <div class="card" style="max-width:640px"><h3>สถานะ: กำลังปรับปรุงเว็บไซต์</h3>
    <p><label class="chk"><input type="checkbox" id="autoon" disabled> เปิด = เช็กเวอร์ชันใหม่ทุก 5 นาที และติดตั้งให้เอง</label></p>
    <p id="autost" class="mut"></p>
    <p class="mut">เปิดเฉพาะช่วงที่กำลังแก้ไขหน้าเว็บ ปิดแล้วระบบจะไม่เช็กเลย ถ้าลืมปิด ระบบปิดเองหลัง 12 ชั่วโมง</p></div>`;
  const st = $("#ust");
  const btn = $("#ubtn");
  if (!auth.isAdmin) {
    st.textContent = "อัปเดตโปรแกรมได้เฉพาะผู้ดูแลระบบ (admin)";
    return;
  }
  const short = (x) => (x && x !== "unknown" ? x.slice(0, 7) : "ไม่ทราบ");
  let info;
  try {
    info = await api("/pos/update");
  } catch (err) {
    st.textContent = err.message;
    return;
  }
  if (!info.supported) {
    st.textContent = "เครื่องนี้อัปเดตผ่านหน้าเว็บไม่ได้ (ใช้ได้กับเซิร์ฟเวอร์ที่ติดตั้งด้วย deploy/setup-server.sh)";
    return;
  }
  if (!info.latest) {
    st.textContent = "ติดต่อ GitHub ไม่ได้ ลองใหม่ภายหลัง " + (info.raw || "");
    return;
  }
  const auto = $("#autoon");
  const paintAuto = (t) => {
    auto.checked = !!t;
    $("#autost").innerHTML = t ? `<span class="low">เปิดอยู่</span> ถึง ${esc(thDate(new Date(t).toISOString()))} น.` : "ปิดอยู่";
  };
  paintAuto(info.autoUntil);
  auto.disabled = false;
  auto.addEventListener("change", async () => {
    try {
      const r = await api("/pos/update/auto", { method: "POST", body: { on: auto.checked } });
      paintAuto(r.autoUntil);
      toast(r.autoUntil ? "เปิดสถานะกำลังปรับปรุงเว็บไซต์แล้ว" : "ปิดแล้ว ระบบจะไม่เช็กอัปเดตอัตโนมัติ", "ok");
    } catch (err) {
      toast(err.message, "err");
      auto.checked = !auto.checked;
    }
  });
  const same = info.current === info.latest;
  st.innerHTML = `เวอร์ชันที่ใช้อยู่: <b>${esc(short(info.current))}</b> · ล่าสุด: <b>${esc(short(info.latest))}</b> (${esc(info.ref)})<br>${
    same ? '<span class="ok">ใช้เวอร์ชันล่าสุดอยู่แล้ว</span>' : '<span class="low">มีเวอร์ชันใหม่</span>'
  }`;
  btn.disabled = same;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    st.textContent = "กำลังสำรองข้อมูลและดาวน์โหลดโปรแกรมใหม่...";
    try {
      await api("/pos/update", { method: "POST" });
    } catch (err) {
      st.textContent = err.message;
      toast(err.message, "err");
      btn.disabled = false;
      return;
    }
    st.textContent = "ติดตั้งแล้ว กำลังเริ่มระบบใหม่...";
    api("/pos/restart", { method: "POST" }).catch(() => {});
    await new Promise((r) => setTimeout(r, 3000));
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        if (r.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 2000));
    }
    toast("อัปเดตเรียบร้อย", "ok");
    location.reload();
  });
}
