#!/usr/bin/env python3
"""
Import data from the old SabuySoft "NewStock" SQL Server database into AmnatPOS (PocketBase).

What is imported
  - product groups, brands, units, products (+ extra units with their barcodes and prices)
  - reorder points (Set Reorder Point / ProductAlert) of the imported branch
  - customers (+ shipping addresses, more contact names), suppliers (+ more contact names), services
  - staff (Officer) as users who log in with their old user name; they set a new password on first
    log in, after an admin gives each one a temporary password (SabuySoft passwords cannot be read back)
  - stock on hand as FIFO lots with their cost (ex VAT), one "opening" stock move per product
  - sale bills and buy bills of the last N days (default 365), current version only

Requirements
  pip install pymssql requests
  A PocketBase superuser:  pocketbase superuser upsert you@example.com YourPassword

Example
  python tools/import_sabuysoft.py --mssql-host localhost\\SQLEXPRESS --mssql-user sa --mssql-password ... \
      --pb-url http://127.0.0.1:8090 --pb-email you@example.com --pb-password YourPassword

The target must be empty (no products) unless --force is given.
Record ids are derived from the old numbers (e.g. product PN 4474 -> pn0000000004474) so a
second run with --force updates the same records instead of creating duplicates.
"""
import argparse
import datetime as dt
import getpass
import secrets
import sys
from collections import defaultdict

try:
    import pymssql
    import requests
except ImportError:
    sys.exit("ต้องติดตั้งก่อน: pip install pymssql requests")

TH = dt.timedelta(hours=7)  # SabuySoft stores Bangkok local time


ID_TAG = ""  # --id-tag: a second SabuySoft database (another branch) uses its own ids, e.g. "b2"


def rid(prefix, n):
    """15-char PocketBase id from a legacy number (pn0000000004474, or pnb200000004474 with --id-tag b2)."""
    p = prefix + ID_TAG
    return f"{p}{int(n):0{15 - len(p)}d}"


def s(v):
    return (v or "").strip() if isinstance(v, str) else ("" if v is None else str(v).strip())


def f(v):
    return float(v) if v is not None else 0.0


def utc(d):
    if not d:
        return ""
    return (d - TH).strftime("%Y-%m-%d %H:%M:%S.000Z")


class PB:
    def __init__(self, url, email, password, dry=False):
        self.url = url.rstrip("/")
        self.dry = dry
        self.s = requests.Session()
        r = self.s.post(f"{self.url}/api/collections/_superusers/auth-with-password", json={"identity": email, "password": password})
        if r.status_code != 200:
            sys.exit(f"เข้าสู่ระบบ PocketBase (superuser) ไม่ได้: {r.text}")
        self.s.headers["Authorization"] = r.json()["token"]
        # batch API is off by default; turn it on for a fast import
        self.s.patch(f"{self.url}/api/settings", json={"batch": {"enabled": True, "maxRequests": 500, "timeout": 60, "maxBodySize": 0}}).raise_for_status()

    def count(self, col):
        r = self.s.get(f"{self.url}/api/collections/{col}/records", params={"perPage": 1})
        r.raise_for_status()
        return r.json()["totalItems"]

    def first_id(self, col):
        r = self.s.get(f"{self.url}/api/collections/{col}/records", params={"perPage": 1, "sort": "created"})
        r.raise_for_status()
        items = r.json()["items"]
        return items[0]["id"] if items else None

    def ids(self, col):
        out, page = [], 1
        while True:
            r = self.s.get(f"{self.url}/api/collections/{col}/records", params={"perPage": 500, "page": page, "fields": "id"})
            r.raise_for_status()
            j = r.json()
            out += [x["id"] for x in j["items"]]
            if page >= j.get("totalPages", 1):
                return out
            page += 1

    def all(self, col, fields):
        out, page = [], 1
        while True:
            r = self.s.get(f"{self.url}/api/collections/{col}/records", params={"perPage": 500, "page": page, "fields": fields, "skipTotal": 0})
            r.raise_for_status()
            j = r.json()
            out += j["items"]
            if page >= j.get("totalPages", 1):
                return out
            page += 1

    def delete(self, col, ids):
        for i in range(0, len(ids), 200):
            reqs = [{"method": "DELETE", "url": f"/api/collections/{col}/records/{x}"} for x in ids[i : i + 200]]
            if reqs and not self.dry:
                r = self.s.post(f"{self.url}/api/batch", json={"requests": reqs})
                if r.status_code != 200:
                    sys.exit(f"ลบ {col} เดิมไม่สำเร็จ: {r.text[:2000]}")
        if ids:
            print(f"  ลบ {col} เดิมที่ผิด: {len(ids)}")

    def upsert(self, col, records, label=None):
        """Insert or update records (each must carry an id) in batches."""
        label = label or col
        done = 0
        for i in range(0, len(records), 200):
            chunk = records[i : i + 200]
            reqs = [{"method": "PUT", "url": f"/api/collections/{col}/records", "body": r} for r in chunk]
            if not self.dry:
                r = self.s.post(f"{self.url}/api/batch", json={"requests": reqs})
                if r.status_code != 200:
                    sys.exit(f"นำเข้า {label} ไม่สำเร็จ: {r.text[:2000]}")
            done += len(chunk)
            print(f"\r  {label}: {done}/{len(records)}", end="", flush=True)
        print()


