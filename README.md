# NIVU Music

Reproductor de música para escritorio basado en [YTubic / ARMORY](https://github.com/armory31/armory-web-player). Conserva el motor y las funciones del proyecto de origen, con una nueva identidad visual. Esta bifurcación se distribuye bajo [GPL-3.0-only](LICENSE); los cambios y su código fuente deben permanecer disponibles conforme a la licencia.

## Qué hace esta versión

- Buscar música, artistas, álbumes y listas en el catálogo que consulta el cliente de origen.
- Reproducir canciones, administrar la cola, favoritos, listas y biblioteca.
- Mostrar letras cuando alguna de las fuentes consultadas ofrece una coincidencia.
- Compartir canciones mediante enlaces públicos a YouTube Music.
- Iniciar sesión y sincronizar biblioteca en **tu propio proyecto Firebase**, una vez configurado.
- Ejecutarse como aplicación de escritorio en Windows, macOS y Linux, con las limitaciones de las compilaciones de origen.

**Estado real:** hay dos versiones del mismo proyecto.

- **Escritorio (Tauri):** motor original con `yt-dlp`. Sin cambios funcionales.
- **Web / PWA (iPhone, Android y cualquier navegador):** mismo motor de audio que el escritorio (solo audio, crossfade, ecualizador, modo DJ), alimentado por un servidor de audio propio (`server/`, réplica del servidor local de ARMORY) y un proxy de catálogo (`worker/`). Se instala desde el navegador. Si no se configura el servidor de audio, la web usa como alternativa el reproductor oficial de YouTube (con vídeo visible y sin modo DJ).

Comprobado: servidor de audio con un `yt-dlp` simulado (rangos, CORS, token), reproducción de audio real en navegador contra ese servidor con cambio de canción, y compilación, `tsc`, `eslint`, 233 pruebas y una prueba de navegador del motor web con un reproductor simulado (cola, siguiente, fin de canción, error de vídeo, diseño móvil y escritorio). **No comprobado todavía:** reproducción real contra YouTube y catálogo real a través del proxy (el entorno de desarrollo no tenía acceso a YouTube), Firebase, y dispositivos físicos iPhone/Android. Sin Firebase configurado, la web funciona en modo invitado con la biblioteca guardada en el dispositivo.

## Primeros pasos (escritorio)

1. Crea un proyecto Firebase de tu propiedad y copia `.env.example` a `.env.local` con su configuración web.
2. Activa el inicio de sesión por correo y contraseña, crea Firestore y publica `firestore.rules` en ese proyecto.
3. Ejecuta `pnpm install` y `pnpm tauri dev` en un equipo con los requisitos de [Tauri 2](https://v2.tauri.app/start/prerequisites/).
4. Consulta [CONFIGURACION.md](CONFIGURACION.md) para el despliegue y las decisiones necesarias para móvil.

No se incluyen contraseñas ni acceso al proyecto Firebase del autor original. La configuración web pública de Firebase se distribuye dentro de la aplicación; la protección de los datos depende de las reglas de Firestore y de la autenticación.

## Tecnologías y servicios

| Función | Servicio en esta copia | Dependencia |
| --- | --- | --- |
| Interfaz y app de escritorio | React, TypeScript, Tauri | Código incluido |
| Búsqueda y catálogo de escritorio | Interfaz no oficial InnerTube de YouTube Music | Puede cambiar sin aviso |
| Audio en escritorio | `yt-dlp` y servidor local del proyecto original | Descarga inicial y compatibilidad con YouTube |
| Cuentas y biblioteca | Firebase Authentication y Firestore | Proyecto propio obligatorio |
| Letras | YouTube Music, LRCLIB, Musixmatch, Genius | Disponibilidad variable |
| Carátulas ampliadas | iTunes Search API | Coincidencia opcional |
| Historial Last.fm | Last.fm | Integración opcional con claves propias |
| Estado en Discord | Discord Rich Presence | Aplicación Discord propia opcional |

**Importante sobre el catálogo:** ni la API oficial de Spotify ni la de YouTube Music proporcionan en este proyecto una licencia de streaming de música. Este código hereda la vía no oficial del proyecto original. No se debe presentar como un servicio musical independiente con catálogo garantizado, reproducción sin anuncios o una suscripción "Premium" autorizada por YouTube.

## Verificaciones

`vite build`, `tsc --noEmit` y `eslint .` comprobaron la interfaz y 238 pruebas de Vitest (más 9 del servidor, con `node --test server/test/auth.test.mjs`) pasaron. No hay compilaciones de Rust, macOS, iOS o Android realizadas en este entorno; la reproducción y el acceso a Firebase todavía requieren una prueba real.

## Versión web: puesta en marcha

1. Publica el proxy de catálogo ([worker/README.md](worker/README.md)) y el servidor de audio ([server/README.md](server/README.md)).
2. Copia `VITE_CATALOG_PROXY_URL` y `VITE_AUDIO_ORIGIN` (solo el origen, sin secretos: la web pide la contraseña al abrirla) en `.env.local` y compila con `pnpm exec vite build`.
3. Sube `dist/` a Cloudflare Pages (o cualquier hosting estático en la raíz de un dominio con HTTPS).
4. Abre la URL en el móvil → «Añadir a pantalla de inicio».
