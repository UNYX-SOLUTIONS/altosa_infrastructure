#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
set -a
# shellcheck source=/dev/null
source .env
set +a

API_KEY="$(grep -m1 '^ALTOSA_API_KEY=' .env | cut -d= -f2-)"

echo "=== ALTOSA Healthcheck V4 ==="
docker compose ps
echo

echo "--- PostgreSQL ---"
docker exec altosa-postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"
docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname='vector';"
echo

echo "--- altosa-api ---"
docker exec altosa-api wget -qO- http://127.0.0.1:4100/health >/dev/null \
  && echo "OK: /health"
docker exec altosa-api wget -qO- --header="x-api-key: ${API_KEY}" \
  "http://127.0.0.1:4100/api/v1/products?page=1&pageSize=1&withVariants=true" >/dev/null \
  && echo "OK: /api/v1/products (withVariants) con x-api-key"
echo

echo "--- meta_retailer_id + meta_mapping_locked ---"
META_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='meta_retailer_id';")"
META_LOCK_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='meta_mapping_locked';")"
META_IDX="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='product_variants' AND indexname='product_variants_meta_retailer_id_key';")"
if [ -n "$META_COL" ] && [ -n "$META_LOCK_COL" ] && printf '%s' "$META_IDX" | grep -q '^CREATE UNIQUE INDEX'; then
  echo "OK: product_variants.$META_COL + product_variants.$META_LOCK_COL + índice único Meta"
else
  echo "ERROR: falta product_variants.meta_retailer_id, meta_mapping_locked o el índice único (ejecuta scripts/apply-meta-retailer-migration.sh)" >&2
  exit 1
fi
echo

echo "--- contifico_id + contifico_sku + contifico_mapping_locked ---"
CONTIFICO_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='contifico_id';")"
CONTIFICO_SKU_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='contifico_sku';")"
CONTIFICO_LOCK_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='contifico_mapping_locked';")"
CONTIFICO_IDX="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='product_variants' AND indexname='product_variants_contifico_id_key';")"
if [ -n "$CONTIFICO_COL" ] && [ -n "$CONTIFICO_SKU_COL" ] && [ -n "$CONTIFICO_LOCK_COL" ] && printf '%s' "$CONTIFICO_IDX" | grep -q '^CREATE UNIQUE INDEX'; then
  echo "OK: product_variants.$CONTIFICO_COL + product_variants.$CONTIFICO_SKU_COL + product_variants.$CONTIFICO_LOCK_COL + índice único Contifico"
else
  echo "ERROR: falta product_variants.contifico_id, contifico_sku, contifico_mapping_locked o el índice único (ejecuta scripts/apply-contifico-migration.sh)" >&2
  exit 1
fi
echo

echo "--- taxonomía editable (is_active, is_system, sort_order) ---"
TAXONOMY_COLS="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND ((table_name='categories' AND column_name IN ('is_active','is_system','sort_order')) OR (table_name='subcategories' AND column_name IN ('is_active','is_system','sort_order')));")"
TAXONOMY_SYSTEM="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM categories c JOIN subcategories s ON s.id_categoria=c.id_categoria WHERE lower(c.nombre)='otros' AND lower(s.nombre)='otros' AND c.is_system = TRUE AND s.is_system = TRUE;")"
if [ "$TAXONOMY_COLS" = "6" ] && [ "$TAXONOMY_SYSTEM" = "1" ]; then
  echo "OK: columnas de taxonomía + fallback Otros/Otros de sistema"
else
  echo "ERROR: falta la migración de taxonomía o el fallback Otros/Otros (ejecuta scripts/apply-taxonomy-admin-migration.sh)" >&2
  exit 1
fi
echo

echo "--- product_variants.nombre ---"
VARIANT_NAME_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='nombre';")"
if [ -n "$VARIANT_NAME_COL" ]; then
  echo "OK: product_variants.$VARIANT_NAME_COL"
else
  echo "ERROR: falta product_variants.nombre (ejecuta scripts/apply-variant-nombre-migration.sh)" >&2
  exit 1
fi
echo

echo "--- product_variants.precio_usd / porcentaje_iva ---"
PRICE_PRECISION="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT numeric_precision || ',' || numeric_scale FROM information_schema.columns WHERE table_name='product_variants' AND column_name='precio_usd';")"
IVA_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='porcentaje_iva';")"
GENERATED_COLS="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='product_variants' AND column_name IN ('iva_usd','precio_con_iva');")"
if [ "$PRICE_PRECISION" = "14,4" ] && [ -n "$IVA_COL" ] && [ "$GENERATED_COLS" = "2" ]; then
  echo "OK: product_variants.precio_usd(14,4) + $IVA_COL + iva_usd/precio_con_iva"
else
  echo "ERROR: falta precio_usd(14,4), porcentaje_iva o columnas iva_usd/precio_con_iva (ejecuta scripts/apply-variant-price-iva-migration.sh)" >&2
  exit 1