def import_officers(pb, cur, branch_id, admins=(), ask_password=()):
    """Officer -> users. Log in name = Officer.UN. SabuySoft's Officer.PW cannot be turned back into the
    real password, so (owner's choice) a new staff user's password is their user name, as they log in the
    old way. Admins (--admin) get a random password + must_change_pw instead (or one typed with --ask-password).
    Re-running updates name/code only: role, branch, rights and password set in AmnatPOS are kept."""
    print("พนักงาน")
    offs = rows(cur, "SELECT OfficerNumber, OfficerCode, UN, Name, Tel, Mobile, Status FROM Officer")
    rights = {r["OfficerNumber"]: (r["allowed"], r["total"]) for r in rows(cur, "SELECT OfficerNumber, SUM(CASE WHEN AccessValue <> 0 THEN 1 ELSE 0 END) allowed, COUNT(*) total FROM AccessLevel GROUP BY OfficerNumber")}
    existing = {}
    page = 1
    while True:
        r = pb.s.get(f"{pb.url}/api/collections/users/records", params={"perPage": 500, "page": page, "fields": "id,username"}).json()
        existing.update({u["id"]: u.get("username", "") for u in r.get("items", [])})
        if page >= r.get("totalPages", 1):
            break
        page += 1
    taken = {un.lower(): uid for uid, un in existing.items() if un}
    reqs, skipped = [], []
    for o in offs:
        un = s(o["UN"])
        if not un or un.lower() == "admin":  # SabuySoft's built-in Admin: the shop already has its own admin
            continue
        uid = rid("us", o["OfficerNumber"])
        if taken.get(un.lower(), uid) != uid:
            skipped.append(un)
            continue
        body = {"name": s(o["Name"]) or un, "code": s(o["OfficerCode"])[:20], "legacy_no": o["OfficerNumber"]}
        if uid in existing:
            if un.lower() in admins:
                body["role"] = "admin"
            if un.lower() in ask_password and not pb.dry:
                pw = getpass.getpass(f"  ตั้งรหัสผ่านสำหรับ {un} (อย่างน้อย 8 ตัว): ")
                body.update({"password": pw, "passwordConfirm": pw, "must_change_pw": False})
            reqs.append({"method": "PATCH", "url": f"/api/collections/users/records/{uid}", "body": body})
        else:
            allowed, total = rights.get(o["OfficerNumber"], (0, 0))
            is_admin = un.lower() in admins
            # staff: password = user name (min 4, see migration 1765390000); admins: random until set
            pw = un if not is_admin and len(un) >= 4 else secrets.token_urlsafe(18)
            own = un.lower() in ask_password
            if own and not pb.dry:
                # typed by the person running the import, never stored in a file or on the command line
                pw = getpass.getpass(f"  ตั้งรหัสผ่านสำหรับ {un} (อย่างน้อย 8 ตัว): ")
            reqs.append({"method": "POST", "url": "/api/collections/users/records", "body": {
                **body, "id": uid, "username": un, "password": pw, "passwordConfirm": pw, "must_change_pw": not own and pw != un,
                # every right in SabuySoft -> manager (an admin can raise or lower it later)
                "role": "admin" if un.lower() in admins else "manager" if total and allowed == total else "cashier",
                "branch": branch_id, "active": o["Status"] is None,
            }})
    if reqs and not pb.dry:
        r = pb.s.post(f"{pb.url}/api/batch", json={"requests": reqs})
        if r.status_code != 200:
            sys.exit(f"นำเข้าพนักงานไม่สำเร็จ: {r.text[:2000]}")
    print(f"  พนักงาน: {len(reqs)} คน" + (f" (ข้าม {', '.join(skipped)}: ชื่อผู้ใช้ซ้ำกับคนอื่นในระบบใหม่)" if skipped else ""))
    print("  พนักงานใหม่: รหัสผ่าน = ชื่อผู้ใช้ (เข้าระบบแบบเดิม) · admin: ตั้งรหัสที่ ข้อมูล > Officer (พนักงาน)")


