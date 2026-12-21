/// <reference path="../pb_data/types.d.ts" />
// Yearly database files ("ปีละ 1 ไฟล์").
//
// Close a year (run on the shop PC, server may keep running).
// Files go to AMNATPOS_ARCHIVE_DIR (e.g. a Google Drive folder) or <app>/archive:
//     pocketbase close-year 2569
//   1. copies the whole database to archive/2569/data.db (SQLite VACUUM INTO, consistent copy)
//   2. removes 2569 bills, stock moves, shifts and logs from the working database,
//      keeping unpaid credit bills so they can still be collected, and writes a
//      "ยอดยกมา" stock move per product with its balance on 1 Jan.
//
// Look at an old year (read only):  start-archive.bat 2569   (sets AMNATPOS_ARCHIVE=2569)
//   On start the archive trims itself to that year only.

routerAdd("GET", "/api/pos/info", (e) => {
  let updating = 0;
  try {
    updating = require(`${__hooks}/lib/autoupdate.js`).until();
  } catch (err) {}
  return e.json(200, { archive: $os.getenv("AMNATPOS_ARCHIVE") || "", updating });
});

// archive databases are read only for everyone except superusers (used by the importer)
routerUse((e) => {
  const year = $os.getenv("AMNATPOS_ARCHIVE");
  if (!year || e.request.method === "GET" || e.request.method === "HEAD" || e.request.method === "OPTIONS") return e.next();
  const path = e.request.url.path;
  if (path.endsWith("/auth-with-password") || path.endsWith("/auth-refresh") || path.startsWith("/api/batch") || e.hasSuperuserAuth()) return e.next();
  throw new ForbiddenError("ฐานข้อมูลปี " + year + " เปิดดูได้อย่างเดียว");
});

