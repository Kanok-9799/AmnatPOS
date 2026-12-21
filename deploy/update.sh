#!/usr/bin/env bash
# AmnatPOS: update the program from GitHub without Terminal.
# Started by the server (File > Update Program, admins only) as the amnatpos user.
#   update.sh check   -> prints "current=<sha> latest=<sha>"
#   update.sh apply   -> downloads the latest code of AMNATPOS_UPDATE_REF and replaces
#                        pb_hooks, pb_migrations, pb_public (old copy kept in $APP/prev)
# The database is not touched. The server restarts afterwards to run new migrations.
set -euo pipefail

APP="$(cd "$(dirname "$0")" && pwd)"
REPO="${AMNATPOS_UPDATE_REPO:-Kanok-9799/AmnatPOS}"
REF="${AMNATPOS_UPDATE_REF:-main}"
CUR="$(cat "$APP/VERSION" 2>/dev/null || echo unknown)"

# the newest commit of $REF. Asked the way git does (github.com, no hourly limit) because api.github.com
# allows only 60 questions an hour per server and then answers 403; the API is only the fallback.
latest() {
  local sha
  sha="$(curl -fsS "https://github.com/$REPO.git/info/refs?service=git-upload-pack" 2>/dev/null | tr '\0' '\n' | grep -a " refs/heads/$REF\$" | head -1 | cut -c5-44 || true)"
  if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    sha="$(curl -fsS -H "Accept: application/vnd.github.sha" "https://api.github.com/repos/$REPO/commits/$REF")"
  fi
  echo "$sha"
}

case "${1:-check}" in
  check)
    echo "current=$CUR latest=$(latest) ref=$REF"
    ;;
  apply)
    SHA="$(latest)"
    [ -n "$SHA" ] || { echo "ERROR: หาเวอร์ชันล่าสุดไม่ได้"; exit 1; }
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL -o "$tmp/src.zip" "https://codeload.github.com/$REPO/zip/$SHA"
    unzip -q "$tmp/src.zip" -d "$tmp/x"
    SRC="$(find "$tmp/x" -mindepth 1 -maxdepth 1 -type d | head -1)"
    for d in pb_hooks pb_migrations pb_public; do
      [ -d "$SRC/$d" ] || { echo "ERROR: ไฟล์ที่ดาวน์โหลดไม่มี $d"; exit 1; }
    done
    rm -rf "$APP/prev" && mkdir -p "$APP/prev"
    for d in pb_hooks pb_migrations pb_public; do
      [ -d "$APP/$d" ] && cp -r "$APP/$d" "$APP/prev/$d"
      rm -rf "${APP:?}/$d.new" && cp -r "$SRC/$d" "$APP/$d.new"
    done
    for d in pb_hooks pb_migrations pb_public; do
      rm -rf "${APP:?}/$d" && mv "$APP/$d.new" "$APP/$d"
    done
    [ -f "$SRC/deploy/update.sh" ] && cp "$SRC/deploy/update.sh" "$APP/update.sh.new" && mv "$APP/update.sh.new" "$APP/update.sh"
    echo "$CUR" >"$APP/prev/VERSION"
    echo "$SHA" >"$APP/VERSION"
    echo "updated=$SHA previous=$CUR"
    ;;
  *)
    echo "usage: update.sh check|apply"; exit 1 ;;
esac
