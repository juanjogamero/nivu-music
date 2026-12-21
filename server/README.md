# Servidor de audio

Replica en la nube el servidor local de ARMORY: descarga el audio con `yt-dlp` y
lo sirve al reproductor. Con él, la web de NIVU Music reproduce **solo audio**
(sin vídeo visible) en iPhone, Android y ordenador, con el mismo motor que la
app de escritorio.

## Puesta en marcha (VPS con Docker, p. ej. tu OVH)

```bash
cd server
echo "TOKEN=$(openssl rand -hex 24)" > .env
echo "ALLOWED_ORIGINS=https://tu-dominio.com" >> .env
docker compose up -d --build
```

Después pon HTTPS delante (necesario: la web usa HTTPS). Con Caddy:

```
audio.tu-dominio.com {
    reverse_proxy 127.0.0.1:8787
}
```

La URL que va en la web es `https://audio.tu-dominio.com/TU_TOKEN`:

```bash
VITE_STREAM_BASE_URL=https://audio.tu-dominio.com/TU_TOKEN pnpm exec vite build
```

Prueba: `curl -I https://audio.tu-dominio.com/health` debe responder 200.

## Avisos importantes

- **YouTube y los servidores:** YouTube suele pedir «confirma que no eres un bot» a las IP de centros de datos (OVH incluido). Si pasa, hay que dar a yt-dlp un `cookies.txt` (`YTDLP_COOKIES`) de una cuenta secundaria, o usar un proxy residencial. No hay una solución definitiva y puede romperse en cualquier momento.
- **Términos y derechos:** descargar audio de YouTube y servirlo a otras personas incumple las condiciones de YouTube y puede infringir derechos de autor. Úsalo en privado (tú y tu familia); no lo publiques como servicio abierto ni cobres por él.
- **Coste:** el tráfico de audio sale de tu VPS (≈ 3–5 MB por canción). El TOKEN protege el acceso, pero cualquiera que abra la web lo lleva embebido: limita `ALLOWED_ORIGINS` y no compartas la URL de la web.
- **Capacidad:** 4 descargas simultáneas y 120 peticiones/minuto por IP (ajustables). Un VPS pequeño sirve a unas pocas personas.

## Si YouTube pide «confirma que no eres un bot»

1. Usa una **cuenta de Google secundaria** (nunca la principal: YouTube puede limitarla).
2. En una ventana privada del navegador, inicia sesión en youtube.com con esa cuenta y exporta las cookies de `youtube.com` en formato Netscape (extensión «Get cookies.txt LOCALLY»). Cierra la ventana privada después, para que la sesión no rote las cookies.
3. Copia el fichero al servidor como `server/cookies.txt` (`scp`) y reinicia: `sudo docker compose up -d --build`.

`docker-compose.yml` monta `./cookies.txt` en el contenedor. Crea el fichero antes (`touch cookies.txt`) o Docker creará una carpeta con ese nombre. Un fichero vacío se ignora. Las cookies caducan: si vuelve a fallar, repite el proceso. `cookies.txt` está en `.gitignore`.
