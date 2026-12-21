// The date and time of a program version (a GitHub commit), so a version can be named by when it was made,
// e.g. 2569-12-12-1123 (owner's ask: every version shows its date and time, same style as backup file names).
// A version's date never changes, so once found it is kept: in memory and in version-dates.json next to
// update.sh (kept across updates and restarts). New ones are asked from GitHub: first the branch's commit feed
// on github.com (no hourly limit), then api.github.com (60 questions an hour, then 403). Empty only when
// GitHub cannot be reached at all.
const FEED_LIMIT = 40;

function cacheFile() {
  return `${__hooks}/../version-dates.json`;
}

function readCache() {
  try {
    return JSON.parse(toString($os.readFile(cacheFile()))) || {};
  } catch (_) {
    return {};
  }
}

function keep(found) {
  const shas = Object.keys(found);
  if (!shas.length) return;
  shas.forEach((s) => $app.store().set("amnatpos.commitDate." + s, found[s]));
  try {
    const all = Object.assign(readCache(), found);
    $os.writeFile(cacheFile(), JSON.stringify(all), 0o644);
  } catch (_) {}
}

// github.com/<repo>/commits/<ref>.atom: the newest commits of the branch with their times
function fromFeed(repo, ref) {
  const res = $http.send({ url: `https://github.com/${repo}/commits/${ref}.atom`, method: "GET", headers: { "User-Agent": "AmnatPOS" }, timeout: 10 });
  if (res.statusCode !== 200) return {};
  const found = {};
  toString(res.body)
    .split("<entry>")
    .slice(1, FEED_LIMIT + 1)
    .forEach((e) => {
      const sha = (e.match(/Commit\/([0-9a-f]{40})</) || [])[1];
      const date = (e.match(/<updated>([^<]+)<\/updated>/) || [])[1];
      if (sha && date) found[sha] = new Date(date).toISOString();
    });
  return found;
}

function fromApi(repo, sha) {
  const res = $http.send({ url: `https://api.github.com/repos/${repo}/commits/${sha}`, method: "GET", headers: { Accept: "application/vnd.github+json", "User-Agent": "AmnatPOS" }, timeout: 10 });
  if (res.statusCode !== 200 || !res.json || !res.json.commit) return "";
  return String((res.json.commit.committer || res.json.commit.author || {}).date || "");
}

function commitDate(sha) {
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) return "";
  sha = sha.toLowerCase();
  const kept = $app.store().get("amnatpos.commitDate." + sha);
  if (kept) return kept;
  const match = (map) => map[sha] || Object.keys(map).filter((s) => s.indexOf(sha) === 0).map((s) => map[s])[0] || "";
  const cached = match(readCache());
  if (cached) {
    $app.store().set("amnatpos.commitDate." + sha, cached);
    return cached;
  }
  const repo = $os.getenv("AMNATPOS_UPDATE_REPO") || "Kanok-9799/AmnatPOS";
  const ref = $os.getenv("AMNATPOS_UPDATE_REF") || "main";
  try {
    const feed = fromFeed(repo, ref);
    keep(feed);
    const d = match(feed);
    if (d) return d;
  } catch (_) {}
  try {
    const d = fromApi(repo, sha);
    if (d) keep({ [sha]: d });
    return d;
  } catch (_) {
    return "";
  }
}

module.exports = { commitDate };
