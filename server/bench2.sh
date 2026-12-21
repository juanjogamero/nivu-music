#!/bin/sh
# Segunda ronda de medidas: con y sin cookies. No imprime cookies ni token.
# Uso (sin reconstruir): sudo docker compose exec -T nivu-audio sh -s < bench2.sh
ID="${1:-dQw4w9WgXcQ}"
URL="https://www.youtube.com/watch?v=$ID"
COOK=""
if [ -s /run/cookies.txt ]; then cp /run/cookies.txt /tmp/b2-cookies.txt; COOK="--cookies /tmp/b2-cookies.txt"; fi
run() {
  label="$1"; usec="$2"; shift; shift
  c=""; [ "$usec" = "1" ] && c="$COOK"
  s=$(date +%s%N)
  /opt/ytdlp/yt-dlp --no-warnings -q --no-playlist --js-runtimes node $c "$@" \
    -f "bestaudio[ext=webm]/bestaudio" --print "%(filesize)s" --skip-download "$URL" >/tmp/b2-out 2>/tmp/b2-err
  rc=$?
  e=$(date +%s%N)
  printf '%-34s %5s ms  salida=%s  tamaño=%s\n' "$label" "$(( (e-s)/1000000 ))" "$rc" "$(head -c 20 /tmp/b2-out | tr -d '\n')"
  [ $rc -ne 0 ] && head -c 140 /tmp/b2-err | tr '\n' ' ' && echo
}
for i in 1 2; do
  echo "== ronda $i =="
  run "defecto CON cookies" 1
  run "defecto SIN cookies" 0
  run "android_vr SIN cookies" 0 --extractor-args "youtube:player_client=android_vr"
  run "tv_simply SIN cookies" 0 --extractor-args "youtube:player_client=tv_simply"
  run "web_embedded SIN cookies" 0 --extractor-args "youtube:player_client=web_embedded"
  run "ios SIN cookies" 0 --extractor-args "youtube:player_client=ios"
done
rm -f /tmp/b2-cookies.txt /tmp/b2-out /tmp/b2-err
