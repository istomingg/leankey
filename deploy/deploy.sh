#!/usr/bin/env bash
# Deploy the Lean Key site to a server: DO NOT RUN without the owner's go-ahead.
#
#   LEANKEY_HOST=root@203.0.113.10 LEANKEY_DOMAIN=leankey.example ./deploy/deploy.sh --yes
#
# What it does: rsync packages/core, apps/web and docs to /opt/leankey (never .env, data/settings.json
# or node_modules), install, build on the server, install the systemd unit and the nginx site,
# restart. The server keeps its own apps/web/.env (create it once from apps/web/.env.example:
# NETWORK, RPC_URL with a private RPC, SITE_URL, ADMIN_USER, ADMIN_PASSWORD).
# Needs on the server: node 22+, bun, nginx, rsync; a user `leankey`.
set -euo pipefail

if [[ "${1:-}" != "--yes" ]]; then
  echo "This deploys to a live server. Re-run with --yes once the owner has asked for it." >&2
  exit 1
fi
: "${LEANKEY_HOST:?set LEANKEY_HOST=user@host}"
: "${LEANKEY_DOMAIN:?set LEANKEY_DOMAIN=example.com}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE=/opt/leankey

echo "→ sync to $LEANKEY_HOST:$REMOTE"
ssh "$LEANKEY_HOST" "mkdir -p $REMOTE/apps/web/data"
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude .env --exclude 'data/settings.json' \
  --exclude tests --exclude screens \
  "$ROOT/packages" "$ROOT/docs" "$ROOT/bun.lock" "$LEANKEY_HOST:$REMOTE/"
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude .env --exclude 'data/settings.json' \
  --exclude tests --exclude screens \
  "$ROOT/apps/web/" "$LEANKEY_HOST:$REMOTE/apps/web/"
# a root manifest with only the workspaces that are on the server
ssh "$LEANKEY_HOST" "cat > $REMOTE/package.json" <<'JSON'
{ "name": "leankey", "private": true, "workspaces": ["packages/core", "apps/web"] }
JSON
scp "$ROOT/deploy/leankey-web.service" "$LEANKEY_HOST:/etc/systemd/system/leankey-web.service"
sed "s/__DOMAIN__/$LEANKEY_DOMAIN/g" "$ROOT/deploy/nginx.conf" | ssh "$LEANKEY_HOST" "cat > /etc/nginx/sites-available/leankey"

echo "→ install, build, restart"
ssh "$LEANKEY_HOST" bash -s <<REMOTE_SCRIPT
set -euo pipefail
test -f $REMOTE/apps/web/.env || { echo "missing $REMOTE/apps/web/.env: create it first" >&2; exit 1; }
cd $REMOTE && bun install
cd $REMOTE/apps/web && node node_modules/next/dist/bin/next build
chown -R leankey:leankey $REMOTE/apps/web/data $REMOTE/apps/web/.next
ln -sf /etc/nginx/sites-available/leankey /etc/nginx/sites-enabled/leankey
nginx -t && systemctl reload nginx
systemctl daemon-reload && systemctl enable --now leankey-web && systemctl restart leankey-web
sleep 3 && curl -fsS -o /dev/null -w "site answers %{http_code}\n" http://127.0.0.1:6100/
REMOTE_SCRIPT
echo "done: http://$LEANKEY_DOMAIN (then: certbot --nginx -d $LEANKEY_DOMAIN)"
