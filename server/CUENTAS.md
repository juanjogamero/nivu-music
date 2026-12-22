# Cuentas, copia de seguridad y «escuchar juntos»

Todo vive en tu propio servidor (volumen `nivu-data`, carpeta `/data`): no hay servicios externos.

## Cómo funciona

- Cada persona (tú, tu hermano, tu madre…) crea su cuenta con **correo y contraseña** o con **Google**.
- Para crear una cuenta hace falta el **código de acceso**: es el valor de `ACCESS_PASSWORD` del `.env`. Solo se lo das a quien quieras invitar.
- La biblioteca (Me gusta, listas, álbumes, artistas) y los ajustes se guardan en el servidor y se sincronizan solos entre dispositivos. En un dispositivo nuevo basta con entrar.
- Las contraseñas se guardan con scrypt (nunca en claro). Máximo 50 cuentas.

## Actualizar el VPS (una vez)

```bash
cd ~/nivu-music
git pull
cd server
docker compose build nivu-audio
docker compose up -d
```

El volumen `nivu-data` es donde están las cuentas: **no lo borres** (`docker compose down -v` lo elimina).

## Activar «Entrar con Google» (opcional, gratis)

1. Entra en https://console.cloud.google.com y crea un proyecto (p. ej. «NIVU Music»).
2. **APIs y servicios → Pantalla de consentimiento de OAuth**: tipo *Externo*, nombre «NIVU Music», tu correo. Publica la app («En producción») para que puedan entrar tu hermano y tu madre.
3. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web**.
   - Orígenes de JavaScript autorizados: `https://nivu-music.pages.dev` (y tu dominio propio si lo usas).
   - No hace falta URI de redirección.
4. Copia el **ID de cliente** (acaba en `.apps.googleusercontent.com`). Es público: puede ir en el chat.
5. En el VPS añade a `~/nivu-music/server/.env` la línea `GOOGLE_CLIENT_ID=ese-id` (con `nano`) y reinicia: `docker compose up -d`.

Sin esa variable, el botón de Google no aparece y funciona solo correo y contraseña.

## Copia de seguridad de las cuentas

```bash
docker run --rm -v server_nivu-data:/data -v "$PWD":/backup alpine tar czf /backup/nivu-data.tgz -C /data .
```

(El nombre del volumen puede llevar otro prefijo: mira `docker volume ls`).


## Registro abierto

Cualquiera puede crear cuenta (Google o correo y contraseña) sin código. Frenos: 5 altas por hora y por IP, y un máximo de `MAX_ACCOUNTS` cuentas (50 por defecto). Para cerrar el registro y exigir de nuevo el código de acceso, pon `REQUIRE_CODE=1` en el `.env` del VPS y `docker compose up -d`.

## Panel de administración

Entra en `https://nivu-music.pages.dev/admin` con la contraseña de acceso del servidor (`ACCESS_PASSWORD`; si prefieres otra distinta solo para el panel, pon `ADMIN_PASSWORD` en el `.env`). La sesión dura 8 horas y solo vive en esa pestaña.

- **Personas**: lista con buscador, filtros (Google, contraseña, suspendidas), orden y exportación a CSV. Una persona puede tener los dos accesos; «Google» se marca la primera vez que entra con Google.
- **Ficha** (al pulsar en una persona): cifras de su biblioteca (canciones, listas, artistas, horas; nunca lo que escucha), cambiar nombre, poner una contraseña nueva (cierra sus sesiones), cerrar sus sesiones, suspender/reactivar y expulsar.
- **Suspender**: corta el acceso al instante (también al audio) y conserva sus datos; no puede volver a registrarse con ese correo. **Expulsar**: borra la cuenta y su copia de datos (el correo queda libre).
- **Registro**: interruptor para cerrarlo o abrirlo sin reiniciar nada.
- **Actividad**: altas, entradas y acciones del panel (últimos 300 sucesos).
- **Servidor**: tiempo en marcha, cuentas, estado de «Entrar con Google», sesiones de «escuchar juntos» y uso de la caché de audio.

## Panel de administración: mensajes, estado, registros y ajustes

Pestañas nuevas de `/admin` (requieren el servidor actualizado):

- **Mensajes**: chat con cada persona (aparece en su menú de cuenta → Mensajes, con aviso y punto de no leído) y «Mensaje a todos» (aviso a las cuentas activas). Límite de 10 mensajes/hora por usuario, 1000 caracteres. Los hilos se guardan en `DATA_DIR/messages.json`; al expulsar a alguien se borra su hilo.
- **Estado**: comprobaciones de YouTube, yt-dlp, salida/proxy, bgutil, LRCLIB, Google, disco, memoria y CPU, con texto de «qué hacer» y botones: *Probar YouTube ahora*, *Reintentar ahora* (reinicia bloqueos) y *Vaciar caché* (con confirmación).
- **Registros**: últimas ~600 líneas del servidor en memoria, filtrables por nivel y texto. Se ocultan contraseñas, tokens de sesión y cadenas hexadecimales largas.
- **Ajustes**: registro abierto/cerrado, límite de cuentas (1–500), modo mantenimiento con mensaje (bloquea acceso y reproducción; el panel sigue funcionando) y anuncio en la app (cada persona puede cerrarlo; si cambia el texto reaparece).

Rutas: `GET/POST /admin/config`, `GET /admin/messages`, `GET/POST/DELETE /admin/messages/<id>`, `POST /admin/messages/all`, `GET /admin/logs`, `GET /admin/health`, `POST /admin/ops/(probe-youtube|clear-cache|reset-blocks)`. App: `GET /app/config` (público), `GET/POST /me/<sesión>/inbox`.

**Latidos** (pestaña del panel): una muestra cada 5 s durante 30 min (módulo `server/metrics.mjs`, `GET /admin/metrics`) con CPU, memoria, reacción del servidor (retraso del bucle de eventos), tiempo de respuesta (p95), peticiones por minuto y descargas de YouTube activas/en espera. El corazón y las gráficas pasan a ámbar o rojo si el servidor va justo o saturado.

## Alternativa gratuita cuando YouTube bloquea al servidor (Piped)

Si yt-dlp falla, el servidor pide el audio a servidores públicos de Piped (`server/fallback.mjs`), que tienen otras IP. Es gratis y no necesita ningún aparato en casa, pero es frágil: YouTube también bloquea muchas de esas instancias. Variables opcionales en `.env`: `FALLBACK_PIPED=1` (activar; viene desactivada porque hoy todas las instancias públicas fallan y solo añade espera) y `PIPED_INSTANCES=https://a,https://b` (lista propia). Su estado aparece en el panel → Estado.

**Precarga de la biblioteca** (panel → Estado → «Precargar la música de todas las cuentas», `POST /admin/ops/warm-library`): reúne hasta 300 canciones (primero las de «Me gusta», luego las más recientes) de las copias de todas las cuentas y las baja al servidor con la cola de precarga normal (una cada ~6 s, solo cuando no hay nada más que hacer). La caché conserva las canciones 30 días y hasta 6 GB.
