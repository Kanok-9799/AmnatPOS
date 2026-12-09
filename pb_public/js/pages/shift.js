// Open / close working time and cash drawer
import { api, auth, col, q } from "../api.js";
import { $, esc, fm, thDate, table, dialog, toast, label } from "../ui.js";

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
