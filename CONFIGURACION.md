# NIVU Music: cómo se pondrá en marcha

## Lo que verá la persona que la use

Abre NIVU Music en su ordenador e inicia sesión. En la pantalla principal encuentra música para explorar, buscar por canción o artista, escuchar, añadir a su cola y guardar en favoritos o listas. Su biblioteca queda asociada a la cuenta y puede verse en otra instalación que use el mismo proyecto Firebase. La reproducción y las letras dependen de la disponibilidad de las fuentes externas; las listas guardadas pertenecen a NIVU Music y no son las listas privadas de una cuenta de YouTube.

## Antes de ofrecerla a otros

1. **Proyecto propio para cuentas:** crea Firebase Authentication con el proveedor Correo/Contraseña y una base Firestore. Publica el archivo `firestore.rules` de este repositorio y comprueba con dos cuentas de prueba que cada persona solo puede acceder a su biblioteca.
2. **Configuración de compilación:** copia `.env.example` a `.env.local` y rellena las seis variables `VITE_FIREBASE_*` con la configuración de la aplicación web de TU proyecto. Añade `VITE_PUBLIC_REPO_URL` con la URL de tu GitHub si quieres que la aplicación abra allí los informes de problemas. Las versiones de GitHub Releases necesitan las seis variables de Firebase configuradas como secretos; el flujo de publicación toma automáticamente la URL del repositorio. Usa un proyecto de Firebase tuyo y nunca las credenciales de ARMORY.
3. **Prueba real:** inicia sesión, busca, reproduce, crea una lista y verifica que aparece al acceder con la misma cuenta desde una segunda instalación. Ejecuta la batería de tests y verifica Windows, macOS y Linux antes de distribuir.
4. **Distribución:** un tag `v*` activa el flujo de GitHub Actions y prepara un borrador de versión de escritorio. Las aplicaciones firmadas en Windows y certificadas en macOS requieren las credenciales de firma apropiadas; sin ellas pueden aparecer avisos de seguridad.

## iPhone y Android

El proyecto de origen tiene interfaz React y estructura de Tauri, pero el reproductor **no se puede usar tal cual en móviles**. `yt-dlp` se ejecuta como proceso local y el complemento Shell de Tauri solo permite abrir URL en iOS y Android. Además, abrir la interfaz en Safari o Chrome no da acceso al servidor local de audio del equipo. No se han generado IPA ni APK ni se han verificado dispositivos físicos.

La ruta para un producto móvil con la misma cuenta y biblioteca es conservar la interfaz y Firebase, adaptar navegación y controles táctiles y **sustituir el motor de reproducción por uno con permiso para distribuir música en móvil**. Eso exige decidir quién aporta el catálogo y las licencias. El reproductor oficial incrustado de YouTube permite otra experiencia, con vídeo visible y posibles anuncios, pero no reproduce el audio por separado ni da las mismas prestaciones que el cliente original.

## Servicios

- **YouTube Music InnerTube:** catálogo no oficial del proyecto original, sin clave pública configurada. Puede cambiar o dejar de responder.
- **yt-dlp:** motor de audio local del proyecto original para escritorio; no es una API oficial ni un acuerdo comercial de reproducción.
- **Firebase Auth y Firestore:** cuentas y biblioteca sincronizada en tu proyecto. Variables y reglas requeridas.
- **LRCLIB, YouTube Music, Musixmatch y Genius:** letras de forma opcional, con coincidencias imperfectas o acceso variable.
- **iTunes Search:** carátulas ampliadas, solo cuando se encuentra una coincidencia.
- **Last.fm y Discord:** integraciones opcionales, con cuentas o identificadores propios.

## Licencia y nombre

Este clon conserva el archivo `LICENSE` GPL-3.0-only, los créditos del proyecto original y la obligación de facilitar el código de las versiones distribuidas. **NIVU Music** es una propuesta de nombre de trabajo; una búsqueda en internet no equivale a comprobar derechos de marca o dominio disponible.
