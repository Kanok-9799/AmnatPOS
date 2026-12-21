// Database backup helper (required inside hook handlers).
// Folder: AMNATPOS_BACKUP_DIR (e.g. a Google Drive for desktop folder) or <app>/backups.
function backupDir() {
  return $os.getenv("AMNATPOS_BACKUP_DIR") || $app.dataDir() + "/../backups";
}

// File name has date and time (Bangkok, Buddhist year): amnatpos-2569-12-08-2030.db
// force=false (the automatic one after 20:00): skipped when tonight's file exists. Keeps the newest 60.
function backupNow(force) {
  const dir = backupDir();
  const t = new Date(Date.now() + 7 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  const day = `${t.getUTCFullYear() + 543}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
  if (!force) {
    try {
      const tonight = new RegExp(`^amnatpos-${day}(\\.db|-2[0-3])`);
      if ($os.readDir(dir).some((f) => tonight.test(f.name()))) return null;
    } catch (e) {}
  }
  let file = `${dir}/amnatpos-${day}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}.db`;
  try {
    $os.stat(file);
    file = `${dir}/amnatpos-${day}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}.db`;
  } catch (e) {}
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
  try {
    syncImages(dir);
  } catch (e) {
    console.log("image backup failed:", e);
  }
  return file;
}

// Product pictures live in pb_data/storage, not in the database file: copy the ones not copied yet to
// <backup folder>/images/<product id>/<file> (thumbnails are left out: PocketBase makes them again).
function syncImages(dir) {
  const colId = $app.findCollectionByNameOrId("products").id;
  const src = `${$app.dataDir()}/storage/${colId}`;
  let recs = [];
  try {
    recs = $os.readDir(src);
  } catch (e) {
    return 0;
  }
  let n = 0;
  for (const r of recs) {
    if (!r.isDir()) continue;
    for (const f of $os.readDir(`${src}/${r.name()}`)) {
      if (f.isDir()) continue;
      const to = `${dir}/images/${r.name()}/${f.name()}`;
      try {
        $os.stat(to);
        continue;
      } catch (e) {}
      $os.mkdirAll(`${dir}/images/${r.name()}`, 0o755);
      $os.writeFile(to, $os.readFile(`${src}/${r.name()}/${f.name()}`), 0o644);
      n++;
    }
  }
  return n;
}

// Before an update: back up only when the database changed since the newest backup.
// Unchanged means the newest backup already equals the database, so it still protects it.
// Returns { file, skipped }.
function backupIfChanged() {
  const mtime = (f) => {
    try {
      return $os.stat(f).modTime().unixMilli();
    } catch (e) {
      return 0;
    }
  };
  const db = $app.dataDir() + "/data.db";
  const dbTime = Math.max(mtime(db), mtime(db + "-wal"));
  const dir = backupDir();
  let newest = 0;
  let newestName = "";
  try {
    for (const f of $os.readDir(dir)) {
      const n = f.name();
      if (!/^amnatpos-\d{4}-\d{2}-\d{2}.*\.db$/.test(n)) continue;
      const t = mtime(`${dir}/${n}`);
      if (t > newest) {
        newest = t;
        newestName = n;
      }
    }
  } catch (e) {}
  if (newest && dbTime && dbTime <= newest) return { file: `${dir}/${newestName}`, skipped: true };
  return { file: backupNow(true), skipped: false };
}

module.exports = { backupDir, backupNow, backupIfChanged };
