#!/bin/bash
# Nainstaluje nejnovější Freekturoid do /Applications bez varování Gatekeeperu.
# Použití: GITHUB_TOKEN=github_pat_xxx ./scripts/install-mac.sh
set -euo pipefail
REPO="GliguroskiJ/Freekturoid"
: "${GITHUB_TOKEN:?Nastav GITHUB_TOKEN (token s přístupem ke čtení repozitáře)}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
API="https://api.github.com/repos/$REPO/releases/latest"
URL="$(curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" "$API" | python3 -c 'import json,sys; print(next(a["url"] for a in json.load(sys.stdin)["assets"] if a["name"]=="Freekturoid-mac.app.tar.gz"))')"
curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/octet-stream" "$URL" -o "$TMP/app.tar.gz"
tar -xzf "$TMP/app.tar.gz" -C "$TMP"
rm -rf "/Applications/Freekturoid.app"
mv "$TMP/Freekturoid.app" /Applications/
xattr -dr com.apple.quarantine "/Applications/Freekturoid.app" 2>/dev/null || true
echo "Hotovo. Freekturoid je ve složce Aplikace."
open -a Freekturoid
