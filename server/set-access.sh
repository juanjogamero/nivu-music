#!/usr/bin/env bash
# Pide la contraseña de acceso, genera un TOKEN nuevo (invalida todo lo anterior)
# y reinicia el servidor de audio. Uso: bash server/set-access.sh
set -euo pipefail
cd "$(dirname "$0")"
touch .env

read -rsp "Elige la contraseña de acceso (mínimo 12 caracteres): " p; echo
read -rsp "Repítela: " p2; echo
[ "$p" = "$p2" ] || { echo "No coinciden. No se ha cambiado nada."; exit 1; }
[ "${#p}" -ge 12 ] || { echo "Demasiado corta (mínimo 12). No se ha cambiado nada."; exit 1; }
case "$p" in *\'*|*$'\n'*) echo "No uses comillas simples. No se ha cambiado nada."; exit 1;; esac

umask 077
{ grep -v -e '^TOKEN=' -e '^ACCESS_PASSWORD=' .env || true; } > .env.new
printf 'TOKEN=%s\n' "$(openssl rand -hex 24)" >> .env.new
printf "ACCESS_PASSWORD='%s'\n" "$p" >> .env.new
unset p p2
mv .env.new .env
chmod 600 .env

sudo docker compose up -d --build
sleep 2
if curl -fsS http://127.0.0.1:8787/health >/dev/null; then
  echo "Listo: servidor reiniciado con la nueva contraseña y un token nuevo."
else
  echo "El servidor no responde. Mira: sudo docker compose logs --tail 20"; exit 1
fi
