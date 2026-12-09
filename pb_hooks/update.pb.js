/// <reference path="../pb_data/types.d.ts" />
// File > Update Program: admins update the program from GitHub in the browser, no Terminal.
// Uses update.sh next to pb_hooks (installed by deploy/setup-server.sh on the cloud server).
// The database is backed up first and is not changed; the server restarts to run new migrations.

routerAdd(
  "GET",
  "/api/pos/update",
  (e) => {
    require(`${__hooks}/lib/perms.js`).need(e.auth, "UpdateProgram", "ไม่มีสิทธิ์อัปเดตโปรแกรม");
    const script = `${__hooks}/../update.sh`;
    try {
      $os.stat(script);
    } catch {
      return e.json(200, { supported: false });
    }
    const out = toString($os.cmd("bash", script, "check").combinedOutput()).trim();
    const get = (k) => ((out.match(new RegExp(k + "=(\\S+)")) || [])[1] || "");
    const autoUntil = require(`${__hooks}/lib/autoupdate.js`).until();
    return e.json(200, { supported: true, current: get("current"), latest: get("latest"), ref: get("ref"), raw: get("latest") ? "" : out, autoUntil });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "POST",
  "/api/pos/update",
  (e) => {
    require(`${__hooks}/lib/perms.js`).need(e.auth, "UpdateProgram", "ไม่มีสิทธิ์อัปเดตโปรแกรม");
    if ($os.getenv("AMNATPOS_ARCHIVE")) throw new BadRequestError("โหมดดูย้อนหลังอัปเดตไม่ได้");
    const script = `${__hooks}/../update.sh`;
    let backup = "";
    try {
      const bk = require(`${__hooks}/lib/backup.js`).backupIfChanged(); // skip when the data did not change
      backup = bk.file;
    } catch (err) {
      throw new BadRequestError("สำรองข้อมูลก่อนอัปเดตไม่สำเร็จ จึงยังไม่อัปเดต: " + err);
    }
    let out = "";
    try {
      out = toString($os.cmd("bash", script, "apply").combinedOutput()).trim();
    } catch (err) {
      throw new BadRequestError("อัปเดตไม่สำเร็จ: " + err);
    }
    if (!/updated=/.test(out)) throw new BadRequestError("อัปเดตไม่สำเร็จ: " + out.slice(-400));
    return e.json(200, { ok: true, backup, out });
  },
  $apis.requireAuth("users")
);

// switch "website being updated" on (auto update every 5 minutes, off by itself after 12 hours) or off
routerAdd(
  "POST",
  "/api/pos/update/auto",
  (e) => {
    require(`${__hooks}/lib/perms.js`).need(e.auth, "UpdateProgram", "ไม่มีสิทธิ์อัปเดตโปรแกรม");
    const on = !!(e.requestInfo().body || {}).on;
    return e.json(200, { autoUntil: require(`${__hooks}/lib/autoupdate.js`).set(on) });
  },
  $apis.requireAuth("users")
);

// restart so new migrations run; the connection drops, the page waits for /api/health and reloads
routerAdd(
  "POST",
  "/api/pos/restart",
  (e) => {
    require(`${__hooks}/lib/perms.js`).need(e.auth, "UpdateProgram", "ไม่มีสิทธิ์อัปเดตโปรแกรม");
    e.json(200, { ok: true });
    $app.restart();
  },
  $apis.requireAuth("users")
);
