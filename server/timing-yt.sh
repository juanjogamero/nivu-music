#!/bin/bash
# Mide en qué fase se va el tiempo de una extracción en frío y si es CPU o espera.
# Uso (dentro del contenedor):  bash timing-yt.sh [ID1 ID2 ...]
# Solo imprime fases > 300 ms y el tiempo real/usuario/sistema. Sin cookies ni URLs firmadas.
BIN="${YTDLP_BIN:-/opt/ytdlp/yt-dlp}"
IDS=("$@"); [ ${#IDS[@]} -eq 0 ] && IDS=(tQSWfFkfcfw -YizWKkWUFU)
ARGS=(--js-runtimes node --extractor-args youtubepot-bgutilhttp:base_url=http://bgutil:4416 --proxy ${YTDLP_PROXY:-socks5://warp:1080} --extractor-args "youtube:player_client=tv_downgraded" -f bestaudio -g -v)
for id in "${IDS[@]}"; do
  echo "=== $id ==="
  TIMEFORMAT="TOTAL real=%Rs usuario=%Us sistema=%Ss"
  time {
    prev=$(date +%s%N)
    "$BIN" "${ARGS[@]}" "https://www.youtube.com/watch?v=$id" 2>&1 | while IFS= read -r l; do
      now=$(date +%s%N); d=$(( (now-prev)/1000000 )); prev=$now
      case "$l" in http*) l="(URL de audio)";; esac
      [ $d -ge 300 ] && echo "+${d}ms antes de: $(echo "$l" | cut -c1-110)"
    done
  }
done
echo "--- carga del servidor ahora ---"; nproc; cat /proc/loadavg