fi
echo

echo "--- product_variants.descripcion_contifico ---"
DESC_CONTIFICO_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT 1 FROM information_schema.columns WHERE table_name='product_variants' AND column_name='descripcion_contifico';")"
if [ "$DESC_CONTIFICO_COL" = "1" ]; then
  echo "OK: product_variants.descripcion_contifico"
else
  echo "ERROR: falta product_variants.descripcion_contifico (ejecuta scripts/apply-variant-descripcion-contifico-migration.sh)" >&2
  exit 1
fi
echo

echo "--- products.palabras_clave ---"
PRODUCT_KEYWORDS_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='products' AND column_name='palabras_clave';")"
if [ -n "$PRODUCT_KEYWORDS_COL" ]; then
  echo "OK: products.$PRODUCT_KEYWORDS_COL"
else
  echo "ERROR: falta products.palabras_clave (ejecuta scripts/apply-product-keywords-migration.sh)" >&2
  exit 1
fi
echo

echo "--- kommo_templates ---"
KOMMO_TABLE="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT to_regclass('public.kommo_templates');")"
KOMMO_VARIANT_COL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT column_name FROM information_schema.columns WHERE table_name='product_variants' AND column_name='kommo_template_id';")"
if [ -n "$KOMMO_TABLE" ] && [ -n "$KOMMO_VARIANT_COL" ]; then
  echo "OK: $KOMMO_TABLE + product_variants.$KOMMO_VARIANT_COL"
else
  echo "ERROR: falta kommo_templates o product_variants.kommo_template_id (ejecuta scripts/apply-kommo-migration.sh)" >&2
  exit 1
fi
echo

echo "--- followups (n8n) ---"
FOLLOWUPS_TABLE="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT to_regclass('public.followups');")"
FOLLOWUPS_COLUMNS="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='followups' AND column_name IN ('id','lead_id','motivo','status','due_at','attempts','last_error','created_at','updated_at');")"
FOLLOWUPS_INDEXES="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='followups' AND indexname IN ('followups_one_open_per_lead','followups_due_idx','followups_lead_status_idx');")"
FOLLOWUPS_PARTIAL="$(docker exec altosa-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='followups' AND indexname='followups_one_open_per_lead';")"
if [ -n "$FOLLOWUPS_TABLE" ] && [ "$FOLLOWUPS_COLUMNS" = "9" ] && [ "$FOLLOWUPS_INDEXES" = "3" ] && printf '%s' "$FOLLOWUPS_PARTIAL" | grep -q '^CREATE UNIQUE INDEX' && printf '%s' "$FOLLOWUPS_PARTIAL" | grep -qi 'WHERE' && printf '%s' "$FOLLOWUPS_PARTIAL" | grep -qi 'pending' && printf '%s' "$FOLLOWUPS_PARTIAL" | grep -qi 'active'; then
  echo "OK: $FOLLOWUPS_TABLE + 9 columnas + 3 índices (incluye índice parcial único)"
else
  echo "ERROR: falta followups o sus índices (ejecuta scripts/apply-followups-migration.sh)" >&2
  exit 1
fi
echo

echo "--- Contifico ---"
if docker exec altosa-api node -e 'fetch("http://127.0.0.1:4100/api/v1/contifico/status",{headers:{"x-api-key":process.env.API_KEY}}).then(r=>r.json()).then(b=>{console.log(JSON.stringify(b.data));process.exit(b.data&&b.data.configured?0:1)}).catch(e=>{console.error(e.message);process.exit(1)})'; then
  echo "OK: Contifico configurado en Altosa"
else
  echo "WARN: Contifico no está configurado en Altosa (define CONTIFICO_API_KEY en .env y reinicia altosa-api)" >&2
fi
echo

echo "--- altosa_backend ---"
docker network inspect altosa_backend --format '{{range $id,$c := .Containers}}{{println $c.Name}}{{end}}'
echo

echo "--- n8n -> PostgreSQL TCP ---"
N8N="$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /docker\.n8n\.io\/n8nio\/n8n|(^|\/)n8n(\/n8n)?:/ {print $1; exit}')"
if [ -n "$N8N" ]; then
  docker exec "$N8N" node -e "const net=require('net');const s=net.createConnection(5432,'altosa-postgres');s.on('connect',()=>{console.log('OK: n8n puede conectar con altosa-postgres:5432');s.end()});s.on('error',e=>{console.error('ERROR:',e.message);process.exit(1)})"
fi
echo

echo "--- Puertos ---"
docker ps --format 'table {{.Names}}\t{{.Ports}}'
echo
echo "API pública esperada: https://${ALTOSA_PUBLIC_DOMAIN}/health"
echo "pgAdmin esperado vía Traefik: http://IP_DEL_VPS:${PGADMIN_PUBLIC_PORT}"
