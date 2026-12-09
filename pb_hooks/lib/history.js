/// <reference path="../../pb_data/types.d.ts" />
// Edit history (Help > ประวัติการแก้ไขข้อมูล). Writes edit_logs rows for
//  - every add / change / delete made through the record API (products, customers, staff, settings ...), with each
//    changed field's old and new value;
//  - every POST to an AmnatPOS route (sell, edit or void a bill, buy, adjust or transfer stock, loans, merges ...),
//    with a short readable summary of what was sent.
// Superusers (the PocketBase back end and the SabuySoft importer) are not logged, so imports do not flood the list.

const SKIP_COLLS = ["edit_logs", "login_logs", "pos_removed_lines"];
const SKIP_FIELDS = ["id", "created", "updated", "ctime", "utime", "created_by", "updated_by", "tokenKey", "emailVisibility", "created_by_name"];
const MAX = 300;

const cut = (s) => {
  s = String(s == null ? "" : s);
  return s.length > MAX ? s.slice(0, MAX) + "…" : s;
};

function titleOf(rec) {
  if (!rec) return "";
  for (const k of ["doc_no", "name", "username", "code", "title", "key"]) {
    try {
      const v = rec.getString(k);
      if (v) return cut(k === "code" || k === "doc_no" ? v + (rec.getString("name") && k === "code" ? " " + rec.getString("name") : "") : v);
    } catch (_) {}
  }
  return rec.id;
}

function fieldValue(rec, f) {
  const t = f.type();
  const multi = (t === "relation" || t === "file" || t === "select") && f.maxSelect > 1;
  if (multi) return rec.getStringSlice(f.name).join(", ");
  return rec.getString(f.name);
}

// relation ids -> readable names (only for the few changed fields)
function names(app, f, v) {
  if (f.type() !== "relation" || !v) return v;
  return v
    .split(", ")
    .map((id) => {
      try {
        return titleOf(app.findRecordById(f.collectionId, id));
      } catch (_) {
        return id;
      }
    })
    .join(", ");
}

// one JSON object (e.g. staff rights): list the keys that changed
function jsonDiff(name, o, n, out) {
  let a, b;
  try { a = JSON.parse(o || "null"); b = JSON.parse(n || "null"); } catch (_) { a = b = null; }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = {};
    Object.keys(a).concat(Object.keys(b)).forEach((k) => (keys[k] = 1));
    Object.keys(keys).forEach((k) => {
      const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]);
      if (x !== y) out.push({ f: name + "." + k, o: cut(x === undefined ? "" : x), n: cut(y === undefined ? "" : y) });
    });
    return;
  }
  out.push({ f: name, o: cut(o), n: cut(n) });
}

// changes between two records (old may be null for a new record, neu null for a deleted one)
function diff(app, coll, old, neu, body) {
  const out = [];
  coll.fields.forEach((f) => {
    const t = f.type();
    if (SKIP_FIELDS.includes(f.name) || t === "autodate") return;
    if (t === "password") {
      if (neu && body && (body.password || body.newPassword)) out.push({ f: f.name, o: "", n: "(เปลี่ยนรหัสผ่าน)" });
      return;
    }
    const o = old ? fieldValue(old, f) : "";
    const n = neu ? fieldValue(neu, f) : "";
    if (o === n) return;
    if (t === "json") return jsonDiff(f.name, o, n, out);
    if (!old && (n === "" || n === "false" || n === "0")) return; // a new record: list only the filled fields
    if (!neu && (o === "" || o === "false" || o === "0")) return;
    out.push({ f: f.name, o: cut(names(app, f, o)), n: cut(names(app, f, n)) });
  });
  return out;
}

function actor(e) {
  const a = e.auth;
  if (!a || a.collection().name !== "users") return null;
  return a;
}

function write(app, a, row, ip) {
  const c = app.findCollectionByNameOrId("edit_logs");
  const r = new Record(c);
  if (a) {
    r.set("user", a.id);
    r.set("user_name", a.getString("name") || a.getString("username"));
    r.set("branch", a.getString("branch"));
  } else r.set("user_name", "(ไม่ได้ล็อกอิน)");
  Object.keys(row).forEach((k) => r.set(k, row[k]));
  r.set("ip", ip || "");
  r.set("private", !!(row.private || (a && a.getString("role") === "admin")));
  app.save(r);
}

