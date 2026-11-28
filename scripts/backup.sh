#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
f="backups/clinic_$(date +%Y%m%d_%H%M%S).sql.gz"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$f"
find backups -name 'clinic_*.sql.gz' -mtime +14 -delete
echo "Respaldo creado: $f ($(du -h "$f" | cut -f1))"
