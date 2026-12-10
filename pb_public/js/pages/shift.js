// Open / close working time and cash drawer
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, thDate, ymd, table, pager, dialog, toast, label, confirmBox } from "../ui.js";
import { workBranch, branches, branchName } from "../branch.js";

// ---------- Drawer (ลิ้นชักเก็บเงิน), like SabuySoft ----------
export async function render(app) {
  if (!auth.can("Drawer")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ใช้เมนูลิ้นชักเก็บเงิน (Can Use Menu Drawer)</p>");
  app.className = "full";
  const list = await branches();
  const here = await workBranch();
  const users = await col("users").all({ sort: "name", fields: "id,name" }).catch(() => []);
  const today = ymd();
  const TYPES = [["sale", "เก็บเงินจากใบขาย (เงินเข้า)"], ["salevoid", "ยกเลิกใบขาย (เงินออก)"], ["nobill", "เก็บเงินแบบไม่มีใบขาย (เงินเข้า)"], ["in", "เอาเงินเข้า (เงินเข้า)"], ["out", "เอาเงินออก (เงินออก)"], ["exchange", "แลกเงิน (ไม่เปลี่ยนแปลง)"], ["open", "เปิดกะ (ไม่เปลี่ยนแปลง)"], ["close", "ปิดกะ (ไม่เปลี่ยนแปลง)"], ["send", "ส่งเงินก่อนปิดกะ (เงินออก)"], ["lost", "เงินหาย (เงินออก)"], ["over", "เงินเกิน (เงินเข้า)"], ["receive", "รับชำระเงิน (เงินเข้า)"], ["receivevoid", "ยกเลิกรับชำระ (เงินออก)"], ["refund", "คืนเงินลดหนี้ (เงินออก)"], ["refundback", "ยกเลิกคืนเงินลดหนี้ (เงินเข้า)"]];
  const otherBr = auth.can("ViewOtherBranchReport");
  app.innerHTML = `<div class="bview dwview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane dwpane">
      <label>Start Date (ตั้งแต่วันที่)<input type="date" id="from" value="${today}"></label>
      <label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label>
      <label>Officer (พนักงาน)<select id="f_user"><option value="">All Officer (ไม่ระบุพนักงาน)</option>${users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select></label>
      <label>Open Type (ประเภทการเปิดลิ้นชัก)<select id="f_type"><option value="">All Type (ทุกประเภท)</option>${TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${otherBr ? '<option value="">- ทุกสาขา -</option>' : ""}${list.filter((b) => otherBr || b.id === here?.id).map((b) => `<option value="${b.id}" ${b.id === here?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
      <label>Status<select id="f_st"><option value="active">ดูเฉพาะที่ใช้อยู่</option><option value="void">ดูเฉพาะที่ไม่ได้ใช้แล้ว</option><option value="all">ดูทั้งที่ใช้อยู่และไม่ได้ใช้แล้ว</option></select></label>
    </div></div></div>
    <div class="vcap"><span>Drawer (รายการลิ้นชักเก็บเงิน)</span><b id="sums" class="dwsum"></b><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns dwbtns">
      <button type="button" id="o1" ${auth.can("OpenDrawerForReceiveMoney") ? "" : "disabled"}>Open <u>1</u> (เปิดเพื่อเก็บเงิน)</button>
      <button type="button" id="o2" class="dwg" ${auth.can("OpenDrawer") ? "" : "disabled"}>Open <u>2</u> (เปิดเพื่อเอาเงินเข้า)</button>
      <button type="button" id="o3" class="dwo" ${auth.can("OpenDrawer") ? "" : "disabled"}>Open <u>3</u> (เปิดเพื่อเอาเงินออก)</button>
      <button type="button" id="o4" ${auth.can("OpenDrawerForExchangeMoney") ? "" : "disabled"}>Open <u>4</u> (เปิดเพื่อแลกเงิน)</button>
      <span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vcap"><span>Drawer Card Detail (รายละเอียด ลิ้นชักเพิ่มเติม)</span><span id="cnt2">0 รายการ</span></div>
    <div class="vgrid" id="det"></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ <u>C</u>lose</button></div>
  </div>`;
  let rows = [], page = 1, sel = -1;
  const PER = 100;
  const detail = () => {
    const r = rows[sel];
    const s = r?.sale;
    $("#cnt2").textContent = `${s ? 1 : 0} รายการ`;
    $("#det").innerHTML = table(["Sell ID", "เลขที่เอกสาร", "เลขที่ใบกำกับภาษี", "วันที่เอกสาร", "#จำนวนเงินที่ลูกค้าชำระในบิลนี้"],
      s ? [`<tr><td class="n">${esc(s.legacy_id || "")}</td><td><a href="#/sales?q=${encodeURIComponent(s.doc_no)}">${esc(s.doc_no)}</a></td><td>${/^IV|tax/i.test(s.doc_type || "") ? esc(s.doc_no) : ""}</td><td>${thDate(s.date)}</td><td class="n">${fm(s.total)}</td></tr>`] : [], " ");
  };
  const paint = () => {
    const pages = Math.max(1, Math.ceil(rows.length / PER));
    if (page > pages) page = pages;
    const part = rows.slice((page - 1) * PER, page * PER);
    $("#cnt").textContent = `${rows.length} รายการ`;
    $("#grid").innerHTML = table(["สาขา", "#ID เครื่อง", "#ID", "Type", "ชื่อลูกค้า", "#เงินที่ได้รับ", "#ราคาสินค้า/บริการ", "#เงินทอน", "#เงินที่เข้าลิ้นชัก", "#เงินที่ออกลิ้นชัก", "#เงินคงเหลือในลิ้นชัก", "วันที่ (เวลา)", "Comment", "พนักงาน ที่เปิดลิ้นชัก"],
      part.map((r, k) => {
        const i = (page - 1) * PER + k;
        const z = (v) => (v ? fm(v) : `<span class="mut">${fm(0)}</span>`);
        return `<tr data-i="${i}" class="${i === sel ? "sel" : ""} ${r.void ? "dwvoid" : ""}"><td>${esc(branchName(list, r.branch))}</td><td class="n">${esc(r.terminal)}</td><td class="n">${i + 1}</td><td>${esc(r.label)}</td><td>${esc(r.customer || "")}</td>
          <td class="n">${z(r.received)}</td><td class="n">${z(r.price)}</td><td class="n">${z(r.change)}</td><td class="n">${z(r.in)}</td><td class="n">${z(r.out)}</td><td class="n">${fm(r.balance)}</td>
          <td>${thDate(r.t)}</td><td>${esc(r.note || "")}</td><td>${esc(r.officer || "")}</td></tr>`;
      }), "ไม่พบรายการในช่วงนี้");
    $("#grid").appendChild(pager(page, pages, (n) => { page = n; paint(); }));
    detail();
  };
  $("#grid").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    sel = Number(tr.dataset.i);
    $("#grid").querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
    tr.classList.add("sel");
    detail();
  });
  async function load() {
    const p = new URLSearchParams({ from: $("#from").value, to: $("#to").value, branch: $("#f_br").value, user: $("#f_user").value, type: $("#f_type").value, status: $("#f_st").value });
    const r = await api("/pos/drawer?" + p);
    rows = r.rows;
    sel = rows.length ? 0 : -1;
    page = 1;
    $("#sums").textContent = `(รวมเงินเข้า = ${fm(r.total_in)}) , (รวมเงินออก = ${fm(r.total_out)}) , (รวม เงินเข้า - เงินออก) = ${fm(r.total_in - r.total_out)}`;
    paint();
  }
  const go = () => load().catch((err) => toast(err.message, "err"));
  $("#b_search").addEventListener("click", go);
  ["#f_user", "#f_br", "#f_st", "#f_type", "#from", "#to"].forEach((x) => $(x).addEventListener("change", go));
  $("#b_close").addEventListener("click", () => (location.hash = "#/"));

  // Open 1-4: small SabuySoft windows; the drawer itself opens through the printer, not wired in the web yet
  const send = (body) => api("/pos/shifts/cash", { method: "POST", body });
  const open1 = async () => {
    const r = await dialog({
      title: "Drawer Open 1 (เปิดลิ้นชักเพื่อเก็บเงินลูกค้า)",
      body: `<div class="dwform"><label>เงินที่ได้รับจากลูกค้า (C<u>a</u>sh)<input id="d_cash" type="number" step="any" min="0" class="n red" autofocus></label>
        <label>ราคาสินค้าหรือบริการ (<u>P</u>rice)<input id="d_price" type="number" step="any" min="0" class="n red"></label>
        <label>เหตุผล (<u>C</u>omment)<input id="d_note" maxlength="300"></label></div>`,
      buttons: [{ label: "✖ Cancel", value: null }, { label: "✔ OK", value: true, cls: "p", submit: true }],
      onOpen: (dlg) => $("#d_cash", dlg).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#d_price", dlg).focus(); } }),
      onSubmit: (dlg) => send({ kind: "nobill", received: Number($("#d_cash", dlg).value), price: Number($("#d_price", dlg).value), note: $("#d_note", dlg).value }),
    });
    if (!r) return;
    await dialog({ title: "Change Money ( เงินทอน )", body: `<div class="dwchange"><div class="h">เงินทอน</div><div class="big">${fm(r.change)}</div></div>`, buttons: [{ label: "✔ OK", value: true, cls: "p" }] });
    go();
  };
  const inOut = async (kind) => {
    const isIn = kind === "in";
    const r = await dialog({
      title: isIn ? "Drawer Open 2 (เปิดลิ้นชักเพื่อเอาเงินเข้า)" : "Drawer Open 3 (เปิดลิ้นชักเพื่อเอาเงินออก)",
      body: `<div class="dwform"><label class="${isIn ? "gtxt" : "rtxt"}">${isIn ? "เงินที่เอาเข้า (Cash In)" : "เงินที่เอาออก (Cash Out)"}<input id="d_amt" type="number" step="any" min="0.01" class="n red" autofocus></label>
        <label>เหตุผล (<u>C</u>omment)<input id="d_note" maxlength="300" class="blue"></label></div>`,
      buttons: [{ label: "✖ Cancel", value: null }, { label: "✔ OK", value: true, cls: "p", submit: true }],
      onSubmit: (dlg) => send({ kind, amount: Number($("#d_amt", dlg).value), note: $("#d_note", dlg).value }),
    });
    if (r) { toast(isIn ? "บันทึกเงินเข้าแล้ว" : "บันทึกเงินออกแล้ว"); go(); }
  };
  const open4 = async () => {
    if (!(await confirmBox("เปิดลิ้นชักเพื่อแลกเงิน (ไม่เปลี่ยนยอดเงิน)?"))) return;
    try { await send({ kind: "exchange", note: "แลกเงิน" }); toast("บันทึกการเปิดลิ้นชักแลกเงินแล้ว"); go(); } catch (err) { toast(err.message, "err"); }
  };
  $("#o1").addEventListener("click", open1);
  $("#o2").addEventListener("click", () => inOut("in"));
  $("#o3").addEventListener("click", () => inOut("out"));
  $("#o4").addEventListener("click", open4);
  await load();
}

// ---------- Open Working Time (เปิดกะ), like SabuySoft ----------
const openShift = () => col("shifts").first(`user = ${q(auth.user.id)} && status = "open"`);
export async function renderOpen(app) {
  if (!auth.can("WorkingTimeOpen")) return (app.innerHTML = "<p>ไม่มีสิทธิ์เปิดกะ</p>");
  const cur = await openShift();
  if (cur) {
    app.innerHTML = `<div class="wtwin"><div class="wthead open">Open Working Time (เปิดกะ)</div><p>มีกะที่เปิดอยู่แล้ว ตั้งแต่ ${thDate(cur.opened_at)} ต้องปิดกะเดิมก่อนจึงจะเปิดกะใหม่ได้</p>
      <p class="wtbtns"><button type="button" id="go_close" class="okbtn">ไปหน้าปิดกะ</button><button type="button" id="b_cancel" class="cxbtn">⏻ Cancel</button></p></div>`;
    $("#go_close").addEventListener("click", () => (location.hash = "#/shift-close"));
    $("#b_cancel").addEventListener("click", () => (location.hash = "#/sell"));
    return;
  }
  const br = await workBranch();
  app.innerHTML = `<div class="wtwin"><div class="wttitle">Open Working Time (เปิดกะ) · ${esc(br?.name || "")}</div><div class="wthead open">Open Working Time (เปิดกะ)</div>
    <div class="vcap"><span><u>D</u>rawer Cash Check (กรุณาระบุจำนวนเงิน ที่มีอยู่ในลิ้นชัก)</span><span>1 รายการ</span></div>
    <div class="wtgrid"><table><thead><tr><th>ID เครื่อง</th><th class="n">เงินที่มีอยู่ในลิ้นชัก</th></tr></thead><tbody><tr><td class="n">1</td><td class="n"><input id="cash" type="number" step="any" min="0" value="0" class="n" autofocus></td></tr></tbody></table></div>
    <div class="wtsum"><span>รวมเงินที่มีอยู่ในลิ้นชัก</span><output id="tot" class="red">0</output></div>
    <p class="wtbtns"><button type="button" class="pinkbtn" disabled title="เปิดลิ้นชักผ่านเครื่องพิมพ์ยังไม่ได้ต่อในระบบเว็บ">Open <u>D</u>rawer (เปิดลิ้นชักเพื่อนับเงิน)</button><span class="sp"></span><button type="button" id="b_ok" class="okbtn">✔ <u>O</u>K</button><button type="button" id="b_cancel" class="cxbtn">⏻ <u>C</u>ancel</button></p></div>`;
  const tot = () => ($("#tot").textContent = fm(Number($("#cash").value) || 0));
  $("#cash").addEventListener("input", tot);
  $("#cash").select();
  $("#b_cancel").addEventListener("click", () => (location.hash = "#/sell"));
  const ok = async () => {
    try {
      await api("/pos/shifts/open", { method: "POST", body: { opening_cash: Number($("#cash").value) || 0, branch: br?.id } });
      toast("เปิดกะแล้ว", "ok");
      location.hash = "#/sell";
    } catch (err) {
      toast(err.message, "err");
    }
  };
  $("#b_ok").addEventListener("click", ok);
  $("#cash").addEventListener("keydown", (e) => e.key === "Enter" && ok());
}

// ---------- Close Working Time (ปิดกะ), like SabuySoft ----------
export async function renderClose(app) {
  if (!auth.can("WorkingTimeClose")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ปิดกะ</p>");
  const cur = await openShift();
  if (!cur) {
    app.innerHTML = `<div class="wtwin"><div class="wthead close">Close Working Time (ปิดกะ)</div><p>ยังไม่ได้เปิดกะ (ปิดกะได้เมื่อเปิดกะไว้ก่อนเท่านั้น)</p>
      <p class="wtbtns"><button type="button" id="go_open" class="okbtn">ไปหน้าเปิดกะ</button><button type="button" id="b_cancel" class="cxbtn">⏻ Cancel</button></p></div>`;
    $("#go_open").addEventListener("click", () => (location.hash = "#/shift-open"));
    $("#b_cancel").addEventListener("click", () => (location.hash = "#/sell"));
    return;
  }
  app.innerHTML = `<div class="wtwin"><div class="wttitle">Close Working Time (ปิดกะ) · เปิดกะเมื่อ ${thDate(cur.opened_at)}</div><div class="wthead close">Close Working Time (ปิดกะ)</div>
    <div class="vcap"><span><u>S</u>end Cash and Drawer Cash Check (กรุณาระบุยอดส่งเงินสด และ จำนวนเงินคงเหลือในลิ้นชัก)</span><span>1 รายการ</span></div>
    <div class="wtgrid"><table><thead><tr><th>ID เครื่อง</th><th class="n">ยอดส่งเงิน</th><th class="n">เงินคงเหลือในลิ้นชัก</th></tr></thead><tbody><tr><td class="n">1</td><td class="n"><input id="send" type="number" step="any" min="0" value="0" class="n" autofocus></td><td class="n"><input id="remain" type="number" step="any" min="0" value="0" class="n"></td></tr></tbody></table></div>
    <div class="wtsum"><span>รวมยอดส่งเงินสด</span><output id="tsend" class="red">0.00</output></div>
    <div class="wtsum"><span>รวมเงินคงเหลือในลิ้นชัก</span><output id="tremain" class="red">0.00</output></div>
    <p class="wtbtns"><button type="button" class="pinkbtn" disabled title="เปิดลิ้นชักผ่านเครื่องพิมพ์ยังไม่ได้ต่อในระบบเว็บ">Open <u>D</u>rawer (เปิดลิ้นชักเพื่อนับเงิน)</button><span class="sp"></span><button type="button" id="b_ok" class="okbtn">✔ <u>O</u>K</button><button type="button" id="b_cancel" class="cxbtn">⏻ <u>C</u>ancel</button></p></div>`;
  const tot = () => { $("#tsend").textContent = fm(Number($("#send").value) || 0); $("#tremain").textContent = fm(Number($("#remain").value) || 0); };
  ["#send", "#remain"].forEach((s) => $(s).addEventListener("input", tot));
  $("#send").select();
  $("#send").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#remain").focus(); $("#remain").select(); } });
  $("#b_cancel").addEventListener("click", () => (location.hash = "#/sell"));
  const ok = async () => {
    const send = Number($("#send").value) || 0;
    const remain = Number($("#remain").value) || 0;
    if (!(await confirmBox(`ปิดกะ: ยอดส่งเงิน ${fm(send)} · เงินคงเหลือในลิ้นชัก ${fm(remain)}?`, "ปิดกะ"))) return;
    try {
      const r = await api("/pos/shifts/close", { method: "POST", body: { send_cash: send, remain_cash: remain } });
      await dialog({ title: "ปิดกะแล้ว", body: `<p>เงินสดที่ควรมี <b>${fm(r.expected_cash)}</b> · นับได้ (ส่ง + คงเหลือ) <b>${fm(r.counted_cash)}</b></p><p style="font-size:22px">${r.difference === 0 ? "เงินตรง ✓" : r.difference < 0 ? `<span class="low">เงินขาด ${fm(-r.difference)}</span>` : `<span style="color:#06c">เงินเกิน ${fm(r.difference)}</span>`}</p>` });
      location.hash = auth.can("WorkingTimeDetail") ? "#/shifts" : "#/sell";
    } catch (err) {
      toast(err.message, "err");
    }
  };
  $("#b_ok").addEventListener("click", ok);
  $("#remain").addEventListener("keydown", (e) => e.key === "Enter" && ok());
}

// ---------- Working Time View (รายการ เปิด-ปิด กะ), like SabuySoft ----------
export async function renderView(app) {
  if (!auth.can("WorkingTimeDetail")) return (app.innerHTML = "<p>ไม่มีสิทธิ์ดูรายการกะ (Can Use Menu Working Time View)</p>");
  app.className = "full";
  const list = await branches();
  const here = await workBranch();
  const users = await col("users").all({ sort: "name", fields: "id,name" }).catch(() => []);
  const today = ymd();
  app.innerHTML = `<div class="bview ss">
    <div class="vtop"><div class="vfilter"><div class="vpane">
      <label>Open Working Time Officer (พนักงาน เปิดกะ)<select id="f_user"><option value="">- ทุกคน -</option>${users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select></label>
      <label>Branch Name (ชื่อสาขา)<select id="f_br">${auth.can("ViewOtherBranchReport") ? '<option value="">- ทุกสาขา -</option>' : ""}${list.map((b) => `<option value="${b.id}" ${b.id === here?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
      <label>Finish Status (สถานะการปิดกะ)<select id="f_st"><option value="">- ไม่ระบุสถานะการปิดกะ -</option><option value="open">ยังไม่ปิดกะ</option><option value="closed">ปิดกะแล้ว</option></select></label></div></div>
      <div class="vdate"><label>Start Date (ตั้งแต่วันที่) [เวลาเปิดกะ]<input type="date" id="from" value="${today}"></label><label>End Date (ถึงวันที่)<input type="date" id="to" value="${today}"></label></div></div>
    <div class="vcap"><span>Working Time (รายการกะ)</span><span id="cnt">0 รายการ</span></div>
    <div class="vgrid" id="grid"></div>
    <div class="vbtns"><span class="sp"></span><button type="button" id="b_search" class="ic">🔍 Search (ค้นหา)</button></div>
    <div class="vclose"><button type="button" id="b_close" class="closebtn">⏻ Close</button></div>
  </div>`;
  let page = 1;
  const day = (v, plus = 0) => q(new Date(new Date(v + "T00:00:00").getTime() + plus).toISOString().replace("T", " "));
  const diff = (v, show) => (show ? `<td class="n ${v < 0 ? "wneg" : v > 0 ? "wpos" : ""}">${fm(v)}</td>` : "<td></td>");
  async function load() {
    const parts = [`opened_at >= ${day($("#from").value)}`, `opened_at < ${day($("#to").value, 86400000)}`];
    if ($("#f_user").value) parts.push(`user = ${q($("#f_user").value)}`);
    if ($("#f_br").value) parts.push(`branch = ${q($("#f_br").value)}`);
    if ($("#f_st").value) parts.push(`status = ${q($("#f_st").value)}`);
    const r = await col("shifts").list({ filter: parts.join(" && "), sort: "-opened_at", page, perPage: 100, expand: "user,closed_by" });
    $("#cnt").textContent = `${r.totalItems} รายการ`;
    $("#grid").innerHTML = table(["Branch Name", "ID", "Finish", "เวลาเปิดกะ", "เวลาปิดกะ", "#เงินทอนเริ่มต้นที่ควรมี", "#เงินทอนตั้งต้นที่นับได้", "#ส่วนต่างเงินทอนเริ่มต้น (เกิน+/ขาด-)", "#รวมเงินเข้าลิ้นชัก", "#รวมเงินออกลิ้นชัก", "#ยอดส่งเงิน", "#เงินทอนที่ควรเหลือ", "#เงินทอนที่เหลือจริง", "#ส่วนต่างเงินทอนที่ควรเหลือ (เกิน+/ขาด-)", "#ยอดขายรวม", "#ยอดเงินสดที่ได้รับ", "#ยอด Credit Card ที่ได้รับ", "#ยอดเงินโอนที่ได้รับ", "#ยอดเช็คที่ได้รับ", "#ยอดขายเงินเชื่อ", "Create Officer (พนักงานเปิดกะ)", "Update Officer (พนักงานปิดกะ)"],
      r.items.map((s, k) => {
        const done = s.status === "closed";
        const inMoney = (s.cash_sales || 0) + (s.cash_in || 0);
        return `<tr class="${done ? "" : "wait"}"><td>${esc(branchName(list, s.branch))}</td><td class="n">${(r.page - 1) * 100 + k + 1}</td><td class="c">${done ? "✔" : ""}</td><td>${thDate(s.opened_at)}</td><td>${done ? thDate(s.closed_at) : ""}</td>
          <td class="n">${fm(s.expected_open || 0)}</td><td class="n">${fm(s.opening_cash || 0)}</td>${diff((s.opening_cash || 0) - (s.expected_open || 0), true)}
          <td class="n">${done ? fm(inMoney) : ""}</td><td class="n">${done ? fm(s.cash_out || 0) : ""}</td><td class="n">${done ? fm(s.send_cash || 0) : ""}</td>
          <td class="n">${done ? fm((s.expected_cash || 0) - (s.send_cash || 0)) : ""}</td><td class="n">${done ? fm(s.remain_cash || 0) : ""}</td>${diff(s.difference || 0, done)}
          <td class="n">${done ? fm(s.sales_total || 0) : ""}</td><td class="n">${done ? fm(s.cash_sales || 0) : ""}</td><td class="n">${done ? fm(s.card_total || 0) : ""}</td><td class="n">${done ? fm(s.transfer_total || 0) : ""}</td><td class="n">${done ? fm(s.cheque_total || 0) : ""}</td><td class="n">${done ? fm(s.credit_total || 0) : ""}</td>
          <td>${esc(s.expand?.user?.name || "")}</td><td>${esc(s.expand?.closed_by?.name || "")}</td></tr>`;
      }), "ไม่พบกะในช่วงนี้");
    $("#grid").appendChild(pager(r.page, r.totalPages, (n) => { page = n; return load(); }));
  }
  const go = () => { page = 1; load().catch((err) => toast(err.message, "err")); };
  $("#b_search").addEventListener("click", go);
  ["#f_user", "#f_br", "#f_st", "#from", "#to"].forEach((s) => $(s).addEventListener("change", go));
  $("#b_close").addEventListener("click", () => (location.hash = "#/sell"));
  await load();
}