// record API: call from onRecordCreateRequest / UpdateRequest / DeleteRequest around e.next()
function recordRequest(e, action) {
  const coll = e.collection;
  if (SKIP_COLLS.includes(coll.name) || coll.system || e.hasSuperuserAuth()) return e.next();
  const old = action === "create" ? null : e.record.original();
  e.next();
  try {
    const neu = action === "delete" ? null : e.record;
    const body = e.requestInfo().body || {};
    const changes = diff(e.app, coll, old, neu, body);
    if (action === "update" && !changes.length) return;
    const isAdminUser = coll.name === "users" && ((old && old.getString("role") === "admin") || (neu && neu.getString("role") === "admin"));
    write(e.app, actor(e), { action, coll: coll.name, rec: e.record.id, title: titleOf(neu || old), changes, private: isAdminUser }, e.realIP());
  } catch (err) {
    console.log("edit_logs: " + err);
  }
}

// AmnatPOS routes: readable labels
const OPS = [
  [/^\/api\/pos\/sales$/, "บันทึกบิลขาย / ใบส่งของ / ใบเสนอราคา", "sales"],
  [/^\/api\/pos\/sales\/([^/]+)\/void$/, "ยกเลิกบิลขาย", "sales"],
  [/^\/api\/pos\/purchases$/, "บันทึกบิลซื้อ", "purchases"],
  [/^\/api\/pos\/purchases\/([^/]+)\/void$/, "ยกเลิกบิลซื้อ", "purchases"],
  [/^\/api\/pos\/stock\/adjust$/, "ปรับสต็อก", "products"],
  [/^\/api\/pos\/stock\/transfer$/, "โอนสินค้าระหว่างสาขา", ""],
  [/^\/api\/pos\/loans$/, "ยืมสินค้า", "loans"],
  [/^\/api\/pos\/loans\/([^/]+)\/return$/, "คืนสินค้าที่ยืม", "loans"],
  [/^\/api\/pos\/loans\/([^/]+)\/settle$/, "ปิดยอดใบยืม", "loans"],
  [/^\/api\/pos\/customers\/merge$/, "รวมลูกค้าซ้ำ", "customers"],
  [/^\/api\/pos\/products\/merge$/, "รวมสินค้าซ้ำ", "products"],
  [/^\/api\/pos\/products\/purge$/, "ลบสินค้า", "products"],
  [/^\/api\/pos\/shifts\/open$/, "เปิดกะ", ""],
  [/^\/api\/pos\/shifts\/close$/, "ปิดกะ", ""],
  [/^\/api\/pos\/shifts\/cash$/, "นำเงินเข้า / ออกลิ้นชัก", ""],
  [/^\/api\/pos\/backup$/, "สำรองฐานข้อมูล", ""],
  [/^\/api\/pos\/update(\/auto)?$/, "อัปเดตโปรแกรม", ""],
  [/^\/api\/pos\/restart$/, "เริ่มระบบใหม่", ""],
  [/^\/api\/pos\/setup$/, "ตั้งค่าเริ่มต้นระบบ", ""],
  [/^\/api\/pos\/register$/, "สมัครเป็นพนักงาน", ""],
  [/^\/api\/pos\/first-password$/, "ตั้งรหัสผ่านครั้งแรก", ""],
];
const SKIP_OPS = [/\/sale-counts$/];
const REF = { product: "products", customer: "customers", supplier: "suppliers", branch: "branches", to_branch: "branches", from_branch: "branches", keep: "", replaces: "sales", from_quote: "sales" };
const SECRET = /pass|token|secret/i;
const SKIP_KEYS = ["mode", "terminal", "dry"];
const KEYS = {
  product: "สินค้า", qty: "จำนวน", pay_method: "ชำระ", date: "วันที่บิล", reason: "เหตุผล", customer: "ลูกค้า",
  customer_name: "ชื่อลูกค้า", supplier: "ผู้จำหน่าย", supplier_doc_no: "เลขที่บิลผู้จำหน่าย", branch: "สาขา",
  to_branch: "ไปสาขา", from_branch: "จากสาขา", note: "หมายเหตุ", comment: "หมายเหตุ", discount_pct: "ส่วนลด %",
  discount_cash: "ส่วนลด บาท", charge_pct: "ค่าบริการ %", type: "ประเภท", amount: "จำนวนเงิน", cash_received: "รับเงิน",
  credit_days: "เครดิต (วัน)", price_level: "ระดับราคา", vat_type: "ภาษี", keep: "เก็บไว้", merge: "รวมเข้า",
  replaces: "แก้บิล", from_quote: "จากใบเสนอราคา", counted_cash: "นับเงินได้", opening_cash: "เงินทอนตั้งต้น",
  borrower_name: "ผู้ยืม", due_date: "กำหนดคืน", po_no: "เลขที่ PO", name: "ชื่อ", username: "ชื่อผู้ใช้",
};

