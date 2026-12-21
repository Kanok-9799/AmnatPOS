#!/bin/sh
# AmnatPOS on Linux/macOS (development). Downloads PocketBase on first run.
cd "$(dirname "$0")"
PB_VERSION=0.40.6
if [ ! -x ./pocketbase ]; then
  OS=$(uname -s | tr A-Z a-z); ARCH=$(uname -m); [ "$ARCH" = x86_64 ] && ARCH=amd64; [ "$ARCH" = aarch64 ] && ARCH=arm64
  curl -fsSL -o pb.zip "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_${OS}_${ARCH}.zip"
  unzip -o -q pb.zip pocketbase && rm pb.zip
fi
exec ./pocketbase serve --http 0.0.0.0:8090 "$@"
