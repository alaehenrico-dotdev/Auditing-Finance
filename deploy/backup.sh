#!/usr/bin/env bash
# Nightly backup, run from cron as dev3 (see deploy/DATABASE.md). Keeps 30 days.
set -euo pipefail
APP=/var/www/AlaEhFinance
cd "$APP"
set -a; . shared/.env; set +a
DB_NAME="$(node -e 'console.log(new URL(process.env.DATABASE_URL).pathname.slice(1))')"
mkdir -p backups
OUT="backups/$(date +%F-%H%M)-nightly.sql.gz"
mysqldump --defaults-extra-file=shared/backup.cnf --single-transaction --no-tablespaces --routines --triggers "$DB_NAME" | gzip > "$OUT"
gzip -t "$OUT"
[ "$(gunzip -c "$OUT" | grep -c 'CREATE TABLE')" -ge 5 ] || { echo "backup looks incomplete: $OUT" >&2; exit 1; }
chmod 600 "$OUT"
find backups -name '*-nightly.sql.gz' -mtime +30 -delete

# Receipt files (the database only holds their records). Same retention as the database dumps.
if [ -n "${UPLOAD_DIR:-}" ] && [ -d "$UPLOAD_DIR" ]; then
  UP="backups/$(date +%F-%H%M)-uploads.tar.gz"
  tar -czf "$UP" -C "$UPLOAD_DIR" .
  gzip -t "$UP"
  chmod 600 "$UP"
  find backups -name '*-uploads.tar.gz' -mtime +30 -delete
fi
