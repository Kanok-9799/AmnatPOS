/// <reference path="../pb_data/types.d.ts" />
// Daily database backup, e.g. into a Google Drive for desktop folder:
//   set AMNATPOS_BACKUP_DIR=G:\My Drive\AmnatPOS\backups      (in start.bat)
// One file per day, made once after 20:00 Bangkok time; admins can also back up now.

cronAdd("amnatpos_daily_backup", "*/30 * * * *", () => {
  if ($os.getenv("AMNATPOS_ARCHIVE")) return;
  if (new Date(Date.now() + 7 * 3600000).getUTCHours() < 20) return;
  try {
    const file = require(`${__hooks}/lib/backup.js`).backupNow(false);
    if (file) console.log("AmnatPOS backup saved", file);
  } catch (err) {
    console.log("AmnatPOS backup failed", err);
  }
});

routerAdd(
  "POST",
  "/api/pos/backup",
  (e) => {
    if (e.auth.getString("role") !== "admin") throw new ForbiddenError("สำรองข้อมูลได้เฉพาะผู้ดูแล");
    return e.json(200, { file: require(`${__hooks}/lib/backup.js`).backupNow(true) });
  },
  $apis.requireAuth("users")
);
