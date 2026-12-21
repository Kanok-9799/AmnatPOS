// Copy backups to the owner's Google Drive through a small Apps Script web app the owner deploys
// once (pb_hooks/lib/drive-backup.gs). No Google tokens on the server: the script runs as the owner and
// only accepts files that carry the shared key. Config lives in pb_data/drive.json (admins only).
function cfgFile() {
  return $app.dataDir() + "/drive.json";
}
function load() {
  try {
    return JSON.parse(toString($os.readFile(cfgFile())));
  } catch (e) {
    return {};
  }
}
function save(c) {
  $os.writeFile(cfgFile(), JSON.stringify(c), 0o600);
}
function ensureKey() {
  const c = load();
  if (!c.key) {
    c.key = $security.randomString(40);
    save(c);
  }
  return c;
}
const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

// POST {key, name, data(base64 gzip)} to the script; file="" only checks the connection.
function send(c, file) {
  const sh = [
    'set -euo pipefail; url="$1"; key="$2"; f="$3"; tmp="$(mktemp)"; trap \'rm -f "$tmp"\' EXIT',
    'if [ -n "$f" ]; then name="$(basename "$f").gz"; { printf \'{"key":"%s","name":"%s","data":"\' "$key" "$name"; gzip -c "$f" | base64 -w0; printf \'"}\'; } >"$tmp"',
    'else printf \'{"key":"%s"}\' "$key" >"$tmp"; fi',
    'curl -sSL --max-time 600 -H "Content-Type: application/json" --data-binary @"$tmp" "$url"',
  ].join("\n");
  const out = toString($os.cmd("bash", "-c", sh, "_", c.url, c.key, file || "").combinedOutput()).trim();
  let r;
  try {
    r = JSON.parse(out);
  } catch (e) {
    r = { ok: false, error: "Google ตอบกลับไม่ถูกต้อง: " + out.slice(0, 200) };
  }
  return r;
}

// newest backup file in the backup folder, or ""
function newestBackup() {
  const dir = require(`${__hooks}/lib/backup.js`).backupDir();
  try {
    const files = $os
      .readDir(dir)
      .map((f) => f.name())
      .filter((n) => /^amnatpos-\d{4}-\d{2}-\d{2}.*\.db$/.test(n))
      .sort();
    return files.length ? `${dir}/${files[files.length - 1]}` : "";
  } catch (e) {
    return "";
  }
}

// upload the newest backup if it was not uploaded yet; returns a status object
function syncNow(force) {
  const c = load();
  if (!c.url || !c.key) return { ok: false, error: "ยังไม่ได้เชื่อม Google Drive" };
  const file = newestBackup();
  if (!file) return { ok: false, error: "ยังไม่มีไฟล์สำรอง" };
  const st = $os.stat(file);
  const stamp = file + "@" + st.modTime().unix();
  if (!force && c.lastStamp === stamp) return { ok: true, skipped: true, last: c.last };
  const r = send(c, file);
  const now = new Date().toISOString();
  if (r.ok) {
    c.lastStamp = stamp;
    c.last = { at: now, file: file.split("/").pop() + ".gz", folder: r.folder || c.last?.folder || "" };
    c.error = "";
  } else {
    c.error = `${now} ${r.error || "ส่งไม่สำเร็จ"}`;
  }
  save(c);
  return r.ok ? { ok: true, last: c.last } : { ok: false, error: r.error };
}

module.exports = { load, save, ensureKey, send, syncNow, URL_RE };
