#!/bin/sh
# Comprueba por qué IP sale el servidor de audio hacia YouTube y si una canción nueva se extrae.
# Uso (en el VPS):  cd ~/nivu-music/server && sudo sh check-exit.sh
set -u
echo "== 1) País de salida (esperado: loc=ES con el móvil de casa; loc=FR/DE = WARP/VPS) =="
sudo docker compose exec -T nivu-audio sh -c '
  P="${YTDLP_PROXY:-}"; P=$(echo "$P" | sed "s#^socks5://#socks5h://#")
  if [ -n "$P" ]; then curl -s -m 15 --proxy "$P" https://www.cloudflare.com/cdn-cgi/trace
  else curl -s -m 15 https://www.cloudflare.com/cdn-cgi/trace; fi' | grep -E '^(loc|ip|colo|warp)=' | sed -E 's/^ip=.*/ip=(oculta)/' \
  || echo "FALLA: no hay salida por el proxy (¿móvil apagado o Tailscale sin conectar?)"
echo
echo "== 2) Extracción de una canción nueva (prueba real, ~10 s) =="
sudo docker compose exec -T nivu-audio sh -c '
  /opt/ytdlp/yt-dlp $YTDLP_EXTRA_ARGS --extractor-args "youtube:player_client=tv_simply" -f "bestaudio" -g --no-warnings "https://www.youtube.com/watch?v=jNQXAC9IVRw" 2>&1 | head -c 300 | sed -E "s#https://[^ ]*#URL-OK(oculta)#"'
