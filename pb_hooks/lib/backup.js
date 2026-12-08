// Database backup helper (required inside hook handlers).
// Folder: AMNATPOS_BACKUP_DIR (e.g. a Google Drive for desktop folder) or <app>/backups.
function backupDir() {
  return $os.getenv("AMNATPOS_BACKUP_DIR") || $app.dataDir() + "/../backups";
}

// force=false: at most one file per day (amnatpos-2569-12-08.db). Keeps the newest 60.
function backupNow(force) {
  const dir = backupDir();
  const t = new Date(Date.now() + 7 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  const day = `${t.getUTCFullYear() + 543}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
  let file = `${dir}/amnatpos-${day}.db`;
  let exists = false;
  try {
    $os.stat(file);
    exists = true;
  } catch (e) {}
  if (exists && !force) return null;
  if (exists) file = `${dir}/amnatpos-${day}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}.db`;
  $os.mkdirAll(dir, 0o755);
  $app.db().newQuery("VACUUM INTO {:f}").bind({ f: file }).execute();
  const files = $os
    .readDir(dir)
    .map((f) => f.name())
    .filter((n) => /^amnatpos-\d{4}-\d{2}-\d{2}.*\.db$/.test(n))
    .sort();
  for (const n of files.slice(0, Math.max(0, files.length - 60))) {
    try {
      $os.remove(`${dir}/${n}`);
    } catch (e) {}
  }
  return file;
}

module.exports = { backupDir, backupNow };
