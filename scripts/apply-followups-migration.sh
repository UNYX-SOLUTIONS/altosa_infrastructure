#!/usr/bin/env bash
# Aplica la tabla de seguimientos (followups) que consume n8n.
# Es idempotente: se puede ejecutar en cada install/update.
set -Eeuo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "ERROR: No existe .env." >&2; exit 1; }
set -a
# shellcheck source=/dev/null
source .env
set +a

: "${POSTGRES_USER:?Falta POSTGRES_USER en .env}"
: "${POSTGRES_DB:?Falta POSTGRES_DB en .env}"

SQL_FILE="backend/prisma/sql/altosa_followups.sql"
[ -f "$SQL_FILE" ] || { echo "ERROR: No existe $SQL_FILE." >&2; exit 1; }

docker exec -i altosa-postgres psql -v ON_ERROR_STOP=1 \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$SQL_FILE" >/dev/null

TABLE="$(docker exec -i altosa-postgres psql -tA \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT to_regclass('public.followups');")"
COLUMNS="$(docker exec -i altosa-postgres psql -tA \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='followups' AND column_name IN ('id','lead_id','motivo','status','due_at','attempts','last_error','created_at','updated_at');")"
INDEXES="$(docker exec -i altosa-postgres psql -tA \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='followups' AND indexname IN ('followups_one_open_per_lead','followups_due_idx','followups_lead_status_idx');")"
PARTIAL="$(docker exec -i altosa-postgres psql -tA \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='followups' AND indexname='followups_one_open_per_lead';")"

if [ -n "$TABLE" ] \
  && [ "$COLUMNS" = "9" ] \
  && [ "$INDEXES" = "3" ] \
  && printf '%s' "$PARTIAL" | grep -q '^CREATE UNIQUE INDEX' \
  && printf '%s' "$PARTIAL" | grep -qi 'WHERE' \
  && printf '%s' "$PARTIAL" | grep -qi 'pending' \
  && printf '%s' "$PARTIAL" | grep -qi 'active'; then
  echo "[✓] Migración followups aplicada (tabla + 9 columnas + 3 índices + índice parcial único)."
else
  echo "ERROR: followups o sus índices no quedaron creados correctamente." >&2
  exit 1
fi
