// Open / close working time and cash drawer
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, thDate, ymd, table, pager, dialog, toast, label, confirmBox } from "../ui.js";
import { workBranch, branches, branchName } from "../branch.js";

export async function render(app) {
  const load = async () => {
    const open = await col("shifts").first(`user = ${q(auth.user.id)} && status = "open"`);
    const history = await col("shifts").list({ filter: auth.can("WorkingTimeDetail") ? "" : `user = ${q(auth.user.id)}`, sort: "-opened_at", perPage: 30, expand: "user" });
    let current = "";
    if (open) {
      const [sales, moves] = await Promise.all([
        col("sales").all({ filter: `shift = ${q(open.id)} && status = "active"`, fields: "total,pay_method" }),
        col("cash_moves").all({ filter: `shift = ${q(open.id)}`, sort: "created" }),
      ]);
      const cash = sales.filter((s) => s.pay_method === "cash").reduce((a, s) => a + s.total, 0);
      const other = sales.filter((s) => s.pay_method !== "cash").reduce((a, s) => a + s.total, 0);
      const cin = moves.filter((m) => m.type === "in").reduce((a, m) => a + m.amount, 0);
      const cout = moves.filter((m) => m.type === "out").reduce((a, m) => a + m.amount, 0);
      current = `<div class="card"><h3>กะที่เปิดอยู่ (เปิดเมื่อ ${thDate(open.opened_at)})</h3>
        <div class="stats"><div class="stat"><span>เงินทอนตั้งต้น</span><b>${fm(open.opening_cash)}</b></div>
        <div class="stat"><span>ขายเงินสด (${sales.filter((s) => s.pay_method === "cash").length} บิล)</span><b>${fm(cash)}</b></div>
        <div class="stat"><span>ขายอื่นๆ (โอน/เชื่อ/บัตร)</span><b>${fm(other)}</b></div>
        <div class="stat"><span>นำเงินเข้า / ออก</span><b>${fm(cin)} / ${fm(cout)}</b></div>
        <div class="stat"><span>เงินสดที่ควรมีในลิ้นชัก</span><b>${fm(open.opening_cash + cash + cin - cout)}</b></div></div>
        ${moves.length ? table(["เวลา", "ประเภท", "#จำนวน", "หมายเหตุ"], moves.map((m) => `<tr><td>${thDate(m.created)}</td><td>${m.type === "in" ? "นำเงินเข้า" : "นำเงินออก"}</td><td class="n">${fm(m.amount)}</td><td>${esc(m.note)}</td></tr>`)) : ""}
        <p class="row" style="margin-top:10px"><button id="cin" class="auto">+ นำเงินเข้าลิ้นชัก</button><button id="cout" class="auto">− นำเงินออก</button><button id="close" class="p auto">ปิดกะ / นับเงิน</button></p></div>`;
    } else {
      current = `<div class="card"><h3>ยังไม่ได้เปิดกะ</h3><form id="openf" class="row"><label>เงินทอนตั้งต้นในลิ้นชัก<input name="opening_cash" type="number" step="any" min="0" value="0" required></label><button class="p auto">เปิดกะ</button></form></div>`;
    }
    app.innerHTML = `<h2>เปิด/ปิดกะ และลิ้นชักเงิน</h2>${current}<h3>ประวัติกะ</h3>
      ${table(["เปิด", "ปิด", "พนักงาน", "#ตั้งต้น", "#ขายเงินสด", "#ควรมี", "#นับได้", "#ขาด/เกิน", "สถานะ"], history.items.map((s) => `<tr><td>${thDate(s.opened_at)}</td><td>${thDate(s.closed_at)}</td><td>${esc(s.expand?.user?.name || "")}</td><td class="n">${fm(s.opening_cash)}</td><td class="n">${fm(s.cash_sales)}</td><td class="n">${fm(s.expected_cash)}</td><td class="n">${fm(s.counted_cash)}</td><td class="n ${s.difference < 0 ? "low" : ""}">${s.status === "closed" ? fm(s.difference) : ""}</td><td>${s.status === "open" ? "เปิดอยู่" : "ปิดแล้ว"}</td></tr>`))}`;

    $("#openf")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/pos/shifts/open", { method: "POST", body: { opening_cash: Number(e.target.opening_cash.value) } });
        toast("เปิดกะแล้ว");
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    });
    const cashMove = async (type) => {
      const ok = await dialog({
        title: type === "in" ? "นำเงินเข้าลิ้นชัก" : "นำเงินออกจากลิ้นชัก",
        body: `<label>จำนวนเงิน<input name="amount" type="number" step="any" min="0.01" required autofocus></label><label>หมายเหตุ<input name="note"></label>`,
        buttons: [{ label: "ยกเลิก", value: null }, { label: "บันทึก", value: true, cls: "p", submit: true }],
        onSubmit: (dlg) => api("/pos/shifts/cash", { method: "POST", body: { type, amount: Number($("[name=amount]", dlg).value), note: $("[name=note]", dlg).value } }).then(() => true),
      });
      if (ok) load();
    };
    $("#cin")?.addEventListener("click", () => cashMove("in"));
    $("#cout")?.addEventListener("click", () => cashMove("out"));
    $("#close")?.addEventListener("click", async () => {
      const r = await dialog({
        title: "ปิดกะ",
        body: `<label>นับเงินสดในลิ้นชักได้<input name="counted" type="number" step="any" min="0" required autofocus style="font-size:24px"></label><label>หมายเหตุ<input name="comment"></label>`,
        buttons: [{ label: "ยกเลิก", value: null }, { label: "ปิดกะ", value: true, cls: "p", submit: true }],
        onSubmit: (dlg) => api("/pos/shifts/close", { method: "POST", body: { counted_cash: Number($("[name=counted]", dlg).value), comment: $("[name=comment]", dlg).value } }),
      });
      if (r) {
        await dialog({ title: "ปิดกะแล้ว", body: `<p>ควรมี <b>${fm(r.expected_cash)}</b> · นับได้ <b>${fm(r.counted_cash)}</b></p><p style="font-size:22px">${r.difference === 0 ? "เงินตรง ✓" : r.difference < 0 ? `<span class="low">ขาด ${fm(-r.difference)}</span>` : `เกิน ${fm(r.difference)}`}</p>` });
        load();
      }
    });
  };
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
