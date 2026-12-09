/// <reference path="../pb_data/types.d.ts" />
// Merge duplicate products (AmnatPOS, not in SabuySoft). Managers only.
// Every record that points at a merged product (bills, purchases, stock moves, lots, units, barcodes...) is moved to
// the product kept. Stock per branch is added up. The merged product stays, cancelled, with merged_into set, and its
// barcode becomes an extra barcode (join barcode) of the product kept, so scanning the old label still works.
// Products with different base units are never merged: their stock would not add up.

routerAdd(
  "POST",
  "/api/pos/products/merge",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth)) throw new ForbiddenError("รวมสินค้าได้เฉพาะผู้จัดการ");
    const body = e.requestInfo().body || {};
    const keepId = String(body.keep || "");
    const mergeIds = [...new Set((body.merge || []).map(String))].filter((x) => x && x !== keepId);
    if (!keepId || !mergeIds.length) throw new BadRequestError("เลือกสินค้าหลัก และสินค้าที่จะรวมอย่างน้อย 1 รายการ");
    const FILL = ["code", "barcode", "group", "brand", "main_supplier", "comment", "location"];
    const r4 = (n) => Math.round(n * 10000) / 10000;
    let moved = 0;
    $app.runInTransaction((tx) => {
      const keep = tx.findRecordById("products", keepId);
      if (keep.getString("merged_into")) throw new BadRequestError("สินค้าหลักถูกรวมเข้ากับรายการอื่นไปแล้ว");
      const unitOf = (p) => p.getString("unit").trim();
      const pCol = tx.findCollectionByNameOrId("products");
      const refs = [];
      for (const c of tx.findAllCollections()) {
        if (c.name === "products") continue;
        for (const f of c.fields) if (f.type() === "relation" && f.collectionId === pCol.id) refs.push([c.name, f.name]);
      }
      const SPECIAL = new Set(["branch_stock", "product_alerts", "product_units", "join_barcodes"]);
      const joinHas = (code) => {
        try {
          tx.findFirstRecordByData("join_barcodes", "barcode", code);
          return true;
        } catch (_) {
          return false;
        }
      };
      for (const id of mergeIds) {
        const o = tx.findRecordById("products", id);
        if (o.getString("merged_into")) throw new BadRequestError(`${o.getString("name")} ถูกรวมไปแล้ว`);
        if (unitOf(o) !== unitOf(keep)) throw new BadRequestError(`หน่วยไม่ตรงกัน: "${o.getString("name")}" (${unitOf(o)}) กับ "${keep.getString("name")}" (${unitOf(keep)}) รวมไม่ได้ เพราะสต็อกจะผิด`);
        // stock per branch: add up (one row per product and branch)
        for (const bs of tx.findRecordsByFilter("branch_stock", "product = {:id}", "", 0, 0, { id: o.id })) {
          let k = null;
          try {
            k = tx.findFirstRecordByFilter("branch_stock", "product = {:p} && branch = {:b}", { p: keep.id, b: bs.getString("branch") });
          } catch (_) {}
          if (k) {
            k.set("qty", r4(k.getFloat("qty") + bs.getFloat("qty")));
            k.set("reorder_point", Math.max(k.getFloat("reorder_point"), bs.getFloat("reorder_point")));
            tx.unsafeWithoutHooks().save(k);
            tx.unsafeWithoutHooks().delete(bs);
          } else {
            bs.set("product", keep.id);
            tx.unsafeWithoutHooks().save(bs);
          }
          moved++;
        }
        // stock alerts: one per product and branch; the kept product's own alert wins
        for (const a of tx.findRecordsByFilter("product_alerts", "product = {:id}", "", 0, 0, { id: o.id })) {
          let has = false;
          try {
            tx.findFirstRecordByFilter("product_alerts", "product = {:p} && branch = {:b}", { p: keep.id, b: a.getString("branch") });
            has = true;
          } catch (_) {}
          if (has) tx.unsafeWithoutHooks().delete(a);
          else {
            a.set("product", keep.id);
            tx.unsafeWithoutHooks().save(a);
          }
          moved++;
        }
        // units: a unit name the kept product already has is not added twice (its barcode is kept as a join barcode)
        const keepUnits = tx.findRecordsByFilter("product_units", "product = {:id}", "", 0, 0, { id: keep.id });
        for (const u of tx.findRecordsByFilter("product_units", "product = {:id}", "", 0, 0, { id: o.id })) {
          const same = keepUnits.find((k) => k.getString("name").trim() === u.getString("name").trim());
          if (same) {
            const bc = u.getString("barcode").trim();
            if (bc && !same.getString("barcode").trim()) {
              same.set("barcode", bc);
              tx.unsafeWithoutHooks().save(same);
            }
            tx.unsafeWithoutHooks().delete(u);
          } else {
            u.set("product", keep.id);
            u.set("use_default", false);
            tx.unsafeWithoutHooks().save(u);
          }
          moved++;
        }
        for (const j of tx.findRecordsByFilter("join_barcodes", "product = {:id}", "", 0, 0, { id: o.id })) {
          j.set("product", keep.id);
          tx.unsafeWithoutHooks().save(j);
          moved++;
        }
        // the old barcode keeps working: it becomes a join barcode of the kept product
        const obc = o.getString("barcode").trim();
        if (obc && obc !== keep.getString("barcode").trim() && !joinHas(obc)) {
          const j = new Record(tx.findCollectionByNameOrId("join_barcodes"));
          j.set("barcode", obc);
          j.set("product", keep.id);
          tx.save(j); // a new record needs the normal save, which gives it an id
        }
        // everything else (bills, purchases, stock moves, lots, loans, removed lines...) just points at the kept product
        for (const [colName, field] of refs) {
          if (SPECIAL.has(colName)) continue;
          for (const r of tx.findRecordsByFilter(colName, `${field} = {:id}`, "", 0, 0, { id: o.id })) {
            r.set(field, keep.id);
            tx.unsafeWithoutHooks().save(r);
            moved++;
          }
        }
        keep.set("stock_qty", r4(keep.getFloat("stock_qty") + o.getFloat("stock_qty")));
        for (const f of FILL) if (!keep.getString(f).trim() && o.getString(f).trim() && !(f === "barcode" && joinHas(o.getString(f).trim()))) keep.set(f, o.getString(f));
        o.set("active", false);
        o.set("merged_into", keep.id);
        o.set("stock_qty", 0);
        o.set("comment", `รวมเข้ากับ ${keep.getString("name")} (ID ${keep.getInt("legacy_pn")})${o.getString("comment") ? " · " + o.getString("comment") : ""}`.slice(0, 1000));
        tx.unsafeWithoutHooks().save(o);
      }
      keep.set("active", true);
      tx.unsafeWithoutHooks().save(keep);
    });
    return e.json(200, { ok: true, moved });
  },
  $apis.requireAuth("users")
);

