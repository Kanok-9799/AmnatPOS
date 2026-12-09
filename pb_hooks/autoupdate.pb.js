/// <reference path="../pb_data/types.d.ts" />
// Auto update: like GitHub Pages, the live site follows GitHub by itself.
// Every 5 minutes the server asks GitHub for the latest commit of AMNATPOS_UPDATE_REF.
// When it is newer: back up the database, install the new code (update.sh apply, same as
// File > Update Program) and restart so new migrations run. Open pages reconnect on their own.
// Only while an admin has switched on "website being updated" (File > Update Program, turns itself off
// after 12 hours). Off when AMNATPOS_AUTO_UPDATE=0, in archive mode, or where update.sh is not installed.
cronAdd("amnatpos_auto_update", "*/5 * * * *", () => {
  if ($os.getenv("AMNATPOS_AUTO_UPDATE") === "0" || $os.getenv("AMNATPOS_ARCHIVE")) return;
  if (!require(`${__hooks}/lib/autoupdate.js`).until()) return;
  const script = `${__hooks}/../update.sh`;
  try {
    $os.stat(script);
  } catch (e) {
    return;
  }
  const log = $app.logger();
  try {
    const out = toString($os.cmd("bash", script, "check").combinedOutput()).trim();
    const get = (k) => ((out.match(new RegExp(k + "=(\\S+)")) || [])[1] || "");
    const cur = get("current");
    const latest = get("latest");
    if (!/^[0-9a-f]{40}$/.test(latest) || cur === latest) return;
    // back up only if the database changed since the last backup (an update changes the program, not the data)
    const bk = require(`${__hooks}/lib/backup.js`).backupIfChanged();
    const backup = (bk.skipped ? "unchanged, newest backup " : "") + bk.file;
    const res = toString($os.cmd("bash", script, "apply").combinedOutput()).trim();
    if (!/updated=/.test(res)) {
      log.error("auto update failed", "out", res.slice(-400));
      return;
    }
    log.info("auto update installed, restarting", "from", cur, "to", latest, "backup", backup);
    $app.restart();
  } catch (err) {
    log.error("auto update error", "error", String(err));
  }
});