def rows(cur, sql, *params):
    cur.execute(sql, params)
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def main():
    ap = argparse.ArgumentParser(description="ย้ายข้อมูลจาก SabuySoft เข้า AmnatPOS")
    ap.add_argument("--mssql-host", default="localhost")
    ap.add_argument("--mssql-port", type=int, default=1433)
    ap.add_argument("--mssql-user", default="sa")
    ap.add_argument("--mssql-password", required=True)
    ap.add_argument("--mssql-db", default="NewStock")
    ap.add_argument("--pb-url", default="http://127.0.0.1:8090")
    ap.add_argument("--pb-email", required=True)
    ap.add_argument("--pb-password", required=True)
    ap.add_argument("--days", type=int, default=365, help="ย้ายบิลขาย/ซื้อย้อนหลังกี่วัน (ค่าเริ่มต้น 365)")
    ap.add_argument("--from-date", help="ย้ายบิลตั้งแต่วันที่ (YYYY-MM-DD ค.ศ.) ใช้แทน --days เช่นตอนทำไฟล์ปีเก่า")
    ap.add_argument("--to-date", help="ย้ายบิลถึงวันที่ (YYYY-MM-DD ค.ศ.)")
    ap.add_argument("--skip-stock", action="store_true", help="ไม่ย้ายสต็อกคงเหลือ (ใช้ตอนทำไฟล์ปีเก่า)")
    ap.add_argument("--force", action="store_true", help="นำเข้าซ้ำทับข้อมูลเดิม")
    ap.add_argument("--only-staff", action="store_true", help="นำเข้าเฉพาะพนักงาน (Officer) ใช้กับระบบที่ย้ายข้อมูลไปแล้ว")
    ap.add_argument("--admin", action="append", default=[], help="ชื่อผู้ใช้ใน SabuySoft ที่จะเป็นผู้ดูแลระบบ เช่น --admin judas2nd (ใส่ซ้ำได้)")
    ap.add_argument("--ask-password", action="append", default=[], help="ชื่อผู้ใช้ที่จะพิมพ์รหัสผ่านให้ตอนนำเข้า (ไม่ต้องตั้งใหม่ตอนเข้าครั้งแรก)")
    ap.add_argument("--branch-code", help="ฐานข้อมูลของอีกสาขา: รหัสสาขาใน AmnatPOS เช่น 02 (ไม่ใส่ = สาขาแรก)")
    ap.add_argument("--branch-name", help="ชื่อสาขาใน AmnatPOS เช่น สาขา 2")
    ap.add_argument("--id-tag", default="", help="ฐานข้อมูลของอีกสาขา: 2 ตัวอักษรใส่ใน id ไม่ให้ชนกับสาขาแรก เช่น b2")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    global ID_TAG
    ID_TAG = a.id_tag

    pb = PB(a.pb_url, a.pb_email, a.pb_password, a.dry_run)
    if a.only_staff:
        con = pymssql.connect(server=a.mssql_host, port=a.mssql_port, user=a.mssql_user, password=a.mssql_password, database=a.mssql_db, charset="UTF-8")
        import_officers(pb, con.cursor(), pb.first_id("branches"), {x.lower() for x in a.admin}, {x.lower() for x in a.ask_password})
        return
    if pb.count("products") and not a.force:
        sys.exit("ฐานข้อมูลปลายทางมีสินค้าอยู่แล้ว ถ้าต้องการนำเข้าซ้ำให้ใส่ --force")

    con = pymssql.connect(server=a.mssql_host, port=a.mssql_port, user=a.mssql_user, password=a.mssql_password, database=a.mssql_db, charset="UTF-8")
    cur = con.cursor()

    branch = rows(cur, "SELECT TOP 1 BranchNumber, Name, BranchName, RDBranchName, Address, Tel, TaxCode FROM Branch ORDER BY BranchNumber")
    # the old data goes into the shop's first branch (the one made by the setup page), so stock is not split by mistake
    if a.branch_code:
        # another branch's database: its own branch record, found or made by code
        r = pb.s.get(f"{pb.url}/api/collections/branches/records", params={"filter": f'code = "{a.branch_code}"', "perPage": 1}).json()["items"]
        branch_id = r[0]["id"] if r else rid("bh", int(a.branch_code) if a.branch_code.isdigit() else 2)
    else:
        branch_id = pb.first_id("branches") or rid("bh", branch[0]["BranchNumber"] if branch else 1)
    if branch:
        b = branch[0]
        pb.upsert("branches", [{"id": branch_id, "legacy_no": b["BranchNumber"], "code": a.branch_code or f"{b['BranchNumber']:02d}", "name": a.branch_name or s(b["BranchName"]) or s(b["Name"]) or "สำนักงานใหญ่", "rd_branch": s(b["RDBranchName"]), "address": s(b["Address"]), "tel": s(b["Tel"]), "tax_id": s(b["TaxCode"]), "active": True, "vat_registered": True}])

    # ---------- staff ----------
    import_officers(pb, cur, branch_id, {x.lower() for x in a.admin}, {x.lower() for x in a.ask_password})

    # ---------- master data ----------
    print("ข้อมูลหลัก")
    officer_ids = set(pb.ids("users"))

    def audit(x):
        """SabuySoft's Create/Update Officer and Time (CONumber, CTime, UONumber, UTime)."""
        by = lambda n: rid("us", n) if n and rid("us", n) in officer_ids else ""
        return {"created_by": by(x.get("CONumber")), "updated_by": by(x.get("UONumber")), "ctime": utc(x.get("CTime")), "utime": utc(x.get("UTime") or x.get("CTime"))}

    # Another branch's database going into a system that already has the first branch (--branch-code with --id-tag):
    # groups, brands, units, services and products that already exist (same barcode, or same name) are used as they are,
    # the rest are added. Customers, suppliers and bills of this branch are always its own records.
    norm = lambda v: " ".join(s(v).split()).lower()
    other = lambda r: ID_TAG and not r["id"][2:4] == ID_TAG  # a record of the first branch (not made by this import)
    def by_name(col):
        return {norm(r["name"]): r["id"] for r in pb.all(col, "id,name") if other(r)} if ID_TAG else {}

    groups = rows(cur, "SELECT * FROM ProductGroup")
    have = by_name("product_groups")
    gmap = {g["ID"]: have.get(norm(g["Name"])) or rid("gr", g["ID"]) for g in groups}
    pb.upsert("product_groups", [{"id": gmap[g["ID"]], "legacy_id": g["ID"], "name": s(g["Name"]) or f"กลุ่ม {g['ID']}", "active": g["Status"] is None, **audit(g)} for g in groups if gmap[g["ID"]] == rid("gr", g["ID"])], "กลุ่มสินค้า")
    group_ids = {g["ID"] for g in groups}
    brands = rows(cur, "SELECT * FROM Brand")
    have = by_name("brands")
    bmap = {b["ID"]: have.get(norm(b["Name"])) or rid("br", b["ID"]) for b in brands}
    pb.upsert("brands", [{"id": bmap[b["ID"]], "legacy_id": b["ID"], "name": s(b["Name"]) or f"ยี่ห้อ {b['ID']}", "active": b["Status"] is None, **audit(b)} for b in brands if bmap[b["ID"]] == rid("br", b["ID"])], "ยี่ห้อ")
    brand_ids = {b["ID"] for b in brands}

    unit_names = {s(u["UnitName"]) for u in rows(cur, "SELECT UnitName FROM Unit")}
    unit_names |= {s(u["SUnit"]) for u in rows(cur, "SELECT DISTINCT SUnit FROM Product")}
    unit_names |= {s(u["LUnit"]) for u in rows(cur, "SELECT DISTINCT LUnit FROM ProductUnit")}
    unit_names.discard("")
    have = {r["name"] for r in pb.all("units", "id,name") if other(r)} if ID_TAG else set()
    pb.upsert("units", [{"id": rid("un", i + 1), "name": n[:40]} for i, n in enumerate(sorted(unit_names)) if n[:40] not in have], "หน่วย")

    currency = {c["ID"]: s(c["Name"]) for c in rows(cur, "SELECT ID, Name FROM Currency")}
    sups = rows(cur, "SELECT * FROM Supplier")
    pb.upsert(
        "suppliers",
        [
            {
                "id": rid("su", x["SupplierNumber"]), "legacy_no": x["SupplierNumber"], "code": s(x["SupplierCode"]), "name": s(x["Name"]) or f"ผู้จำหน่าย {x['SupplierNumber']}",
                "rd_branch": s(x["RDBranchName"]), "contact": s(x["ContactName"]), "address": s(x["Address"]), "tel": s(x["Tel"]), "mobile": s(x["Mobile"]), "fax": s(x["Fax"]),
                "tax_id": s(x["TaxCode"])[:20], "credit_days": x["Credit"] or 0, "discount_pct": f(x["DiscountP"]), "active": x["Status"] is None,
                "po_limit": max(0, f(x["POCreditMoney"])), "advance_cn": f(x["AdvanceCN"]), "currency": currency.get(x["CurrencyID"], "บาท"), **audit(x),
            }
            for x in sups
        ],
        "ผู้จำหน่าย",
    )
    sup_ids = {x["SupplierNumber"] for x in sups}

    custs = rows(cur, "SELECT * FROM Customer")
    pb.upsert(
        "customers",
        [
            {
                "id": rid("cu", c["CustomerNumber"]), "legacy_no": c["CustomerNumber"], "code": s(c["CustomerCode"]), "barcode": s(c["Barcode"]),
                "name": s(c["Name"]) or f"ลูกค้า {c['CustomerNumber']}", "tax_id": s(c["TaxCode"])[:20], "rd_branch": s(c["RDBranchName"]), "contact": s(c["ContactName"]),
                "email": s(c["EMail"]) if "@" in s(c["EMail"]) else "", "address": s(c["Address"]) or s(c["StreetAddress"]), "sub_district": s(c["SubDistrict"]),
                "district": s(c["District"]), "province": s(c["Province"]), "zipcode": s(c["ZipCode"])[:10], "tel": s(c["Tel"]), "mobile": s(c["Mobile"]), "fax": s(c["Fax"]),
                "credit_days": c["Credit"] or 0, "credit_limit": max(0, c["LimitCreditMoney"] or 0), "discount_pct": f(c["DiscountP"]), "price_level": min(5, max(1, c["PriceType"] or 1)),
                "comment": s(c["Comment"]), "active": c["Status"] is None, "advance_cn": f(c["AdvanceCN"]), **audit(c),
            }
            for c in custs
        ],
        "ลูกค้า",
    )
    cust_ids = {c["CustomerNumber"] for c in custs}
    cust_name = {c["CustomerNumber"]: s(c["Name"]) for c in custs}
    # ShippingAddress.ID and the contact IDs count from 1 for each customer/supplier, so the record id uses both numbers
    pair = lambda parent, n: parent * 1000 + n
    addrs = rows(cur, "SELECT * FROM CustomerShippingAddress")
    keep = {rid("ca", pair(x["CustomerNumber"], x["ID"])) for x in addrs}
    # earlier versions used the ID alone, which mixed up addresses of different customers: remove those
    # (only this import's own ids: with --id-tag the first branch's addresses are never touched)
    mine = lambda i: i.startswith("ca") and (i[2:4] == ID_TAG if ID_TAG else i[2:].isdigit())
    pb.delete("customer_addresses", [i for i in pb.ids("customer_addresses") if mine(i) and i not in keep])
    pb.upsert(
        "customer_addresses",
        [
            {"id": rid("ca", pair(x["CustomerNumber"], x["ID"])), "legacy_id": x["ID"], "customer": rid("cu", x["CustomerNumber"]), "address": s(x["ShippingAddress"]), "use_default": x["UseDefault"] == 1, "active": x["Status"] is None, **audit(x)}
            for x in addrs
            if x["CustomerNumber"] in cust_ids
        ],
        "ที่อยู่จัดส่ง",
    )
    for table, col, parent, prefix, ids in (("SupplierContact", "supplier", "SupplierNumber", "sc", sup_ids), ("CustomerContact", "customer", "CustomerNumber", "cc", cust_ids)):
        pb.upsert(
            col + "_contacts",
            [
                {"id": rid(prefix, pair(x[parent], x["ID"])), "legacy_id": x["ID"], col: rid(col[:2], x[parent]), "name": s(x["Name"]) or "-", "active": x["Status"] is None, **audit(x)}
                for x in rows(cur, f"SELECT * FROM {table}")
                if x[parent] in ids
            ],
            "ผู้ติดต่อเพิ่มเติม",
        )
    svc = rows(cur, "SELECT * FROM Service")
    have = by_name("services")
    svc = [x for x in svc if norm(x["Name"]) not in have]
    pb.upsert(
        "services",
        [
            {
                "id": rid("sv", x["SVN"]), "legacy_id": x["SVN"], "name": s(x["Name"]) or f"บริการ {x['SVN']}", **{f"price{i}": f(x[f"Price{i}"]) for i in range(1, 6)},
                "group": gmap[x["GroupID"]] if x["GroupID"] in group_ids else "", "hot": x["HotProduct"] == 1, "active": x["Status"] is None, **audit(x),
            }
            for x in svc
        ],
        "บริการ",
    )

    # ---------- products ----------
    print("สินค้า")
    stock = rows(cur, "SELECT PN, BillType, BillNumber, Number, BuyPrice, PercentVat, CanUseTime FROM Stock WHERE Number <> 0")
    by_pn = defaultdict(list)
    for x in stock:
        by_pn[x["PN"]].append(x)
    last_cost = {}
    for pn, lots in by_pn.items():
        pos = [l for l in lots if f(l["Number"]) > 0]
        if pos:
            last_cost[pn] = f(max(pos, key=lambda l: l["CanUseTime"] or dt.datetime.min)["BuyPrice"])

    prods = rows(cur, "SELECT * FROM Product")
    # the same product already in the system (first branch): same main barcode, else same name
    pmap, old_total = {}, {}
    if ID_TAG:
        existing = [r for r in pb.all("products", "id,barcode,name,stock_qty") if other(r)]
        by_bc = {s(r["barcode"]): r for r in existing if s(r["barcode"])}
        by_nm = {norm(r["name"]): r for r in existing}
        for p in prods:
            r = by_bc.get(s(p["Barcode"])) if s(p["Barcode"]) else None
            r = r or by_nm.get(norm(p["Name"]))
            if r:
                pmap[p["PN"]] = r["id"]
                old_total[r["id"]] = r.get("stock_qty") or 0
        print(f"  สินค้าที่มีอยู่แล้ว (บาร์โค้ด/ชื่อตรงกัน): {len(pmap)} จาก {len(prods)}")
    P = lambda pn: pmap.get(pn) or rid("pn", pn)
    loc = {l["PN"]: s(l["Location"]) for l in rows(cur, "SELECT PN, Location FROM ProductLocation WHERE Status IS NULL AND Location IS NOT NULL")}
    pb.upsert(
        "products",
        [
            {
                "id": rid("pn", p["PN"]), "legacy_pn": p["PN"], "code": s(p["ProductCode"]), "barcode": s(p["Barcode"]), "name": s(p["Name"]) or f"สินค้า {p['PN']}",
                "unit": s(p["SUnit"])[:40], **{f"price{i}": f(p[f"Price{i}"]) for i in range(1, 6)}, "min_price": f(p["MinPrice"]), "std_cost": f(p["StandardCost"]),
                "last_buy_cost": last_cost.get(p["PN"], f(p["StandardCost"])), "stock_qty": round(sum(f(l["Number"]) for l in by_pn.get(p["PN"], [])), 4),
                "allow_decimal": p["AllowDecimal"] == 1, "vat": p["VatStatus"] != 0, "is_produced": p["FinishProduct"] == 1, "hot": p["HotProduct"] == 1,
                "active": p["Status"] is None, "group": gmap[p["GroupID"]] if p["GroupID"] in group_ids else "", "brand": bmap[p["BrandID"]] if p["BrandID"] in brand_ids else "",
                "comment": s(p["Comment"]), **{f"num_price{i}": f(p[f"NumPrice{i}"]) for i in range(2, 6)},
                "location": loc.get(p["PN"], ""),
            }
            for p in prods
            if p["PN"] not in pmap
        ],
        "สินค้า",
    )
    pn_ids = {p["PN"] for p in prods}
    pn_name = {p["PN"]: s(p["Name"]) for p in prods}
    pn_unit = {p["PN"]: s(p["SUnit"]) for p in prods}

    units = rows(cur, "SELECT * FROM ProductUnit WHERE Status IS NULL")
    pb.upsert(
        "product_units",
        [
            {
                "id": rid("pu", i + 1), "product": rid("pn", u["PN"]), "name": s(u["LUnit"])[:40], "factor": f(u["NumSPerLUnit"]) or 1, "barcode": s(u["Barcode"]),
                **{f"price{k}": f(u[f"Price{k}"]) for k in range(1, 6)}, "min_price": f(u["MinPrice"]),
                **{f"num_price{k}": f(u[f"NumPrice{k}"]) for k in range(2, 6)},
                "m_unit": s(u["MUnit"])[:40], "m_per_l": f(u["NumMPerLUnit"]), "use_default": u["UseDefault"] == 1,
            }
            for i, u in enumerate(units)
            if u["PN"] in pn_ids and u["PN"] not in pmap and s(u["LUnit"])
        ],
        "หน่วยขายอื่น",
    )
    jbs = rows(cur, "SELECT Barcode, PN FROM JoinBarcode WHERE Status IS NULL")
    seen = {r["barcode"] for r in pb.all("join_barcodes", "id,barcode") if other(r)} if ID_TAG else set()
    jrecs = []
    for i, j in enumerate(jbs):
        bc = s(j["Barcode"])
        if bc and j["PN"] in pn_ids and j["PN"] not in pmap and bc not in seen:
            seen.add(bc)
            jrecs.append({"id": rid("jb", i + 1), "product": rid("pn", j["PN"]), "barcode": bc[:100]})
    pb.upsert("join_barcodes", jrecs, "บาร์โค้ดร่วม")

    # ---------- stock on hand: FIFO lots ----------
    print("สต็อกคงเหลือ")
    lots, moves, bstock = [], [], []
    n = 0
    for pn, ls in by_pn.items():
        if pn not in pn_ids:
            continue
        net = round(sum(f(l["Number"]) for l in ls), 4)
        # keep the newest positive lots that add up to the net quantity (old negatives already used the oldest)
        keep, need = [], net
        for l in sorted([l for l in ls if f(l["Number"]) > 0], key=lambda l: l["CanUseTime"] or dt.datetime.min, reverse=True):
            if need <= 0:
                break
            q = min(need, f(l["Number"]))
            keep.append((l, q))
            need = round(need - q, 4)
        for l, q in reversed(keep):
            n += 1
            lots.append({
                "id": rid("lt", n), "product": P(pn), "branch": branch_id, "source": "import", "source_id": f"{l['BillType']}-{l['BillNumber']}",
                "doc_no": f"ยกมา {l['BillType']}-{l['BillNumber']}", "date": utc(l["CanUseTime"]), "qty_in": q, "qty_left": q, "unit_cost": f(l["BuyPrice"]), "vat_pct": f(l["PercentVat"]),
            })
        moves.append({
            "id": rid("mo", pn), "product": P(pn), "branch": branch_id, "type": "opening", "qty": net, "unit_cost": last_cost.get(pn, 0), "balance_after": net,
            "doc_no": "ยอดยกมาจาก SabuySoft", "note": f"นำเข้า {dt.date.today().isoformat()}",
        })
        bstock.append({"id": rid("bs", pn), "product": P(pn), "branch": branch_id, "qty": net})
    # several old products can be the same product in the system: one opening move and one branch row each
    if pmap:
        merged = {}
        for b in bstock:
            m = merged.setdefault(b["product"], {**b, "qty": 0})
            m["qty"] = round(m["qty"] + b["qty"], 4)
        bstock = list(merged.values())
        mv = {}
        for m in moves:
            x = mv.setdefault(m["product"], {**m, "qty": 0, "balance_after": 0})
            x["qty"] = x["balance_after"] = round(x["qty"] + m["qty"], 4)
        moves = list(mv.values())
    # a branch row made earlier (e.g. by a reorder point) keeps its id
    if not pb.dry:
        r = pb.all("branch_stock", "id,product,branch")
        held = {x["product"]: x["id"] for x in r if x["branch"] == branch_id}
        for b in bstock:
            b["id"] = held.get(b["product"], b["id"])
    if not a.skip_stock:
        pb.upsert("stock_lots", lots, "ล็อตสต็อก")
        pb.upsert("stock_moves", moves, "ยอดยกมา")
        if pmap:
            # this branch's earlier quantity (a re-run) comes off the total first
            prev = {x["product"]: x["qty"] for x in pb.all("branch_stock", "id,product,branch,qty") if x["branch"] == branch_id}
            net_of = {b["product"]: b["qty"] for b in bstock}
            reqs = [{"method": "PATCH", "url": f"/api/collections/products/records/{pid}", "body": {"stock_qty": round(old_total[pid] - prev.get(pid, 0) + net_of.get(pid, 0), 4)}}
                    for pid in set(pmap.values()) if pid in net_of or pid in prev]
            for i in range(0, len(reqs), 200):
                if not pb.dry:
                    r = pb.s.post(f"{pb.url}/api/batch", json={"requests": reqs[i : i + 200]})
                    if r.status_code != 200:
                        sys.exit(f"ปรับสต็อกรวมไม่สำเร็จ: {r.text[:2000]}")
        pb.upsert("branch_stock", bstock, "สต็อกสาขา")

    # ---------- Set Reorder Point (ProductAlert) of the imported branch ----------
    if branch:
        alerts = rows(cur, "SELECT * FROM ProductAlert WHERE BranchNumber = %s", branch[0]["BranchNumber"])
        pb.upsert(
            "product_alerts",
            [
                {
                    "id": rid("pa", x["PN"]), "product": P(x["PN"]), "branch": branch_id, "alert_qty": max(0, f(x["NumAlert"])), "must_have_qty": max(0, f(x["NumMustHave"])),
                    "cancelled": x["Status"] is not None, **audit(x),
                }
                for x in {P(x["PN"]): x for x in alerts if x["PN"] in pn_ids}.values()
            ],
            "จุดสั่งซื้อ",
        )

    # ---------- bills of the last N days ----------
    since = dt.datetime.fromisoformat(a.from_date) if a.from_date else dt.datetime.now() - dt.timedelta(days=a.days)
    until = dt.datetime.fromisoformat(a.to_date) + dt.timedelta(days=1) if a.to_date else dt.datetime.now() + dt.timedelta(days=1)
    print(f"บิลตั้งแต่ {since:%Y-%m-%d} ถึงก่อน {until:%Y-%m-%d}")
    sells = rows(cur, "SELECT * FROM Sell WHERE Status IS NULL AND DateTime >= %s AND DateTime < %s ORDER BY DateTime", since, until)
    keys = {(x["BranchNumber"], x["SellNumber"]) for x in sells}
    lines = [d for d in rows(cur, "SELECT * FROM SellD WHERE SellNumber IN (SELECT SellNumber FROM Sell WHERE Status IS NULL AND DateTime >= %s)", since) if (d["BranchNumber"], d["SellNumber"]) in keys]
    costs = defaultdict(float)  # (branch, sell, pn) -> FIFO cost from the old program
    for c in rows(cur, "SELECT BranchNumber, SellNumber, PN, Number, BuyPrice FROM SellStock WHERE SellNumber IN (SELECT SellNumber FROM Sell WHERE Status IS NULL AND DateTime >= %s)", since):
        costs[(c["BranchNumber"], c["SellNumber"], c["PN"])] += f(c["Number"]) * f(c["BuyPrice"])

    # Since 2563 SabuySoft bills almost never record payment (PayType 0, Paid 0), so the old
    # paid flag means nothing. Imported bills count as settled; credit days are kept for reference.
    def pay(x):
        if x["PayType"] == 4:
            return "transfer"
        return "credit" if (x["Credit"] or 0) > 0 else "cash"

    sale_recs = []
    for x in sells:
        bill = s(x["BillNumber"])
        cno = x["CustomerNumber"]
        disc_amt = f(x["DiscountMoney"]) or round(f(x["Money"]) * f(x["DCPercent"]) / 100 + f(x["DCCash"]), 2)
        sale_recs.append({
            "id": rid("sa", x["SellNumber"]), "legacy_id": x["SellNumber"], "branch": branch_id, "doc_no": bill,
            "doc_type": "sale_iv" if bill.startswith("IV") else "sale_abb" if bill.startswith("ABB") else "legacy_" + bill[:3].rstrip("0123456789"),
            "date": utc(x["DateTime"]), "customer": rid("cu", cno) if cno in cust_ids else "", "customer_name": cust_name.get(cno) or "เงินสด",
            "vat_type": "none" if not f(x["PercentVat"]) else ("exclude" if x["VatType"] == 0 else "include"), "vat_rate": f(x["PercentVat"]),
            "price_level": 1, "credit_days": x["Credit"] or 0, "due_date": utc(x["DateTime"] + dt.timedelta(days=x["Credit"] or 0)) if x["Credit"] else "",
            "po_no": s(x["PONumber"]), "comment": s(x["Comment"]), "subtotal": f(x["Money"]), "discount_pct": f(x["DCPercent"]), "discount_amt": disc_amt,
            "charge_pct": f(x["ChargePercent"]), "charge_amt": f(x["ChargeMoney"]), "before_vat": f(x["PriceBV"]), "vat_amt": f(x["PriceVat"]), "total": f(x["TotalPrice"]),
            "cost_total": round(f(x["PriceBV"]) - f(x["Profit"]), 2), "profit": f(x["Profit"]), "pay_method": pay(x), "cash_received": f(x["Cash"]), "change": 0,
            "paid": True, "paid_amt": f(x["TotalPrice"]), "status": "active", "edit_count": x["EditCount"] or 0,
        })
    pb.upsert("sales", sale_recs, "บิลขาย")

    item_recs = []
    seen_cost = set()
    for i, d in enumerate(lines):
        pn = d["PN"]
        is_p = d["Type"] != 2 and pn in pn_ids
        key = (d["BranchNumber"], d["SellNumber"], pn)
        cost = 0.0
        if is_p and key not in seen_cost:  # whole FIFO cost of that product in the bill goes on its first line
            cost = round(costs.get(key, 0.0), 2)
            seen_cost.add(key)
        factor = f(d["NumSPerLUnit"]) or 1
        item_recs.append({
            "id": rid("si", i + 1), "sale": rid("sa", d["SellNumber"]), "line": d["Item"] or i + 1, "kind": "product" if is_p else "text",
            "product": P(pn) if is_p else "", "name": (pn_name.get(pn) if is_p else "") or s(d["LineText"]) or "-", "unit": s(d["LUnit"]) or (pn_unit.get(pn, "") if is_p else ""),
            "factor": factor, "qty": f(d["Number"]), "base_qty": round(f(d["Number"]) * factor, 4) if is_p else 0, "price_before_disc": f(d["PriceBD"]),
            "disc_pct": f(d["DiscountP"]), "disc_amt": f(d["DiscountCash"]), "price": f(d["Price"]), "amount": f(d["SumPrice"]), "vat": d["VatStatus"] != 0,
            "cost": cost, "note": s(d["Comment"]),
        })
    pb.upsert("sale_items", item_recs, "รายการขาย")

    buys = rows(cur, "SELECT * FROM Buy WHERE Status IS NULL AND DateTime >= %s AND DateTime < %s ORDER BY DateTime", since, until)
    bkeys = {(x["BranchNumber"], x["BuyNumber"]) for x in buys}
    blines = [d for d in rows(cur, "SELECT * FROM BuyD WHERE BuyNumber IN (SELECT BuyNumber FROM Buy WHERE Status IS NULL AND DateTime >= %s)", since) if (d["BranchNumber"], d["BuyNumber"]) in bkeys]
    pb.upsert(
        "purchases",
        [
            {
                "id": rid("bu", x["BuyNumber"]), "legacy_id": x["BuyNumber"], "branch": branch_id, "doc_no": f"B{x['DocNumber'] or x['BuyNumber']}", "supplier_doc_no": s(x["BillNumber"]),
                "date": utc(x["DateTime"]), "tax_date": utc(x["DateTimeTax"] or x["DateTime"]), "supplier": rid("su", x["SupplierNumber"]) if x["SupplierNumber"] in sup_ids else "",
                "vat_type": "none" if not f(x["PercentVat"]) else ("exclude" if x["VatType"] == 0 else "include"), "vat_rate": f(x["PercentVat"]), "credit_days": x["Credit"] or 0,
                "subtotal": f(x["Money"]), "discount_pct": f(x["DCPercent"]), "discount_amt": round(f(x["Money"]) * f(x["DCPercent"]) / 100 + f(x["DCCash"]), 2),
                "before_vat": f(x["PriceBV"]), "vat_amt": round(f(x["TotalPrice"]) - f(x["PriceBV"]), 2), "total": f(x["TotalPrice"]), "paid": True, "paid_amt": f(x["TotalPrice"]),
                "status": "active", "comment": s(x["Comment"]),
            }
            for x in buys
        ],
        "บิลซื้อ",
    )
    pb.upsert(
        "purchase_items",
        [
            {
                "id": rid("bi", i + 1), "purchase": rid("bu", d["BuyNumber"]), "line": d["Item"] or i + 1, "product": P(d["PN"]), "name": pn_name.get(d["PN"]) or s(d["LineText"]),
                "unit": s(d["LUnit"]), "factor": f(d["NumSPerLUnit"]) or 1, "qty": f(d["Number"]), "base_qty": round(f(d["Number"]) * (f(d["NumSPerLUnit"]) or 1), 4),
                "price_before_disc": f(d["PriceBD"]), "disc_pct": f(d["DiscountP"]), "disc_amt": f(d["DiscountCash"]), "price": f(d["Price"]), "amount": f(d["SumPrice"]),
                "unit_cost": round(f(d["Price"]) / (f(d["NumSPerLUnit"]) or 1), 4),
            }
            for i, d in enumerate(blines)
            if d["PN"] in pn_ids
        ],
        "รายการซื้อ",
    )

    # settings: company from the old program, only if not set yet
    comp = rows(cur, "SELECT TOP 1 * FROM Company")
    if comp and not a.dry_run:
        c = comp[0]
        r = pb.s.get(f"{pb.url}/api/collections/settings/records", params={"perPage": 1}).json()["items"]
        body = {"company_name": s(c["Name"]), "company_address": s(c["Address"]), "company_tax_id": s(c["TaxCode"])[:20], "company_rd_branch": s(c["RDBranchName"]), "company_tel": s(c["Tel"])}
        if r and r[0].get("company_name") in ("", "ชื่อร้าน"):
            pb.s.patch(f"{pb.url}/api/collections/settings/records/{r[0]['id']}", json=body)
        elif not r:
            pb.s.post(f"{pb.url}/api/collections/settings/records", json={**body, "vat_rate": 7, "default_vat_type": "include", "allow_negative_stock": True})

    print(f"เสร็จ: สินค้า {len(prods)}, ลูกค้า {len(custs)}, ผู้จำหน่าย {len(sups)}, ล็อตสต็อก {len(lots)}, บิลขาย {len(sale_recs)}, บิลซื้อ {len(buys)}")


if __name__ == "__main__":
    main()
