#!/usr/bin/env bash
# Run every 15 minutes from cron as dev3 (see deploy/DATABASE.md). Alerts when the app, the database or the backups look unhealthy.
# Sends one message when something breaks and one when it recovers, not one every run.
# shared/alert.conf (chmod 600): ALERT_WEBHOOK="https://..." (Slack, Discord or any URL accepting JSON with "text"/"content").
set -uo pipefail
APP=/var/www/AlaEhFinance
cd "$APP"
set -a; . shared/.env; set +a
[ -f shared/alert.conf ] && . shared/alert.conf
APP_BACKUPS="${BACKUP_DIR:-${UPLOAD_DIR:-.}/../app-backups}"
MAX_AGE_MIN=$(( ${AUTO_BACKUP_HOURS:-24} * 60 + 720 ))   # a backup cycle plus 12 hours of slack
STATE=shared/healthcheck.state
problems=()

age_min() { [ -n "$1" ] && echo $(( ( $(date +%s) - $(stat -c %Y "$1") ) / 60 )) || echo 999999; }
newest() { ls -t $1 2>/dev/null | head -1; }

curl -fsS --max-time 10 "http://127.0.0.1:${PORT:-4100}/health" | grep -q '"db":"up"' || problems+=("The app or its database is not answering /health")
[ "$(age_min "$(newest "$APP_BACKUPS/*.zip")")" -le "$MAX_AGE_MIN" ] || problems+=("No in-app backup in the last $((MAX_AGE_MIN / 60)) hours")
[ "$(age_min "$(newest 'backups/*-nightly.sql.gz')")" -le 2160 ] || problems+=("No nightly database dump in the last 36 hours")
used="$(df --output=pcent "$APP" | tail -1 | tr -dc 0-9)"
[ "$used" -lt 85 ] || problems+=("Disk is ${used}% full")

now="$(printf '%s; ' "${problems[@]}")"
before="$(cat "$STATE" 2>/dev/null || true)"
[ "$now" = "$before" ] && exit 0
printf '%s' "$now" > "$STATE"
msg="Finance system: ${now:-all checks are passing again}"
echo "$(date -Is) $msg"
[ -n "${ALERT_WEBHOOK:-}" ] && curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "{\"text\":\"$msg\",\"content\":\"$msg\"}" "$ALERT_WEBHOOK" >/dev/null
[ "${#problems[@]}" -eq 0 ]
