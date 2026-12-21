# Plan de futuro: cookies de YouTube (avisos y renovación automática)

> **Estado: solo plan, nada de esto está implementado todavía.**
> Hoy el servidor de audio usa un `cookies.txt` de YouTube que hay que subir a mano
> (`scp`) y que caduca. Cuando caduca, las canciones dejan de cargar con el error
> «Sign in to confirm you're not a bot».

## Objetivo

1. **Enterarse** cuando la cookie falle (Telegram u otro canal), sin tener que descubrirlo al pulsar play.
2. **Renovarla sola** para que no falle, o al menos reducir el trabajo manual a casi cero.

## Fase 1 — Detectar y avisar (recomendado, gratis, ~1 h de trabajo)

**Cómo detectar.** El servidor (`server/stream-server.mjs`) ya ve el error de yt-dlp. Se añade:

- Un contador de fallos consecutivos cuyo mensaje contenga `Sign in to confirm` o `cookies are no longer valid`.
- Un chequeo programado (cada 6 h) que descarga los metadatos de un vídeo fijo y comprueba que funciona. Así se detecta aunque nadie esté escuchando.
- Al pasar de «funciona» a «falla» se envía **un solo aviso** (y otro cuando vuelva a funcionar), para no recibir spam.

**Dónde avisar** (de mejor a peor opción para este caso):

| Canal | Coste | Comentario |
|---|---|---|
| **Telegram bot** | Gratis | Recomendado. Se crea con @BotFather; el servidor hace un `POST` a la API del bot. Sin servidores extra. |
| **ntfy.sh** | Gratis | Notificación push al móvil con un simple `curl`; no necesita cuenta. Alternativa más simple. |
| Correo (SMTP) | Gratis | Válido, pero llega tarde. |
| WhatsApp | De pago (API oficial) o poco fiable (no oficial, riesgo de bloqueo de número) | No lo recomiendo para esto. |

Configuración prevista (variables nuevas en `.env`, nunca en el repositorio):
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. El aviso nunca incluirá cookies, token ni contraseña.

## Fase 2 — Renovación automática (más delicada)

Las cookies de una sesión de Google **rotan** y YouTube puede invalidarlas. Opciones, de menos a más esfuerzo:

1. **Renovación semiautomática (recomendada como primer paso).** Un script en tu PC (o móvil) que, al recibir el aviso de Telegram, te guía: abre una ventana privada, tú inicias sesión, se exporta `youtube.com` y se sube al VPS con `scp`. Dos minutos en lugar de investigar el fallo.
2. **Navegador persistente en el VPS** (Chromium sin pantalla con un perfil guardado) que mantiene la sesión abierta y exporta las cookies a `cookies.txt` cada pocas horas. Es lo más cercano a «sin tocar nada», pero:
   - El **primer inicio de sesión** es manual (verificación en dos pasos).
   - Google puede pedir verificaciones desde la IP del VPS y bloquear la sesión.
   - Consume RAM (~300–500 MB) y hay que mantenerlo.
3. **Proveedor de PO Token** (contenedor adicional que genera el «token de prueba de origen» que YouTube exige cada vez más). Reduce la dependencia de cookies, pero yt-dlp no lo genera por sí mismo: hay que integrar un proveedor externo y seguir sus guías.
4. **Salir por otra IP** (proxy residencial o similar). Suele eliminar el bloqueo de bot en origen, pero **tiene coste** y añade un tercero.

## Riesgos y reglas (importantes)

- Usa una **cuenta secundaria de Google**, no la principal: la propia documentación de yt-dlp avisa de que usar cuentas puede acabar en bloqueo temporal o permanente.
- Exporta las cookies desde una **ventana privada**, entrando en `youtube.com/robots.txt` en esa misma pestaña y cerrándola después, para que YouTube no las rote.
- El `cookies.txt` equivale a una sesión iniciada: solo en el VPS (`chmod 600`), jamás en el repositorio ni en el chat.
- Limita el volumen de descargas (el servidor ya limita por IP) para no llamar la atención.
- Descargar de YouTube incumple sus condiciones de uso: mantén NIVU Music para uso personal.

## Orden sugerido

1. Fase 1 completa (aviso por Telegram + chequeo cada 6 h).
2. Renovación semiautomática (script guiado).
3. Solo si sigue siendo una molestia: navegador persistente o proveedor de PO Token.

## Fuentes

- Guía de yt-dlp sobre YouTube (exportar cookies, rotación, riesgo de bloqueo, PO Token): https://github.com/yt-dlp/yt-dlp/wiki/Extractors
