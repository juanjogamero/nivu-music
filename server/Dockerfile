FROM node:22-slim
# yt-dlp en su forma "zipapp" (arranca en ~0,5 s; el binario empaquetado con
# PyInstaller tardaba 1-2 s solo en descomprimirse en cada descarga) y propiedad
# del usuario node, para que pueda actualizarse a sí mismo (antes no podía).
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates python3 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /opt/ytdlp /home/node/.cache /home/node/.config/yt-dlp/plugins /cache /data \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /opt/ytdlp/yt-dlp \
 && chmod +x /opt/ytdlp/yt-dlp \
 && curl -fsSL https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/latest/download/bgutil-ytdlp-pot-provider.zip \
      -o /home/node/.config/yt-dlp/plugins/bgutil-ytdlp-pot-provider.zip \
 && chown -R node:node /opt/ytdlp /home/node/.cache /home/node/.config /cache /data
WORKDIR /app
COPY stream-server.mjs accounts.mjs serverlog.mjs metrics.mjs fallback.mjs bench.sh probe-yt.sh timing-yt.sh ab-yt.sh rel-yt.sh cpu-yt.py ./
ENV PORT=8787 CACHE_DIR=/cache YTDLP_BIN=/opt/ytdlp/yt-dlp XDG_CACHE_HOME=/home/node/.cache \
    YTDLP_EXTRA_ARGS="--js-runtimes node"
# Plugin bgutil (tokens PO de YouTube): habla con el contenedor "bgutil" de docker-compose.
USER node
EXPOSE 8787
# yt-dlp se actualiza en segundo plano (YouTube cambia a menudo) sin retrasar el arranque.
CMD ["sh", "-c", "(/opt/ytdlp/yt-dlp -U >/dev/null 2>&1 || true) & exec node stream-server.mjs"]
