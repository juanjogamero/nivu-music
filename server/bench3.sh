#!/bin/sh
# Mide un solo cliente de YouTube con cookies. No imprime cookies ni token.
# Uso (sin reconstruir): sudo docker compose exec -T nivu-audio sh -s < bench3.sh
ID="${1:-hYvK824FQK8}"
URL="https://www.youtube.com/watch?v=$ID"
cp /run/cookies.txt /tmp/b3-cookies.txt
run() {
  label="$1"; shift
  s=$(date +%s%N)
  /opt/ytdlp/yt-dlp --no-warnings -q --no-playlist --js-runtimes node --cookies /tmp/b3-cookies.txt "$@" \
    -f "bestaudio[ext=webm][protocol^=http]/bestaudio[protocol^=http]" --print "%(filesize)s %(ext)s" --skip-download "$URL" >/tmp/b3-out 2>/tmp/b3-err
  rc=$?
  e=$(date +%s%N)
  printf '%-30s %6s ms  salida=%s  %s\n' "$label" "$(( (e-s)/1000000 ))" "$rc" "$(head -c 30 /tmp/b3-out | tr -d '\n')"
  [ $rc -ne 0 ] && head -c 120 /tmp/b3-err | tr '\n' ' ' && echo
}
run "defecto (base)"
run "web" --extractor-args "youtube:player_client=web"
run "tv_downgraded" --extractor-args "youtube:player_client=tv_downgraded"
run "web_music" --extractor-args "youtube:player_client=web_music"
run "web_creator" --extractor-args "youtube:player_client=web_creator"
run "web + sin webpage" --extractor-args "youtube:player_client=web;player_skip=webpage"
rm -f /tmp/b3-cookies.txt /tmp/b3-out /tmp/b3-err
