#!/usr/bin/env bash
# Aplica nginx-audio.conf con copia de seguridad y marcha atrás si Nginx lo rechaza.
# Uso: sudo bash server/apply-nginx.sh
set -euo pipefail
SITE=/etc/nginx/sites-available/audio.unespacio.es
SRC="$(cd "$(dirname "$0")" && pwd)/nginx-audio.conf"
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo con sudo."; exit 1; }
for f in /etc/letsencrypt/options-ssl-nginx.conf /etc/letsencrypt/ssl-dhparams.pem /etc/letsencrypt/live/audio.unespacio.es/fullchain.pem; do
  [ -f "$f" ] || { echo "Falta $f. No se ha cambiado nada."; exit 1; }
done
cp "$SITE" "$SITE.bak"
cp "$SRC" "$SITE"
if nginx -t; then
  systemctl reload nginx && echo "Nginx actualizado."
else
  cp "$SITE.bak" "$SITE"
  echo "Nginx rechazó la configuración: se ha restaurado la anterior."
  exit 1
fi