// how many bill lines each product has, for the duplicate window (one query)
routerAdd(
  "POST",
  "/api/pos/products/sale-counts",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth)) throw new ForbiddenError("เฉพาะผู้จัดการ");
    const ids = ((e.requestInfo().body || {}).ids || []).map(String).filter((x) => /^[a-z0-9]{1,30}$/.test(x)).slice(0, 20000);
    const out = {};
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const params = {};
      chunk.forEach((id, k) => (params["c" + k] = id));
      const rows = arrayOf(new DynamicModel({ product: "", n: 0 }));
      $app
        .db()
        .newQuery(`SELECT product, COUNT(*) AS n FROM sale_items WHERE product IN (${chunk.map((_, k) => "{:c" + k + "}").join(",")}) GROUP BY product`)
        .bind(params)
        .all(rows);
      rows.forEach((r) => (out[r.product] = { n: r.n, b: "" }));
      // which branches hold the product (branch ids), so a branch 1 and a branch 2 record can be told apart
      const br = arrayOf(new DynamicModel({ product: "", codes: "" }));
      $app
        .db()
        .newQuery(`SELECT s.product AS product, GROUP_CONCAT(DISTINCT s.branch) AS codes FROM branch_stock s WHERE s.product IN (${chunk.map((_, k) => "{:c" + k + "}").join(",")}) GROUP BY s.product`)
        .bind(params)
        .all(br);
      br.forEach((r) => (out[r.product] = { n: out[r.product] ? out[r.product].n : 0, b: r.codes || "" }));
    }
    return e.json(200, out);
  },
  $apis.requireAuth("users")
);

// Delete junk products for good (AmnatPOS): only products already cancelled, whose name is exactly the one given
// (or every cancelled product with all: true),
// and that have no history at all (no bill, purchase, stock move, lot, loan, removed line, stock left, merged record).
// Their own units, extra barcodes, stock alerts and empty stock rows go with them. dry: true only counts.
// The database is backed up first. Admins only.
routerAdd(
  "POST",
  "/api/pos/products/purge",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    // permanent delete: admins only, like deleting a product record (products deleteRule)
    if (e.auth?.getString("role") !== "admin") throw new ForbiddenError("ลบสินค้าถาวรได้เฉพาะผู้ดูแลระบบ (admin)");
    const body = e.requestInfo().body || {};
    const name = String(body.name || "").trim();
    const all = body.all === true;
    if (!name && !all) throw new BadRequestError("ใส่ชื่อสินค้าที่จะลบ");
    const OWN = new Set(["product_units", "join_barcodes", "product_alerts", "branch_stock"]);
    const pCol = $app.findCollectionByNameOrId("products");
    const refs = [];
    for (const c of $app.findAllCollections()) {
      for (const f of c.fields) if (f.type() === "relation" && f.collectionId === pCol.id && !OWN.has(c.name)) refs.push([c.name, f.name]);
    }
    const rows = arrayOf(new DynamicModel({ id: "" }));
    if (all) $app.db().newQuery("SELECT id FROM products WHERE active = FALSE").all(rows);
    else $app.db().newQuery("SELECT id FROM products WHERE active = FALSE AND lower(trim(name)) = lower({:n})").bind({ n: name }).all(rows);
    const count = (sql, id) => {
      const r = new DynamicModel({ n: 0 });
      $app.db().newQuery(sql).bind({ id }).one(r);
      return r.n;
    };
    const ok = [];
    let kept = 0;
    for (const r of rows) {
      let used = refs.some(([t, f]) => count(`SELECT COUNT(*) AS n FROM ${t} WHERE ${f} = {:id}`, r.id) > 0);
      if (!used) used = count("SELECT COUNT(*) AS n FROM branch_stock WHERE product = {:id} AND qty != 0", r.id) > 0;
      if (used) kept++;
      else ok.push(r.id);
    }
    if (body.dry) return e.json(200, { found: rows.length, deletable: ok.length, kept });
    let backup = "";
    if (ok.length) backup = require(`${__hooks}/lib/backup.js`).backupNow(true);
    $app.runInTransaction((tx) => {
      for (const id of ok) {
        for (const t of OWN) for (const x of tx.findRecordsByFilter(t, "product = {:id}", "", 0, 0, { id })) tx.delete(x);
        tx.delete(tx.findRecordById("products", id));
      }
    });
    return e.json(200, { found: rows.length, deleted: ok.length, kept, backup });
  },
  $apis.requireAuth("users")
);
