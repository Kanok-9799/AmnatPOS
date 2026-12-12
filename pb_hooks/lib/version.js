// The date and time of a program version (a GitHub commit), so a version can be named by when it was made,
// e.g. 2569-12-12-1123 (owner's ask, same style as backup file names). Empty when GitHub cannot be reached.
function commitDate(sha) {
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) return "";
  const repo = $os.getenv("AMNATPOS_UPDATE_REPO") || "Kanok-9799/AmnatPOS";
  try {
    const res = $http.send({ url: `https://api.github.com/repos/${repo}/commits/${sha}`, method: "GET", headers: { Accept: "application/vnd.github+json", "User-Agent": "AmnatPOS" }, timeout: 10 });
    if (res.statusCode !== 200 || !res.json || !res.json.commit) return "";
    return String((res.json.commit.committer || res.json.commit.author || {}).date || "");
  } catch (_) {
    return "";
  }
}

module.exports = { commitDate };
