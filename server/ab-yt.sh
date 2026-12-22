#!/bin/bash
# Compara cuánta CPU/tiempo cuesta una extracción con distintas opciones (misma canción).
# Uso (dentro del contenedor):  bash ab-yt.sh [ID]
BIN="${YTDLP_BIN:-/opt/ytdlp/yt-dlp}"
ID="${1:-tQSWfFkfcfw}"
URL="https://www.youtube.com/watch?v=$ID"
POT=(--extractor-args youtubepot-bgutilhttp:base_url=http://bgutil:4416)
PX=(--proxy "${YTDLP_PROXY:-socks5://warp:1080}")
TV=(--extractor-args "youtube:player_client=tv_downgraded")
TIMEFORMAT="real=%Rs usuario=%Us"
t() { # nombre, args...
  n="$1"; shift
  printf "%-34s " "$n"
  { time timeout 60 "$BIN" -f bestaudio -g "$@" "$URL" >/tmp/ab.out 2>/tmp/ab.err; } 2>&1 | tr '\n' ' '
  if [ -s /tmp/ab.out ]; then echo "OK"; else echo "FALLA: $(grep -m1 ERROR /tmp/ab.err | cut -c1-90)"; fi
}
t "calentar (se descarta)"            --js-runtimes node "${POT[@]}" "${PX[@]}" "${TV[@]}"
t "actual (tv_downgraded+js+pot)"     --js-runtimes node "${POT[@]}" "${PX[@]}" "${TV[@]}"
t "sin js-runtimes"                   "${POT[@]}" "${PX[@]}" "${TV[@]}"
t "sin plugin de tokens"              --js-runtimes node --no-plugin-dirs "${PX[@]}" "${TV[@]}"
t "sin js ni plugin"                  --no-plugin-dirs "${PX[@]}" "${TV[@]}"
t "tv_simply"                         --js-runtimes node "${POT[@]}" "${PX[@]}" --extractor-args "youtube:player_client=tv_simply"
t "tv (normal)"                       --js-runtimes node "${POT[@]}" "${PX[@]}" --extractor-args "youtube:player_client=tv"
t "web_embedded"                      --js-runtimes node "${POT[@]}" "${PX[@]}" --extractor-args "youtube:player_client=web_embedded"
t "ios"                               --js-runtimes node "${POT[@]}" "${PX[@]}" --extractor-args "youtube:player_client=ios"
rm -f /tmp/ab.out /tmp/ab.err
