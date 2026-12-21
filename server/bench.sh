#!/bin/sh
# Mide cuánto tarda yt-dlp en extraer (sin descargar) con distintos "clientes" de YouTube.
# Uso, desde la carpeta server/ del VPS:
#   sudo docker compose exec nivu-audio sh /app/bench.sh [videoId]
# No imprime cookies ni el token. Elige el cliente más rápido y ponlo en
# YTDLP_EXTRA_ARGS del docker-compose.yml (ver README).
ID="${1:-dQw4w9WgXcQ}"
URL="https://www.youtube.com/watch?v=$ID"
COOK=""
if [ -s /run/cookies.txt ]; then cp /run/cookies.txt /tmp/bench-cookies.txt; COOK="--cookies /tmp/bench-cookies.txt"; fi
run() {
  label="$1"; shift
  s=$(date +%s%N)
  /opt/ytdlp/yt-dlp --no-warnings -q --no-playlist --js-runtimes node $COOK "$@" \
    -f "bestaudio[ext=webm]/bestaudio" --print "%(filesize)s" --skip-download "$URL" >/tmp/bench-out 2>/tmp/bench-err
  rc=$?
  e=$(date +%s%N)
  printf '%-34s %5s ms  salida=%s  tamaño=%s\n' "$label" "$(( (e-s)/1000000 ))" "$rc" "$(head -c 20 /tmp/bench-out | tr -d '\n')"
  [ $rc -ne 0 ] && head -c 160 /tmp/bench-err | tr '\n' ' ' && echo
}
for i in 1 2; do
  echo "== ronda $i =="
  run "por defecto"
  run "tv" --extractor-args "youtube:player_client=tv"
  run "mweb" --extractor-args "youtube:player_client=mweb"
  run "web_safari" --extractor-args "youtube:player_client=web_safari"
  run "android_vr" --extractor-args "youtube:player_client=android_vr"
done
rm -f /tmp/bench-cookies.txt /tmp/bench-out /tmp/bench-err
