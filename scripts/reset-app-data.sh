#!/usr/bin/env bash
# Clears every record entered in the GRC app (audits, risks, controls, evidence, documents, imported
# frameworks, ...) and its uploaded files, keeping users, settings, the scoring matrix and the
# built-in frameworks. See scripts/reset-app-data.sql for the exact list.
#
# A full backup (database dump and uploaded files) is written to backups/ first.
#
# Usage (from the project folder, with the containers running):
#   scripts/reset-app-data.sh                      asks you to type RESET before deleting
#   scripts/reset-app-data.sh --yes                no question
#   scripts/reset-app-data.sh --keep-audit-trail   keep the Application Audit Trail
#   scripts/reset-app-data.sh --keep-files         keep files in the uploads folder
#
# Restore a backup:
#   docker exec -i grc_postgres_vsc sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/<stamp>/database.sql
#   docker exec -i grc_backend_vsc tar -xzf - -C /app/uploads < backups/<stamp>/uploads.tar.gz
# (the dump drops and recreates each table, so it can be restored over the current data)
#
# Container names can be changed with DB_CONTAINER and BACKEND_CONTAINER.

set -euo pipefail
# Git Bash on Windows would rewrite container paths such as /app/uploads into Windows paths.
export MSYS_NO_PATHCONV=1

DB_CONTAINER="${DB_CONTAINER:-grc_postgres_vsc}"
BACKEND_CONTAINER="${BACKEND_CONTAINER:-grc_backend_vsc}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSUME_YES=false
KEEP_AUDIT=false
KEEP_FILES=false

for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=true ;;
    --keep-audit-trail) KEEP_AUDIT=true ;;
    --keep-files) KEEP_FILES=true ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (see --help)" >&2; exit 1 ;;
  esac
done

for container in "$DB_CONTAINER" "$BACKEND_CONTAINER"; do
  if [ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" != "true" ]; then
    echo "Container $container is not running. Start the app first (docker compose up -d)." >&2
    exit 1
  fi
done

psql_in_db() { docker exec -i "$DB_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' psql "$@"; }

echo "Records that will be deleted:"
psql_in_db -At -F': ' -c "
  SELECT 'audits', count(*) FROM audits
  UNION ALL SELECT 'audit findings', count(*) FROM audit_findings
  UNION ALL SELECT 'risks', count(*) FROM risks
  UNION ALL SELECT 'risk assessments', count(*) FROM risk_assessment_exercises
  UNION ALL SELECT 'risk items', count(*) FROM risk_items
  UNION ALL SELECT 'risk exceptions', count(*) FROM risk_deviations
  UNION ALL SELECT 'controls', count(*) FROM controls
  UNION ALL SELECT 'evidence', count(*) FROM evidence
  UNION ALL SELECT 'documents', count(*) FROM documents
  UNION ALL SELECT 'governance activities', count(*) FROM governance_activities
  UNION ALL SELECT 'imported frameworks', count(*) FROM frameworks WHERE source_type IS DISTINCT FROM 'builtin'
  UNION ALL SELECT 'audit trail entries', count(*) FROM audit_logs" | sed 's/^/  /'
$KEEP_AUDIT && echo "  (the audit trail will be kept)"
$KEEP_FILES || echo "  uploaded files: $(docker exec "$BACKEND_CONTAINER" sh -c 'ls -A /app/uploads | wc -l')"
echo "Kept: users, settings, the risk scoring matrix and the built-in frameworks."

if ! $ASSUME_YES; then
  read -r -p "Type RESET to delete these records: " answer
  [ "$answer" = "RESET" ] || { echo "Nothing deleted."; exit 1; }
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$ROOT/backups/$STAMP"
mkdir -p "$BACKUP_DIR"
echo "Backing up to backups/$STAMP ..."
docker exec "$DB_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' > "$BACKUP_DIR/database.sql"
docker exec "$BACKEND_CONTAINER" tar -czf - -C /app/uploads . > "$BACKUP_DIR/uploads.tar.gz"
[ -s "$BACKUP_DIR/database.sql" ] || { echo "The database backup is empty; nothing deleted." >&2; exit 1; }

echo "Deleting records ..."
psql_in_db -v keep_audit_trail="$KEEP_AUDIT" < "$ROOT/scripts/reset-app-data.sql"

if ! $KEEP_FILES; then
  echo "Deleting uploaded files ..."
  docker exec "$BACKEND_CONTAINER" sh -c 'find /app/uploads -mindepth 1 -delete'
fi

echo "Done. Backup: backups/$STAMP (database.sql, uploads.tar.gz). Refresh the app in your browser."
