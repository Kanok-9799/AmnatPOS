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
    // the version name carries the date and time of the version (owner's ask), read from GitHub
    const ver = require(`${__hooks}/lib/version.js`);
    const current = get("current"), latest = get("latest");
    return e.json(200, { supported: true, current, latest, current_date: ver.commitDate(current), latest_date: current === latest ? ver.commitDate(current) : ver.commitDate(latest), ref: get("ref"), raw: latest ? "" : out, autoUntil });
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

// Help > About AmnatPOS (like About SabuySoft): program version (VERSION file written by update.sh) and
// database version (the last migration that ran)
routerAdd(
  "GET",
  "/api/pos/about",
  (e) => {
    let version = "", versionDate = "";
    try {
      const f = `${__hooks}/../VERSION`;
      version = toString($os.readFile(f)).trim();
      versionDate = require(`${__hooks}/lib/version.js`).commitDate(version) || new Date($os.stat(f).modTime().unix() * 1000).toISOString();
    } catch (_) {}
    const rows = arrayOf(new DynamicModel({ file: "", applied: 0 }));
    $app.db().newQuery("SELECT file, applied FROM _migrations ORDER BY applied DESC, file DESC LIMIT 1").all(rows);
    const db = rows.length ? rows[0] : null;
    return e.json(200, { version, version_date: versionDate, db_version: db ? db.file.replace(/\.js$/, "") : "", db_date: db ? new Date(db.applied / 1000).toISOString() : "" });
  },
  $apis.requireAuth("users")
);

// Help > Update Detail: what changed in each version = the commits on GitHub (newest first)
routerAdd(
  "GET",
  "/api/pos/update/log",
  (e) => {
    const repo = $os.getenv("AMNATPOS_UPDATE_REPO") || "Kanok-9799/AmnatPOS";
    const ref = $os.getenv("AMNATPOS_UPDATE_REF") || "main";
    try {
      const res = $http.send({ url: `https://api.github.com/repos/${repo}/commits?sha=${encodeURIComponent(ref)}&per_page=40`, method: "GET", headers: { Accept: "application/vnd.github+json", "User-Agent": "AmnatPOS" }, timeout: 15 });
      if (res.statusCode !== 200) return e.json(200, { ok: false, error: "GitHub " + res.statusCode, items: [] });
      const items = (res.json || []).map((c) => ({ sha: String(c.sha || "").slice(0, 7), date: c.commit && c.commit.committer ? c.commit.committer.date : "", message: c.commit ? String(c.commit.message || "") : "" }));
      return e.json(200, { ok: true, items });
    } catch (err) {
      return e.json(200, { ok: false, error: String(err), items: [] });
    }
  },
  $apis.requireAuth("users")
);
