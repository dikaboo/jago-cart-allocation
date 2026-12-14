#!/usr/bin/env bash
# Daily automated PostgreSQL backup script for Jago Cart Allocation (Supabase)
# Runs on your Tencent Cloud VPS and retains the last 14 days of gzipped SQL dumps.
#
# Setup on VPS (Coolify Host Terminal):
#   1. apt update && apt install -y postgresql-client
#   2. mkdir -p /root/backups/jago-cart && chmod 700 /root/backups/jago-cart
#   3. Store your Supabase Direct/Pooler Postgres URI in /root/backups/.supabase-db-url (chmod 600)
#   4. Add to crontab (`crontab -e`):
#      0 20 * * * SUPABASE_DB_URL="$(cat /root/backups/.supabase-db-url)" /root/backups/backup-supabase.sh >> /var/log/jago-backup.log 2>&1
#      (20:00 UTC = 03:00 WIB daily)

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/root/backups/jago-cart}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y-%m-%d_%H-%M-%S)"
OUT_FILE="${BACKUP_DIR}/jago-cart_${TIMESTAMP}.sql.gz"

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  echo "[$(date -u +%FT%TZ)] ERROR: SUPABASE_DB_URL is not set." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[$(date -u +%FT%TZ)] Starting Supabase backup -> ${OUT_FILE}"
pg_dump "${SUPABASE_DB_URL}" --no-owner --no-acl --format=plain | gzip -9 > "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

SIZE="$(du -h "${OUT_FILE}" | cut -f1)"
echo "[$(date -u +%FT%TZ)] Backup complete (${SIZE}). Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f -name "jago-cart_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete
echo "[$(date -u +%FT%TZ)] Done."
