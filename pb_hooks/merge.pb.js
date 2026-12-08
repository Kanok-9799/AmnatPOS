/// <reference path="../pb_data/types.d.ts" />
// Merge duplicate customers: every record that points at a merged customer (bills, shipping addresses,
// contact names, and any collection added later) moves to the customer kept; the kept customer's empty
// fields are filled from the merged ones (newest first); the merged ones are cancelled with merged_into set.
routerAdd(
  "POST",
  "/api/pos/customers/merge",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth)) throw new ForbiddenError("รวมข้อมูลลูกค้าได้เฉพาะผู้จัดการ");
    const body = e.requestInfo().body || {};
    const keepId = String(body.keep || "");
    const mergeIds = [...new Set((body.merge || []).map(String))].filter((x) => x && x !== keepId);
    if (!keepId || !mergeIds.length) throw new BadRequestError("เลือกลูกค้าหลัก และลูกค้าที่จะรวมอย่างน้อย 1 ราย");
    const FILL = ["code", "barcode", "tax_id", "rd_branch", "contact", "email", "address", "sub_district", "district", "province", "zipcode", "tel", "mobile", "fax", "comment"];
    let moved = 0;
    $app.runInTransaction((tx) => {
      const keep = tx.findRecordById("customers", keepId);
      if (keep.getString("merged_into")) throw new BadRequestError("ลูกค้าหลักถูกรวมเข้ากับรายอื่นไปแล้ว");
      const others = mergeIds.map((id) => tx.findRecordById("customers", id));
      others.sort((a, b) => (b.getString("utime") || b.getString("updated")).localeCompare(a.getString("utime") || a.getString("updated")));
      // relation fields that point at customers, in every collection
      const custCol = tx.findCollectionByNameOrId("customers");
      const refs = [];
      for (const c of tx.findAllCollections()) {
        if (c.name === "customers") continue;
        for (const f of c.fields) if (f.type() === "relation" && f.collectionId === custCol.id) refs.push([c.name, f.name]);
      }
      for (const o of others) {
        if (o.getString("merged_into")) throw new BadRequestError(`${o.getString("name")} ถูกรวมไปแล้ว`);
        for (const [colName, field] of refs) {
          const rows = tx.findRecordsByFilter(colName, `${field} = {:id}`, "", 0, 0, { id: o.id });
          let next = 0;
          if (rows.length && (colName === "customer_addresses" || colName === "customer_contacts")) {
            for (const x of tx.findRecordsByFilter(colName, `${field} = {:id}`, "", 0, 0, { id: keep.id })) next = Math.max(next, x.getInt("legacy_id"));
          }
          for (const r of rows) {
            r.set(field, keep.id);
            if (colName === "customer_addresses") r.set("use_default", false);
            if (next || colName === "customer_addresses" || colName === "customer_contacts") r.set("legacy_id", ++next);
            tx.unsafeWithoutHooks().save(r);
            moved++;
          }
        }
        for (const f of FILL) if (!keep.getString(f).trim() && o.getString(f).trim()) keep.set(f, o.getString(f));
        o.set("active", false);
        o.set("merged_into", keep.id);
        o.set("comment", `รวมเข้ากับ ${keep.getString("name")} (ID ${keep.getInt("legacy_no")})${o.getString("comment") ? " · " + o.getString("comment") : ""}`.slice(0, 1000));
        o.set("updated_by", e.auth.id);
        o.set("utime", new DateTime());
        tx.unsafeWithoutHooks().save(o);
      }
      keep.set("active", true);
      keep.set("updated_by", e.auth.id);
      keep.set("utime", new DateTime());
      tx.unsafeWithoutHooks().save(keep);
    });
    return e.json(200, { ok: true, moved });
  },
  $apis.requireAuth("users")
);
