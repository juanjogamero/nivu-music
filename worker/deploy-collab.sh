#!/usr/bin/env bash
# Publica el Worker de listas colaborativas (nivu-collab) y crea su almacén KV si
# no existe. Necesita CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID en el entorno,
# y que el token tenga permiso «Workers Scripts: Edit» y «Workers KV Storage: Edit».
set -euo pipefail
cd "$(dirname "$0")"
TITLE="nivu-collab-lists"

find_id() {
  local out
  out="$(npx --yes wrangler@4 kv namespace list 2>&1)" || { echo "wrangler kv namespace list falló:" >&2; echo "$out" | tail -15 >&2; return 1; }
  printf '%s' "$out" | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      let a; try { a = JSON.parse(s.slice(s.indexOf("["))); } catch { process.exit(1); }
      const f = a.find(x => x.title.endsWith("'"$TITLE"'"));
      process.stdout.write(f ? f.id : "");
    });'
}

ID="$(find_id)" || exit 1
if [ -z "$ID" ]; then
  npx --yes wrangler@4 kv namespace create "$TITLE" >/dev/null
  ID="$(find_id)"
fi
[ -n "$ID" ] || { echo "No se pudo obtener el id del almacén KV" >&2; exit 1; }

sed "s/REEMPLAZAR_POR_ID_KV/$ID/" wrangler-collab.toml > .wrangler-collab.generated.toml
npx --yes wrangler@4 deploy --config .wrangler-collab.generated.toml
rm -f .wrangler-collab.generated.toml
