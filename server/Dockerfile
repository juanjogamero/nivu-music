FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp
WORKDIR /app
COPY stream-server.mjs .
ENV PORT=8787 CACHE_DIR=/cache YTDLP_EXTRA_ARGS="--js-runtimes node"
USER node
EXPOSE 8787
# Se actualiza yt-dlp en cada arranque: YouTube cambia a menudo.
CMD ["sh", "-c", "yt-dlp -U >/dev/null 2>&1 || true; node stream-server.mjs"]