function name(app, coll, id) {
  try {
    return titleOf(app.findRecordById(coll, id));
  } catch (_) {
    return id;
  }
}

// a short readable summary of a route's request body
function summary(app, body, coll) {
  const parts = [];
  Object.keys(body || {}).forEach((k) => {
    const v = body[k];
    if (SECRET.test(k) || SKIP_KEYS.includes(k) || v === "" || v == null) return;
    const kl = KEYS[k] || k;
    if (k === "lines" && Array.isArray(v)) {
      const ls = v.slice(0, 30).map((l) => {
        const p = l && l.product ? name(app, "products", l.product) : (l && l.name) || "";
        const q = l && (l.qty != null ? l.qty : l.diff != null ? l.diff : "");
        return `${p} ${q}${l && l.unit ? " " + l.unit : ""}${l && l.price != null ? " @" + l.price : ""}`.trim();
      });
      parts.push(`รายการ ${v.length}: ${ls.join("; ")}${v.length > 30 ? ` (+${v.length - 30})` : ""}`);
      return;
    }
    const target = REF[k] !== undefined ? REF[k] || coll : k === "merge" ? coll : "";
    if (target && typeof v === "string") return parts.push(`${kl}: ${name(app, target, v)}`);
    if (target && Array.isArray(v)) return parts.push(`${kl}: ${v.slice(0, 20).map((id) => name(app, target, id)).join(", ")}${v.length > 20 ? ` (+${v.length - 20})` : ""}`);
    parts.push(`${kl}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
  });
  const s = parts.join(" · ");
  return s.length > 2000 ? s.slice(0, 2000) + "…" : s;
}

// router middleware: after a successful POST to /api/pos/*
function route(e) {
  const req = e.request;
  const path = req.url.path;
  if (req.method !== "POST" || !path.startsWith("/api/pos/") || SKIP_OPS.some((r) => r.test(path)) || e.hasSuperuserAuth()) return e.next();
  const body = e.requestInfo().body || {};
  e.next();
  try {
    const hit = OPS.find((o) => o[0].test(path));
    const coll = hit ? hit[2] : "";
    const m = hit ? path.match(hit[0]) : null;
    const a = actor(e);
    let rec = m && m[1] ? m[1] : coll === "products" && typeof body.product === "string" ? body.product : "";
    let op = hit ? hit[1] : path;
    let title = "";
    // the bill just saved (sell / buy): the newest one by this person
    if (!rec && a && (coll === "sales" || coll === "purchases" || coll === "loans")) {
      try {
        const r = e.app.findRecordsByFilter(coll, "user = {:u}", "-created", 1, 0, { u: a.id })[0];
        if (r) rec = r.id;
      } catch (_) {}
    }
    if (coll === "sales" && !m[1]) op = body.mode === "quote" ? "บันทึกใบเสนอราคา" : body.mode === "delivery" ? "บันทึกใบส่งของ" : "บันทึกบิลขาย";
    if (coll === "sales" && body.replaces) op = "แก้ไขบิล (บิลเดิม " + name(e.app, "sales", body.replaces) + ")";
    if (rec && coll) title = name(e.app, coll, rec);
    write(e.app, a, { action: "op", op, coll, rec, title, note: summary(e.app, body, coll), changes: [] }, e.realIP());
  } catch (err) {
    console.log("edit_logs: " + err);
  }
}

module.exports = { recordRequest, route, diff };
