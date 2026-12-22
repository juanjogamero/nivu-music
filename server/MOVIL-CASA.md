# Salida por el móvil de casa (para que suenen las canciones nuevas)

Objetivo: que el servidor pida las canciones a YouTube **desde la IP de tu casa** (la del móvil Android viejo), que YouTube no bloquea, en vez de la IP del VPS.

## En el móvil Android (en casa, con wifi)
1. Instala **Tailscale** (Play Store) e inicia sesión con la misma cuenta que usarás en el VPS.
2. En la app: menú de los tres puntos → **Run as exit node** (Usar como nodo de salida) → activar.
3. Ajustes del móvil → Batería → Tailscale → **Sin restricciones** (para que no lo duerma).
4. Déjalo enchufado y con wifi.

## En el panel de Tailscale (login.tailscale.com/admin/machines) desde cualquier ordenador
1. Busca el móvil → ⋯ → **Edit route settings** → marca **Use as exit node**.
2. ⋯ → **Disable key expiry**.
3. Anota el **nombre de la máquina** del móvil.
4. Settings → Keys → **Generate auth key** (Reusable, 90 días). **No me la pegues.**

## En el VPS (SSH)
```
cd ~/nivu-music && git pull && cd server
nano .env
```
Añade estas líneas (la clave la pegas tú aquí, nunca en el chat):
```
COMPOSE_PROFILES=home
TS_AUTHKEY=<la clave que acabas de generar>
TS_EXIT_NODE=<nombre de máquina del móvil>
YTDLP_PROXY=socks5://tailscale:1055
```
Guarda (Ctrl+O, Enter, Ctrl+X) y arranca:
```
sudo docker compose up -d --build
sudo sh check-exit.sh
```
Debe salir `loc=ES` y la extracción de prueba con `URL-OK`. Pégame esa salida.

## Si algo falla
- `loc=FR`/`DE` o error: el móvil está apagado, sin wifi o sin marcar como nodo de salida.
- Si el móvil se apaga, las canciones nuevas fallan (las ya cacheadas siguen sonando) y la app avisa en vez de reintentar.
