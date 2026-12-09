#!/usr/bin/env bash
# AmnatPOS: install on an Ubuntu 22.04/24.04 cloud server (Oracle Cloud Always Free, DigitalOcean, ...).
#
#   git clone https://github.com/Kanok-9799/AmnatPOS.git && cd AmnatPOS
#   sudo bash deploy/setup-server.sh                 # address = <public-ip>.sslip.io (free, automatic https)
#   sudo bash deploy/setup-server.sh pos.example.com # or your own domain pointing to this server
#
# Run it again after `git pull` to update the program; the database is kept.
set -euo pipefail

PB_VERSION=0.40.6
APP=/opt/amnatpos
SVC=amnatpos
SRC="$(cd "$(dirname "$0")/.." && pwd)"

[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย sudo"; exit 1; }
[ -d "$SRC/pb_hooks" ] || { echo "รันจากในโฟลเดอร์ AmnatPOS ที่ clone มา"; exit 1; }

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ] && [ -f "$APP/amnatpos.env" ]; then
  DOMAIN="$(sed -n 's/^AMNATPOS_DOMAIN=//p' "$APP/amnatpos.env")"
fi
if [ -z "$DOMAIN" ]; then
  IP="$(curl -fsS4 https://api.ipify.org || curl -fsS4 https://ifconfig.me)"
  DOMAIN="${IP//./-}.sslip.io"
fi
echo "==> ที่อยู่เว็บ: https://$DOMAIN"

echo "==> ติดตั้งโปรแกรมที่ต้องใช้"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq unzip curl libcap2-bin sqlite3 rclone iptables-persistent >/dev/null || apt-get install -y -qq unzip curl libcap2-bin sqlite3 rclone >/dev/null
timedatectl set-timezone Asia/Bangkok || true

id -u amnatpos >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin amnatpos
mkdir -p "$APP/pb_data" "$APP/backups" "$APP/archive"

case "$(uname -m)" in
  x86_64) ARCH=amd64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) echo "ไม่รองรับ CPU $(uname -m)"; exit 1 ;;
esac
if [ ! -x "$APP/pocketbase" ] || ! "$APP/pocketbase" --version | grep -q "$PB_VERSION"; then
  echo "==> ดาวน์โหลด PocketBase $PB_VERSION ($ARCH)"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/pb.zip" "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${ARCH}.zip"
  unzip -o -q "$tmp/pb.zip" pocketbase -d "$APP"
  rm -rf "$tmp"
fi
# let PocketBase use ports 80/443 (automatic https) without running as root
setcap 'cap_net_bind_service=+ep' "$APP/pocketbase"

echo "==> คัดลอกโปรแกรม"
for d in pb_hooks pb_migrations pb_public; do
  rm -rf "${APP:?}/$d"
  cp -r "$SRC/$d" "$APP/$d"
done
# later updates are done in the browser: File > Update Program (admins) runs update.sh
cp "$SRC/deploy/update.sh" "$APP/update.sh" && chmod 755 "$APP/update.sh"
git -C "$SRC" rev-parse HEAD >"$APP/VERSION" 2>/dev/null || true
REF="$(git -C "$SRC" rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"
[ "$REF" = HEAD ] && REF=main

if [ ! -f "$APP/amnatpos.env" ]; then
  cat >"$APP/amnatpos.env" <<EOF
AMNATPOS_DOMAIN=$DOMAIN
AMNATPOS_BACKUP_DIR=$APP/backups
AMNATPOS_ARCHIVE_DIR=$APP/archive
# Sign in with Google: redirect URI in Google Cloud Console = https://$DOMAIN/
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# branch that File > Update Program downloads from GitHub
AMNATPOS_UPDATE_REF=$REF
EOF
else
  sed -i "s|^AMNATPOS_DOMAIN=.*|AMNATPOS_DOMAIN=$DOMAIN|" "$APP/amnatpos.env"
  grep -q '^AMNATPOS_UPDATE_REF=' "$APP/amnatpos.env" || echo "AMNATPOS_UPDATE_REF=$REF" >>"$APP/amnatpos.env"
fi
chmod 640 "$APP/amnatpos.env"
chown -R amnatpos:amnatpos "$APP"
chown root:amnatpos "$APP/amnatpos.env"

cat >/etc/systemd/system/$SVC.service <<EOF
[Unit]
Description=AmnatPOS (PocketBase)
After=network-online.target
Wants=network-online.target

[Service]
User=amnatpos
Group=amnatpos
WorkingDirectory=$APP
EnvironmentFile=$APP/amnatpos.env
ExecStart=$APP/pocketbase serve $DOMAIN --dir $APP/pb_data --hooksDir $APP/pb_hooks --migrationsDir $APP/pb_migrations --publicDir $APP/pb_public
Restart=always
RestartSec=5
LimitNOFILE=4096
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
EOF

echo "==> เปิดพอร์ต 80 และ 443"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi
# Oracle's Ubuntu images block everything except SSH with iptables
for p in 80 443; do
  iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport "$p" -j ACCEPT
done
command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true

# daily copy of backups to Google Drive (after `sudo -u amnatpos rclone config` creates remote "gdrive")
cat >/etc/cron.d/amnatpos-drive <<EOF
# AmnatPOS: copy backups and yearly files to Google Drive, project side only (never 01-ข้อมูลเก่า-SabuySoft)
SHELL=/bin/sh
45 21 * * * amnatpos [ -f $APP/.config/rclone/rclone.conf ] && rclone copy $APP/backups "gdrive:AmnatPOS/02-โปรเจกต์-AmnatPOS/backups-cloud" --config $APP/.config/rclone/rclone.conf && rclone copy $APP/archive "gdrive:AmnatPOS/02-โปรเจกต์-AmnatPOS/archive" --config $APP/.config/rclone/rclone.conf
EOF

systemctl daemon-reload
systemctl enable $SVC >/dev/null
systemctl restart $SVC
sleep 4
systemctl --no-pager --lines=5 status $SVC || true

cat <<EOF

เสร็จแล้ว
  เปิดเว็บ:          https://$DOMAIN   (ครั้งแรกรอ https ประมาณ 1 นาที)
  สร้าง superuser:   sudo -u amnatpos $APP/pocketbase superuser upsert you@example.com 'รหัสผ่าน' --dir $APP/pb_data
  ตั้ง Google login: sudo nano $APP/amnatpos.env  แล้ว  sudo systemctl restart $SVC
  สำรองขึ้น Drive:   sudo -u amnatpos rclone config   (สร้าง remote ชื่อ gdrive แบบ Google Drive)
  ดู log:            sudo journalctl -u $SVC -f
  ปิดปี:             sudo -u amnatpos bash -c 'set -a; . $APP/amnatpos.env; $APP/pocketbase close-year 2569 --dir $APP/pb_data --hooksDir $APP/pb_hooks --migrationsDir $APP/pb_migrations'
EOF
