// Company / VAT / bill numbering, change password (staff: pages/officer.js)
import { api, auth, col, login } from "../api.js";
import { $, esc, thDate, verName, table, dialog, toast, field, checkbox, select, formData, confirmBox, VAT_TYPES } from "../ui.js";
import { getSettings, paper, printTwice } from "../print.js";

const DOC_TYPES = [
  ["sale_abb", "ขาย: ใบกำกับภาษีอย่างย่อ", "ABB"],
  ["sale_iv", "ขาย: ใบกำกับภาษีเต็มรูป", "IV"],
  ["purchase", "ซื้อ: ใบรับสินค้า", "RC"],
  ["adjust", "ปรับปรุงสต็อก", "AJ"],
  ["transfer", "โอนสินค้าระหว่างสาขา", "TR"],
  ["loan", "ใบยืมสินค้า", "LN"],
];

export async function render(app) {
  if (!auth.can("Company") && !auth.can("AutorunBillNumber") && !auth.can("Preferences")) return (app.innerHTML = "<p>ไม่มีสิทธิ์</p>");
  const s = (await col("settings").first("id != ''")) || {};
  const seqs = await col("doc_sequences").all();
  app.innerHTML = `<h2>บริษัท / VAT / เลขที่บิลอัตโนมัติ</h2>
    <form class="card" id="sf"><h3>ข้อมูลบริษัท (พิมพ์บนใบเสร็จ)</h3>
      <div class="row">${field("ชื่อบริษัท / ร้าน", "company_name", s.company_name, "required")}${field("เลขประจำตัวผู้เสียภาษี", "company_tax_id", s.company_tax_id, 'maxlength="13"')}${field("สาขา", "company_rd_branch", s.company_rd_branch, 'placeholder="สำนักงานใหญ่"')}${field("โทร", "company_tel", s.company_tel)}</div>
      ${field("ที่อยู่", "company_address", s.company_address)}
      <div class="row" style="margin-top:8px">${field("อัตรา VAT %", "vat_rate", s.vat_rate ?? 7, 'type="number" step="any" min="0"')}${select("VAT ตั้งต้นในหน้าขาย", "default_vat_type", VAT_TYPES, s.default_vat_type || "include")}${field("ข้อความท้ายใบเสร็จ", "receipt_footer", s.receipt_footer)}</div>
      <p>${checkbox("ขายได้แม้สต็อกไม่พอ (สต็อกติดลบได้)", "allow_negative_stock", s.allow_negative_stock)}</p>
      <button class="p" ${auth.can("EditCancelCompany") ? "" : "disabled"}>บันทึก</button></form>
    <div class="card" id="docno-sec"><h3>เลขที่บิลอัตโนมัติ</h3><p class="mut">รูปแบบ: คำนำหน้า + ปี พ.ศ. 2 หลัก + เดือน + วัน + "-" + ลำดับ เช่น IV691207-001</p>
      ${table(["เอกสาร", "คำนำหน้า", "ใส่ปี", "ใส่เดือน", "ใส่วัน", "หลัก", "เริ่มนับใหม่", "เลขถัดไป", ""], DOC_TYPES.map(([t, name, def]) => {
        const r = seqs.find((x) => x.doc_type === t) || { prefix: def, use_year: true, use_month: true, use_day: true, digits: 3, reset: "daily", next_number: 1 };
        return `<tr data-t="${t}" data-id="${r.id || ""}"><td>${esc(name)}</td><td><input name="prefix" value="${esc(r.prefix)}" style="width:80px"></td><td><input type="checkbox" name="use_year" ${r.use_year ? "checked" : ""}></td><td><input type="checkbox" name="use_month" ${r.use_month ? "checked" : ""}></td><td><input type="checkbox" name="use_day" ${r.use_day ? "checked" : ""}></td><td><input type="number" name="digits" min="1" max="10" value="${r.digits}" style="width:60px"></td><td><select name="reset">${[["daily", "ทุกวัน"], ["monthly", "ทุกเดือน"], ["yearly", "ทุกปี"], ["never", "ไม่เริ่มใหม่"]].map(([v, l]) => `<option value="${v}" ${v === r.reset ? "selected" : ""}>${l}</option>`).join("")}</select></td><td><input type="number" name="next_number" min="1" value="${r.next_number}" style="width:80px"></td><td><button class="seq-save" ${auth.can("EditAutorunBillNumber") ? "" : "disabled"}>บันทึก</button></td></tr>`;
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

export async function renderPassword(app) {
  const forced = !!auth.user?.must_change_pw;
  // laid out like SabuySoft's Change Password window (Old / New / Re Type New Password, Save, Cancel); AmnatPOS keeps its 8-character minimum
  const row = (label, name, attrs) => `<label class="ssf-r"><span>${label}</span><input name="${name}" type="password" ${attrs}></label>`;
  app.innerHTML = `${forced ? '<p class="card" style="max-width:560px;background:#fff7d6">เข้าใช้ครั้งแรกในระบบใหม่ กรุณาตั้งรหัสผ่านของตัวเองก่อนใช้งาน</p>' : ""}<form class="card pwwin" id="pf" style="max-width:560px">
    <div class="pctitle">Change Password ( เปลี่ยนรหัสผ่าน )</div><div class="ssf">
    ${forced ? "" : row("Old Password (รหัสผ่านเดิม)", "oldPassword", "required autofocus")}
    ${row("New Password (อย่างน้อย 8 ตัวอักษร)", "password", 'minlength="8" required')}
    ${row("Re Type New Password (พิมพ์ซ้ำ)", "passwordConfirm", 'minlength="8" required')}</div>
    <p class="pcbtns"><button class="okbtn">💾 <u>S</u>ave</button><button type="button" id="pw_cancel" class="cancelbtn">✖ <u>C</u>ancel</button></p></form>`;
  $("#pw_cancel").addEventListener("click", () => (forced ? toast("ตั้งรหัสผ่านใหม่ก่อนใช้งาน", "err") : (location.hash = "#/sell")));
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
  app.innerHTML = `<h2>สำรองฐานข้อมูล</h2><div class="card"><p>ระบบสำรองให้อัตโนมัติวันละครั้งหลัง 20:00 น. (เก็บ 60 ไฟล์ล่าสุด) เก็บไว้บนเซิร์ฟเวอร์ (/opt/amnatpos/backups) ชื่อไฟล์มีวันที่และเวลา และส่งสำเนาขึ้น Google Drive ได้ตามด้านล่าง</p>
    <p><button id="bk" class="p big" ${auth.can("BackupDatabase") ? "" : "disabled"}>สำรองตอนนี้</button></p><p id="res" class="mut"></p>
    <p class="mut">กู้คืน: ผู้ดูแลระบบทำจากหน้าแดชบอร์ดของเซิร์ฟเวอร์</p></div><div id="drive"></div>`;
  import("./drive.js").then((m) => m.renderDrive($("#drive")));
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
// Help > Update Detail, like SabuySoft: what changed in each version (the program's history on GitHub)
export async function renderUpdateDetail(app) {
  app.innerHTML = `<div class="rpwin udwin"><div class="rptitle">Update Detail</div><div id="udlog" class="udlog">กำลังโหลด...</div>
    <div class="rpbtn"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div></div>`;
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));
  const r = await api("/pos/update/log").catch((err) => ({ ok: false, error: err.message, items: [] }));
  if (!r.ok) return ($("#udlog").textContent = "ติดต่อ GitHub ไม่ได้ ลองใหม่ภายหลัง (" + (r.error || "") + ")");
  $("#udlog").innerHTML = r.items.map((c) => {
    const lines = c.message.split("\n").map((l) => l.trimEnd()).filter((l) => l && !/^(Co-Authored-By|Claude-Session|Signed-off-by):/i.test(l));
    const [title, ...rest] = lines;
    return `<div class="udv"><b>Version ${esc(verName(c.sha, c.date))}</b><div class="udt">- ${esc(title || "")}</div>${rest.map((l) => `<div class="udl">${esc(l.replace(/^[-*]\s*/, "- "))}</div>`).join("")}</div>`;
  }).join("") || "ยังไม่มีข้อมูล";
}

export async function renderUpdate(app) {
  // laid out like SabuySoft's "SabuySoft Update" window: Latest Version / Current Version, a big green Update Now, Close
  app.innerHTML = `<div class="card upwin" style="max-width:640px"><div class="uptitle">AmnatPOS Update</div>
    <div class="upbar">การ Update จำเป็นต้องเชื่อมต่อระบบ Internet เท่านั้น</div>
    <div class="upver"><span>Latest Version (เวอร์ชัน ล่าสุด)</span><output id="ulatest" class="ro"></output>
      <span>Current Version (เวอร์ชัน ปัจจุบัน)</span><output id="ucur" class="ro"></output></div>
    <p id="ust" class="mut">กำลังตรวจสอบเวอร์ชัน...</p>
    <p class="upnow"><button id="ubtn" class="upbtn" disabled><u>U</u>pdate Now</button></p>
    <p class="mut">ระบบจะสำรองฐานข้อมูลก่อน (ถ้าข้อมูลเปลี่ยนจากไฟล์สำรองล่าสุด) แล้วดาวน์โหลดโปรแกรมใหม่ และเริ่มระบบใหม่เอง ข้อมูลไม่หาย ควรอัปเดตตอนไม่มีใครขายอยู่</p>
    <p class="upclose"><button type="button" id="uclose" class="cancelbtn">✖ Close</button></p></div>
    <div class="card" style="max-width:640px"><h3>สถานะ: กำลังปรับปรุงเว็บไซต์</h3>
    <p><label class="chk"><input type="checkbox" id="autoon" disabled> เปิด = เช็กเวอร์ชันใหม่ทุก 5 นาที และติดตั้งให้เอง</label></p>
    <p id="autost" class="mut"></p>
    <p class="mut">เปิดเฉพาะช่วงที่กำลังแก้ไขหน้าเว็บ ปิดแล้วระบบจะไม่เช็กเลย ถ้าลืมปิด ระบบปิดเองหลัง 12 ชั่วโมง</p></div>`;
  const st = $("#ust");
  const btn = $("#ubtn");
  $("#uclose").addEventListener("click", () => (location.hash = "#/sell"));
  if (!auth.can("UpdateProgram")) {
    st.textContent = "ไม่มีสิทธิ์อัปเดตโปรแกรม (Access Level: Can Update Program)";
    return;
  }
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
  const curName = verName(info.current, info.current_date);
  const latestName = verName(info.latest, info.latest_date);
  $("#ulatest").textContent = latestName;
  $("#ucur").textContent = curName;
  st.innerHTML = `เวอร์ชันที่ใช้อยู่: <b>${esc(curName)}</b> · ล่าสุด: <b>${esc(latestName)}</b> (${esc(info.ref)})<br>${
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

// ---------- File > Program Config (กำหนดค่าการใช้งานของโปรแกรม จะมีผลเฉพาะเครื่องนี้) ----------
// Like SabuySoft's Program Config: numbered rows, a choice on the right, saved on this machine only.
// SabuySoft's Off Line Mode, cash drawer port and customer display port belong to its Windows program and are not used in the web.
export async function renderConfig(app) {
  if (!auth.can("ProgramConfig")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ (Access Level: Can Program Config)</p>");
  const opt = (pairs, v) => pairs.map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  app.innerHTML = `<div class="card pcfg" style="max-width:760px"><div class="pctitle">Program Config (กำหนดค่าการใช้งานของโปรแกรม จะมีผลเฉพาะของเครื่องนี้)</div>
    <div class="pcgrp">Sell (ขาย)</div>
    <label class="pcrow"><span><u>1</u>. กำหนดขนาดกระดาษที่จะใช้พิมพ์ใบขาย เฉพาะเครื่องนี้</span><select id="pc_paper">${opt([["80", "กระดาษขนาดเล็ก กว้าง 80 มม. (กระดาษความร้อน)"], ["58", "กระดาษขนาดเล็ก กว้าง 58 มม. (กระดาษความร้อน)"]], paper.get())}</select></label>
    <label class="pcrow"><span><u>2</u>. พิมพ์ใบขาย 2 ครั้ง หลังจากทำรายการขาย</span><select id="pc_twice">${opt([["0", "ไม่พิมพ์ (พิมพ์ใบขายครั้งเดียว)"], ["1", "พิมพ์ (เวลาทำรายการขาย ให้พิมพ์ใบขายออกมา 2 ครั้ง)"]], printTwice.get() ? "1" : "0")}</select></label>
    <p class="mut">ใบกำกับภาษีเต็มรูปพิมพ์ขนาด A4 เสมอ · Off Line Mode, ลิ้นชักเก็บเงิน และจอแสดงผลลูกค้าของ SabuySoft เป็นของโปรแกรม Windows ระบบเว็บไม่ใช้</p>
    <p class="pcbtns"><button type="button" id="pc_ok" class="okbtn">✔ OK (บันทึก)</button><button type="button" id="pc_close" class="cancelbtn">✖ Close</button></p></div>`;
  $("#pc_ok").addEventListener("click", () => {
    paper.set($("#pc_paper").value);
    printTwice.set($("#pc_twice").value === "1");
    toast("บันทึกแล้ว (มีผลเฉพาะเครื่องนี้)", "ok");
  });
  $("#pc_close").addEventListener("click", () => (location.hash = "#/sell"));
}
