#!/bin/sh
# Prueba qué combinación de yt-dlp consigue extraer audio sin que YouTube pida "no eres un bot".
# Uso (dentro del contenedor):  sh probe-yt.sh [ID_VIDEO]
# No imprime cookies ni tokens.
ID="${1:-tQSWfFkfcfw}"
BIN="${YTDLP_BIN:-/opt/ytdlp/yt-dlp}"
POT="--extractor-args youtubepot-bgutilhttp:base_url=http://bgutil:4416"
PX=""
PX="--proxy ${PROBE_PROXY:-${YTDLP_PROXY:-socks5://warp:1080}}"
CK=""
if [ -s "${YTDLP_COOKIES:-/run/cookies.txt}" ]; then
  cp "${YTDLP_COOKIES:-/run/cookies.txt}" /tmp/ck.txt && CK="--cookies /tmp/ck.txt"
fi
run() {
  name="$1"; shift
  t0=$(date +%s)
  out=$(timeout 60 "$BIN" --js-runtimes node $POT $PX "$@" -f bestaudio -g "https://www.youtube.com/watch?v=$ID" 2>&1)
  rc=$?
  t1=$(date +%s)
  if [ $rc -eq 0 ]; then echo "OK    $((t1-t0))s  $name"
  else echo "FALLA $((t1-t0))s  $name  -> $( (echo "$out" | grep -m1 ERROR || echo "$out" | grep -m1 WARNING) | cut -c1-150)"; fi
}
run "sin cookies, clientes por defecto"
run "sin cookies, tv_downgraded"   --extractor-args "youtube:player_client=tv_downgraded"
run "sin cookies, mweb"            --extractor-args "youtube:player_client=mweb"
run "sin cookies, web_safari"      --extractor-args "youtube:player_client=web_safari"
run "sin cookies, android_vr"      --extractor-args "youtube:player_client=android_vr"
if [ -n "$CK" ]; then
  run "con cookies, clientes por defecto" $CK
  run "con cookies, tv_downgraded"        $CK --extractor-args "youtube:player_client=tv_downgraded"
  run "con cookies, mweb"                 $CK --extractor-args "youtube:player_client=mweb"
fi
rm -f /tmp/ck.txt
