#!/usr/bin/env bash
# Runs on the VPS as the deploy user: ./deploy.sh <release-id>
# Layout (inside the app dir): incoming/<id>.tgz  releases/<id>/  current -> releases/<id>  shared/.env
set -euo pipefail

ID="${1:?release id required}"
[[ "$ID" =~ ^[0-9a-f]{7,40}$ ]] || { echo "bad release id"; exit 1; }
cd "$(dirname "$(readlink -f "$0")")"
APP_DIR="$PWD"
SERVICE="AlaEhFinance"
export XDG_RUNTIME_DIR="/run/user/$(id -u)" # lets `systemctl --user` work from a non-login ssh session

[ -f shared/.env ] || { echo "Missing $APP_DIR/shared/.env (see deploy/DEPLOY.md)"; exit 1; }
[ "$(stat -c %a shared/.env)" = "600" ] || { echo "shared/.env must be chmod 600"; exit 1; }

REL="releases/$ID"
PREV=""
# readlink -f echoes its argument even when the path does not exist, so test for a real symlink first.
if [ -L current ] && [ -d "$(readlink -f current)" ]; then PREV="$(readlink -f current)"; fi
mkdir -p releases "$REL"
tar -xzf "incoming/$ID.tgz" -C "$REL"

echo "==> Installing production dependencies"
(cd "$REL" && npm ci --omit=dev --workspace server)

set -a
. shared/.env
set +a
HEALTH_PORT="${PORT:-4100}"

# A verified backup is mandatory once there is data to protect. Override only knowingly: ALLOW_NO_BACKUP=1
if [ -n "$PREV" ]; then
  echo "==> Backing up database before migrating"
  if ! command -v mysqldump >/dev/null || [ ! -f shared/backup.cnf ]; then
    [ "${ALLOW_NO_BACKUP:-}" = 1 ] || { echo "Backup tooling missing (mysqldump + shared/backup.cnf). Aborting before touching the database."; exit 1; }
    echo "!! Continuing WITHOUT a backup"
  else
    mkdir -p backups
    DB_NAME="$(node -e 'console.log(new URL(process.env.DATABASE_URL).pathname.slice(1))')"
    OUT="backups/$(date +%F-%H%M)-pre-$ID.sql.gz"
    mysqldump --defaults-extra-file=shared/backup.cnf --single-transaction --no-tablespaces --routines --triggers "$DB_NAME" | gzip > "$OUT"
    if ! gzip -t "$OUT" || [ "$(gunzip -c "$OUT" | grep -c 'CREATE TABLE')" -lt 5 ]; then
      echo "Backup $OUT looks invalid. Aborting before migrating."; rm -f "$OUT"; exit 1
    fi
    chmod 600 "$OUT"
    ls -1t backups/*-pre-* 2>/dev/null | tail -n +15 | xargs -r rm -- # keep the 14 newest pre-deploy backups
  fi
  # Also an in-app backup (database + receipts, restorable from Settings > Backups). Made by the release that is running now, so it
  # matches the database as it is. Best effort: the mysqldump above is the mandatory one.
  if [ -f "$PREV/server/dist/scripts/backup-now.js" ]; then
    (cd "$PREV/server" && node dist/scripts/backup-now.js) || echo "!! In-app backup failed (mysqldump backup above is fine)"
  fi
else
  echo "==> First deploy: empty database, no backup needed"
fi

echo "==> Applying migrations"
(cd "$REL/server" && npx prisma migrate deploy)

echo "==> Switching to $ID"
ln -sfn "$APP_DIR/$REL" current.new && mv -T current.new current
systemctl --user restart "$SERVICE"

echo "==> Health check"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$HEALTH_PORT/health" >/dev/null; then
    echo "Healthy. Deployed $ID"
    ls -1dt releases/* | tail -n +6 | xargs -r rm -rf -- # keep the 5 newest releases
    rm -f "incoming/$ID.tgz"
    exit 0
  fi
  sleep 2
done

echo "!! Health check failed, rolling back"
if [ -n "$PREV" ] && [ -d "$PREV" ]; then
  ln -sfn "$PREV" current.new && mv -T current.new current
  systemctl --user restart "$SERVICE"
  echo "Rolled back to $PREV (migrations are NOT reverted: keep them backward compatible)"
fi
journalctl --user -u "$SERVICE" -n 40 --no-pager || true
exit 1
