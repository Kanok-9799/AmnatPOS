// "Website being updated" switch (File > Update Program). While it is on, the server checks GitHub
// every 5 minutes and installs new versions by itself; off = no checks at all.
// Stored as a file next to update.sh (kept across updates): the time it switches itself off.
const HOURS = 12;
function flagFile() {
  return `${__hooks}/../autoupdate.until`;
}
// ms timestamp until which it is on, or 0 when off
function until() {
  try {
    const t = Number(toString($os.readFile(flagFile())).trim()) || 0;
    return t > Date.now() ? t : 0;
  } catch (e) {
    return 0;
  }
}
function set(on) {
  if (on) {
    const t = Date.now() + HOURS * 3600000;
    $os.writeFile(flagFile(), String(t), 0o644);
    return t;
  }
  try {
    $os.remove(flagFile());
  } catch (e) {}
  return 0;
}
module.exports = { until, set, HOURS };
