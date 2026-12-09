// File > Backup Database: connect Google Drive (admins). The owner deploys a small Apps Script
// once; after that the server sends each new backup to AmnatPOS/02-โปรเจกต์-AmnatPOS/backups-cloud.
import { api, auth } from "../api.js";
import { $, esc, toast } from "../ui.js";

export async function renderDrive(el) {
  if (auth.user?.role !== "admin") return;
  let st;
  try {
    st = await api("/pos/drive");
  } catch (err) {
    return; // server without this feature
  }
  const when = (iso) => (iso ? new Date(iso).toLocaleString("th-TH") : "");
  el.innerHTML = `<div class="card"><h3>สำรองขึ้น Google Drive</h3>
    ${
      st.connected
        ? `<p>เชื่อมแล้ว ✔ ระบบส่งไฟล์สำรองใหม่ขึ้น Drive ให้เองทุกชั่วโมง</p>
           <p>${st.last?.file ? `ส่งล่าสุด: <b>${esc(st.last.file)}</b> เมื่อ ${esc(when(st.last.at))}` : "ยังไม่ได้ส่งไฟล์"}
           ${st.last?.folder ? ` · <a href="${esc(st.last.folder)}" target="_blank" rel="noopener">เปิดโฟลเดอร์ใน Drive</a>` : ""}</p>
           ${st.error ? `<p style="color:#b00">ครั้งล่าสุดส่งไม่สำเร็จ: ${esc(st.error)}</p>` : ""}
           <p><button id="dv_now" class="p">ส่งไฟล์ล่าสุดขึ้น Drive ตอนนี้</button> <button id="dv_off">ยกเลิกการเชื่อม</button></p>`
        : `<p>ยังไม่ได้เชื่อม ไฟล์สำรองยังอยู่บนเซิร์ฟเวอร์เครื่องเดียว ทำตามขั้นตอนนี้ครั้งเดียว (ประมาณ 5 นาที)</p>
      <ol>
        <li>กดปุ่ม <button id="dv_copy">คัดลอกสคริปต์</button></li>
        <li>เปิด <a href="https://script.google.com/create" target="_blank" rel="noopener">script.google.com/create</a> ด้วยบัญชี Google ของร้าน ลบโค้ดเดิมทั้งหมด แล้ววางสคริปต์ที่คัดลอก กด 💾 บันทึก</li>
        <li>ที่แถบด้านบนเลือกฟังก์ชัน <b>authorize</b> แล้วกด <b>Run</b> · กด Review permissions เลือกบัญชี · ถ้าขึ้น "Google hasn't verified this app" กด Advanced &gt; Go to ... (unsafe) &gt; Allow (เป็นสคริปต์ของคุณเอง)</li>
        <li>กด <b>Deploy &gt; New deployment</b> · รูปเฟือง เลือก <b>Web app</b> · Execute as: <b>Me</b> · Who has access: <b>Anyone</b> · กด Deploy</li>
        <li>คัดลอกลิงก์ Web app (ลงท้ายด้วย /exec) มาวางในช่องนี้ แล้วกดเชื่อม</li>
      </ol>
      <p><input id="dv_url" placeholder="https://script.google.com/macros/s/.../exec" style="width:100%"></p>
      <p><button id="dv_save" class="p">เชื่อม Google Drive</button></p>`
    }
    <p id="dv_res" class="mut"></p></div>`;
  const busy = async (btn, fn) => {
    btn.disabled = true;
    $("#dv_res").textContent = "กำลังส่ง... (ไฟล์ใหญ่อาจใช้เวลา 1 นาที)";
    try {
      await fn();
    } catch (err) {
      $("#dv_res").textContent = "";
      toast(err.message, "err");
    } finally {
      btn.disabled = false;
    }
  };
  $("#dv_copy")?.addEventListener("click", async () => {
    const { script } = await api("/pos/drive/script");
    try {
      await navigator.clipboard.writeText(script);
      toast("คัดลอกสคริปต์แล้ว");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = script;
      ta.style.cssText = "width:100%;height:160px";
      $("#dv_copy").closest("li").append(ta);
      ta.select();
      toast("กดค้างที่กล่องข้อความแล้วเลือกคัดลอกทั้งหมด");
    }
  });
  $("#dv_save")?.addEventListener("click", (e) =>
    busy(e.target, async () => {
      const r = await api("/pos/drive", { method: "POST", body: { url: $("#dv_url").value } });
      toast(r.ok ? "เชื่อม Google Drive แล้ว ส่งไฟล์สำรองล่าสุดขึ้นไปแล้ว" : "เชื่อมแล้ว แต่ส่งไฟล์ไม่สำเร็จ: " + r.error, r.ok ? "" : "err");
      renderDrive(el);
    })
  );
  $("#dv_now")?.addEventListener("click", (e) =>
    busy(e.target, async () => {
      const r = await api("/pos/drive", { method: "POST", body: {} });
      toast(r.ok ? "ส่งขึ้น Drive แล้ว" : "ส่งไม่สำเร็จ: " + r.error, r.ok ? "" : "err");
      renderDrive(el);
    })
  );
  $("#dv_off")?.addEventListener("click", async () => {
    await api("/pos/drive", { method: "POST", body: { disconnect: true } });
    renderDrive(el);
  });
}
