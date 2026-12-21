# NIVU Music

Reproductor de música para escritorio basado en [YTubic / ARMORY](https://github.com/armory31/armory-web-player). Conserva el motor y las funciones del proyecto de origen, con una nueva identidad visual. Esta bifurcación se distribuye bajo [GPL-3.0-only](LICENSE); los cambios y su código fuente deben permanecer disponibles conforme a la licencia.

## Qué hace esta versión

- Buscar música, artistas, álbumes y listas en el catálogo que consulta el cliente de origen.
- Reproducir canciones, administrar la cola, favoritos, listas y biblioteca.
- Mostrar letras cuando alguna de las fuentes consultadas ofrece una coincidencia.
- Compartir canciones mediante enlaces públicos a YouTube Music.
- Iniciar sesión y sincronizar biblioteca en **tu propio proyecto Firebase**, una vez configurado.
- Ejecutarse como aplicación de escritorio en Windows, macOS y Linux, con las limitaciones de las compilaciones de origen.

**Estado real:** el rediseño y el frontend se han compilado y comprobado con TypeScript. No hay un proyecto Firebase propio configurado, ni se ha probado la reproducción con credenciales reales. Las versiones móviles para iPhone y Android **todavía no funcionan**: el motor original usa `yt-dlp` y un proceso local que no se puede trasladar sin más al móvil. La versión web de Vite tampoco sustituye a la aplicación instalada: el navegador bloquea las llamadas a InnerTube y no dispone del motor de audio local.

## Primeros pasos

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

`vite build`, `tsc --noEmit` y `eslint .` comprobaron la interfaz y 233 pruebas de Vitest pasaron. No hay compilaciones de Rust, macOS, iOS o Android realizadas en este entorno; la reproducción y el acceso a Firebase todavía requieren una prueba real.
