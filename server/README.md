# Servidor de audio

Replica en la nube el servidor local de ARMORY: descarga el audio con `yt-dlp` y
lo sirve al reproductor. Con él, la web de NIVU Music reproduce **solo audio**
(sin vídeo visible) en iPhone, Android y ordenador, con el mismo motor que la
app de escritorio.

## Puesta en marcha (VPS con Docker, p. ej. tu OVH)

```bash
cd server
echo "TOKEN=$(openssl rand -hex 24)" > .env
echo "ALLOWED_ORIGINS=https://tu-web.pages.dev" >> .env
read -rsp "Contraseña de acceso: " p; echo "ACCESS_PASSWORD=$p" >> .env; unset p
docker compose up -d --build
```

Después pon HTTPS delante (necesario: la web usa HTTPS). Con Nginx, copia
[`nginx-audio.conf`](nginx-audio.conf) (ya incluye límites de peticiones, HTTP/2 y
la IP real del cliente). Con Caddy basta:

```
audio.tu-dominio.com {
    reverse_proxy 127.0.0.1:8787
}
```

Prueba: `curl -I https://audio.tu-dominio.com/health` debe responder 200.

## Cómo se protege el acceso

La web **no lleva ningún secreto**. Se compila solo con el origen del servidor:

```bash
VITE_AUDIO_ORIGIN=https://audio.tu-dominio.com pnpm exec vite build
```

1. Al abrirla, pide la contraseña (`ACCESS_PASSWORD`) y la envía por HTTPS a `POST /login`.
2. El servidor responde con una **sesión firmada** (HMAC con `TOKEN`) válida `SESSION_DAYS` días (90 por defecto). La web la guarda en el dispositivo y la usa en la URL del audio.
3. Los intentos de contraseña se frenan: 8 fallos por IP en 15 minutos (y 300 por hora en total) bloquean el login, y cada fallo tarda 0,4 s. Nginx añade su propio límite por IP.
4. `GET /SESIÓN/check` permite a la web saber si la sesión sigue siendo válida.
5. **Revocar todas las sesiones:** cambia `TOKEN` en `.env` y reinicia. Cambiar `ACCESS_PASSWORD` solo afecta a nuevos accesos.

`TOKEN` sigue valiendo como acceso directo (`/TOKEN/stream/ID`) para pruebas con `curl`, pero ya no se publica en ninguna parte. Pruebas: `node --test server/test/auth.test.mjs`.

## Velocidad de carga

- El servidor **empieza a enviar el audio mientras yt-dlp aún lo descarga** (si YouTube informa del tamaño exacto, siempre en webm): la canción suena a los pocos segundos en lugar de esperar a tenerla entera. En los logs verás `extracción X ms` y `completa en Y ms`.
- La web pide por adelantado las **2 canciones siguientes** de la cola (`/prefetch`), así que al cambiar de tema ya están en el servidor.
- yt-dlp va en formato zipapp (arranca más rápido) y su caché persiste entre reinicios (volumen `ytdlp-cache`). Además ahora **sí se actualiza solo** al arrancar (antes no podía por permisos).
- Para elegir el cliente de YouTube más rápido en tu VPS: `sudo docker compose exec nivu-audio sh /app/bench.sh` y, si alguno gana claramente, añade en `YTDLP_EXTRA_ARGS` de `docker-compose.yml` p. ej. `--js-runtimes node --extractor-args youtube:player_client=tv`.

## Avisos importantes

- **YouTube y los servidores:** YouTube suele pedir «confirma que no eres un bot» a las IP de centros de datos (OVH incluido). Si pasa, hay que dar a yt-dlp un `cookies.txt` (`YTDLP_COOKIES`) de una cuenta secundaria, o usar un proxy residencial. No hay una solución definitiva y puede romperse en cualquier momento.
- **Términos y derechos:** descargar audio de YouTube y servirlo a otras personas incumple las condiciones de YouTube y puede infringir derechos de autor. Úsalo en privado (tú y tu familia); no lo publiques como servicio abierto ni cobres por él.
- **Coste:** el tráfico de audio sale de tu VPS (≈ 3–5 MB por canción). El acceso va protegido por contraseña y sesiones firmadas (ver arriba); aun así, usa una contraseña larga y limita `ALLOWED_ORIGINS`.
- **Capacidad:** 4 descargas simultáneas y 120 peticiones/minuto por IP (ajustables). Un VPS pequeño sirve a unas pocas personas.

## Si YouTube pide «confirma que no eres un bot»

1. Usa una **cuenta de Google secundaria** (nunca la principal: YouTube puede limitarla).
2. En una ventana privada del navegador, inicia sesión en youtube.com con esa cuenta y exporta las cookies de `youtube.com` en formato Netscape (extensión «Get cookies.txt LOCALLY»). Cierra la ventana privada después, para que la sesión no rote las cookies.
3. Copia el fichero al servidor como `server/cookies.txt` (`scp`) y reinicia: `sudo docker compose up -d --build`.

`docker-compose.yml` monta `./cookies.txt` en el contenedor. Crea el fichero antes (`touch cookies.txt`) o Docker creará una carpeta con ese nombre. Un fichero vacío se ignora. Las cookies caducan: si vuelve a fallar, repite el proceso. `cookies.txt` está en `.gitignore`.