onBootstrap((e) => {
  e.next();
  const year = parseInt($os.getenv("AMNATPOS_ARCHIVE") || "0");
  if (year > 2400) {
   try {
    const ce = year - 543;
    const iso = (ms) => new Date(ms).toISOString().replace("T", " ");
    const start = iso(Date.UTC(ce, 0, 1) - 7 * 3600000);
    const end = iso(Date.UTC(ce + 1, 0, 1) - 7 * 3600000);
    const out = "(date < {:s} OR date >= {:e})";
    const run = (sql) => $app.db().newQuery(sql).bind({ s: start, e: end }).execute();
    run("DELETE FROM sale_items WHERE sale IN (SELECT id FROM sales WHERE " + out + ")");
    run("DELETE FROM sales WHERE " + out);
    run("DELETE FROM purchase_items WHERE purchase IN (SELECT id FROM purchases WHERE " + out + ")");
    run("DELETE FROM purchases WHERE " + out);
    for (const t of ["stock_moves", "pos_removed_lines", "login_logs", "cash_moves"]) {
      run("DELETE FROM " + t + " WHERE (created < {:s} OR created >= {:e}) AND NOT (" + (t === "stock_moves" ? "type = 'opening' AND created < {:s}" : "0") + ")");
    }
    run("DELETE FROM shifts WHERE opened_at < {:s} OR opened_at >= {:e}");
    // staff log in to an old year with their current user name and password:
    // start-archive.bat passes the working database (AMNATPOS_MAIN_DB) and its users are copied in
    const main = $os.getenv("AMNATPOS_MAIN_DB");
    if (main) {
      try {
        $os.stat(main);
        const db = $app.db();
        const out = arrayOf(new DynamicModel({ name: "" }));
        db.newQuery("SELECT name FROM pragma_table_info('users')").all(out);
        const cols = out.map((c) => "[" + c.name + "]").join(",");
        // one statement list, so ATTACH and the copy run on the same pooled connection
        const path = "'" + main.replace(/'/g, "''") + "'";
        db.newQuery("ATTACH DATABASE " + path + " AS m; INSERT OR REPLACE INTO main.users (" + cols + ") SELECT " + cols + " FROM m.users; DETACH DATABASE m;").execute();
        console.log("archive: staff accounts copied from " + main);
      } catch (err) {
        console.log("archive: could not copy staff accounts", err);
      }
    }
    console.log("AmnatPOS archive " + year + " ready (read only)");
   } catch (err) {
    console.log("archive trim skipped (new database?)", err);
   }
  }
});

$app.rootCmd.addCommand(
  new Command({
    use: "close-year",
    short: "ปิดปี: เก็บข้อมูลปีนั้นเป็นไฟล์ archive/<ปี พ.ศ.>/data.db แล้วลบออกจากฐานข้อมูลปัจจุบัน",
    run: (cmd, args) => {
      const be = parseInt(args[0] || "0");
      if (!(be > 2400)) throw new Error("ใส่ปี พ.ศ. เช่น pocketbase close-year 2569");
      const ce = be - 543;
      const cutoffMs = Date.UTC(ce + 1, 0, 1) - 7 * 3600000; // 1 Jan next year, Bangkok
      if (Date.now() < cutoffMs) throw new Error("ยังไม่สิ้นปี " + be + " (ปิดปีได้ตั้งแต่ 1 ม.ค. " + (be + 1) + ")");
      const cutoff = new Date(cutoffMs).toISOString().replace("T", " ");
      const dir = ($os.getenv("AMNATPOS_ARCHIVE_DIR") || $app.dataDir() + "/../archive") + "/" + be;
      const file = dir + "/data.db";
      try {
        $os.stat(file);
        throw new Error("มีไฟล์ " + file + " อยู่แล้ว ปีนี้ปิดไปแล้ว");
      } catch (err) {
        if (String(err).includes("ปิดไปแล้ว")) throw err;
      }
      $os.mkdirAll(dir, 0o755);
      console.log("กำลังคัดลอกฐานข้อมูลไป " + file);
      $app.db().newQuery("VACUUM INTO {:f}").bind({ f: file }).execute();

      $app.runInTransaction((tx) => {
        // stock balance of each product in each branch at the cutoff, from its last move before it
        const bal = arrayOf(new DynamicModel({ product: "", branch: "", balance: -0, cost: -0 }));
        tx.db()
          .newQuery(
            "SELECT m.product AS product, m.branch AS branch, m.balance_after AS balance, m.unit_cost AS cost FROM stock_moves m " +
              "WHERE m.created < {:c} AND m.created = (SELECT MAX(x.created) FROM stock_moves x WHERE x.product = m.product AND x.branch = m.branch AND x.created < {:c}) GROUP BY m.product, m.branch"
          )
          .bind({ c: cutoff })
          .all(bal);
        const q = (sql) => tx.db().newQuery(sql).bind({ c: cutoff }).execute();
        const keepUnpaid = "NOT (status = 'active' AND paid = 0)";
        q("DELETE FROM sale_items WHERE sale IN (SELECT id FROM sales WHERE date < {:c} AND " + keepUnpaid + ")");
        q("DELETE FROM sales WHERE date < {:c} AND " + keepUnpaid);
        q("DELETE FROM purchase_items WHERE purchase IN (SELECT id FROM purchases WHERE date < {:c} AND " + keepUnpaid + ")");
        q("DELETE FROM purchases WHERE date < {:c} AND " + keepUnpaid);
        q("DELETE FROM stock_moves WHERE created < {:c}");
        q("DELETE FROM stock_lots WHERE qty_left = 0 AND date < {:c}");
        q("DELETE FROM cash_moves WHERE created < {:c}");
        q("DELETE FROM shifts WHERE status = 'closed' AND opened_at < {:c}");
        q("DELETE FROM pos_removed_lines WHERE created < {:c}");
        q("DELETE FROM login_logs WHERE created < {:c}");
        const movesCol = tx.findCollectionByNameOrId("stock_moves");
        for (const b of bal) {
          if (!b.balance) continue;
          const m = new Record(movesCol);
          m.load({ product: b.product, branch: b.branch, type: "opening", qty: b.balance, unit_cost: b.cost, balance_after: b.balance, doc_no: "ยอดยกมา " + (be + 1), note: "ปิดปี " + be });
          tx.save(m);
        }
        // the opening moves must sort before every move of the new year
        tx.db().newQuery("UPDATE stock_moves SET created = {:t}, updated = {:t} WHERE type = 'opening' AND doc_no = {:d}").bind({ t: new Date(cutoffMs - 1000).toISOString().replace("T", " "), d: "ยอดยกมา " + (be + 1) }).execute();
        console.log("ยอดยกมา " + bal.length + " สินค้า");
      });
      $app.vacuum();
      console.log("ปิดปี " + be + " เสร็จ ไฟล์อยู่ที่ " + file);
    },
  })
);
