#!/bin/bash
# Fiabilidad y tiempo medio de cada cliente de YouTube sobre 8 canciones distintas (con WARP, sin cookies).
# Uso (dentro del contenedor):  bash rel-yt.sh      (tarda unos 3-4 min)
BIN="${YTDLP_BIN:-/opt/ytdlp/yt-dlp}"
IDS=(tQSWfFkfcfw -YizWKkWUFU 4hUrUdimGzY k6_LhCz0Uyw 8CHle41hu8U hm9BxFHIytA iYhCQxOBQlo tp1UaP1fcqM)
POT=(--extractor-args youtubepot-bgutilhttp:base_url=http://bgutil:4416)
PX=(--proxy "${YTDLP_PROXY:-socks5://warp:1080}")
echo "salida WARP: $(curl -s --socks5-hostname "$(echo "${YTDLP_PROXY:-socks5://warp:1080}" | sed "s#.*://##")" https://cloudflare.com/cdn-cgi/trace | grep -E '^(colo|loc|warp)=' | tr '\n' ' ')"
run() { # etiqueta, args de cliente...
  lab="$1"; shift; ok=0; tot=0; sum=0; errs=""
  for id in "${IDS[@]}"; do
    s=$(date +%s%N)
    out=$(timeout 60 "$BIN" --js-runtimes node "${POT[@]}" "${PX[@]}" "$@" -f bestaudio -g "https://www.youtube.com/watch?v=$id" 2>&1 >/dev/null | grep -m1 ERROR)
    rc=$?
    e=$(date +%s%N); ms=$(( (e-s)/1000000 )); tot=$((tot+1))
    if [ -z "$out" ]; then ok=$((ok+1)); sum=$((sum+ms)); else errs="$errs|$(echo "$out" | sed -E 's/.*(not a bot|not available).*/\1/' | cut -c1-20)"; fi
  done
  avg=0; [ $ok -gt 0 ] && avg=$((sum/ok))
  echo "$lab: $ok/$tot OK, media ${avg} ms ${errs:+(fallos:$errs)}"
}
run "tv_downgraded       " --extractor-args "youtube:player_client=tv_downgraded"
run "por defecto         "
run "tv_simply           " --extractor-args "youtube:player_client=tv_simply"
