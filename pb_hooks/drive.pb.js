/// <reference path="../pb_data/types.d.ts" />
// Backups to Google Drive without Terminal: File > Backup Database > เชื่อม Google Drive.
// Every hour the newest backup (daily one after 20:00, manual ones, the one before an update)
// is sent once to AmnatPOS/02-โปรเจกต์-AmnatPOS/backups-cloud through the owner's Apps Script.

cronAdd("amnatpos_drive_sync", "15 * * * *", () => {
  if ($os.getenv("AMNATPOS_ARCHIVE")) return;
  try {
    const drive = require(`${__hooks}/lib/drive.js`);
    const c = drive.load();
    if (!c.url) return;
    const r = drive.syncNow(false);
    if (!r.ok) $app.logger().error("drive backup failed", "error", r.error);
    else if (!r.skipped) $app.logger().info("drive backup sent", "file", r.last.file);
  } catch (err) {
    $app.logger().error("drive backup error", "error", String(err));
  }
});

routerAdd(
  "GET",
  "/api/pos/drive",
  (e) => {
    if (e.auth.getString("role") !== "admin") throw new ForbiddenError("เฉพาะผู้ดูแล");
    const c = require(`${__hooks}/lib/drive.js`).load();
    return e.json(200, { connected: !!c.url, url: c.url || "", last: c.last || null, error: c.error || "" });
  },
  $apis.requireAuth("users")
);

// the Apps Script text with this server's key filled in, for the owner to paste
routerAdd(
  "GET",
  "/api/pos/drive/script",
  (e) => {
    if (e.auth.getString("role") !== "admin") throw new ForbiddenError("เฉพาะผู้ดูแล");
    const c = require(`${__hooks}/lib/drive.js`).ensureKey();
    let src = "";
    for (const p of [`${__hooks}/lib/drive-backup.gs`]) {
      try {
        src = toString($os.readFile(p));
        break;
      } catch (err) {}
    }
    if (!src) throw new BadRequestError("ไม่พบไฟล์สคริปต์ drive-backup.gs");
    return e.json(200, { script: src.replace("__KEY__", c.key) });
  },
  $apis.requireAuth("users")
);

// save the web app URL, check it answers with the right key, then send the newest backup
routerAdd(
  "POST",
  "/api/pos/drive",
  (e) => {
    if (e.auth.getString("role") !== "admin") throw new ForbiddenError("เฉพาะผู้ดูแล");
    const drive = require(`${__hooks}/lib/drive.js`);
    const body = e.requestInfo().body || {};
    const c = drive.ensureKey();
    if (body.disconnect) {
      delete c.url;
      drive.save(c);
      return e.json(200, { ok: true });
    }
    const url = String(body.url || "").trim();
    if (url && !drive.URL_RE.test(url)) throw new BadRequestError("ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec");
    if (url) c.url = url;
    if (!c.url) throw new BadRequestError("วางลิงก์ Web app ก่อน");
    const ping = drive.send(c, "");
    if (!ping.ok) throw new BadRequestError("เชื่อมไม่สำเร็จ: " + (ping.error || "ไม่ทราบสาเหตุ"));
    c.last = Object.assign({}, c.last || {}, { folder: ping.folder });
    drive.save(c);
    const r = drive.syncNow(true);
    return e.json(200, { ok: r.ok, folder: ping.folder, last: r.last || null, error: r.error || "" });
  },
  $apis.requireAuth("users")
);
