# Proxy de catálogo (Cloudflare Worker)

La web de NIVU Music necesita este pequeño servicio para consultar el catálogo
de YouTube Music, porque los navegadores bloquean esa conexión directa (CORS).
Solo reenvía búsquedas y listados; no guarda datos ni cuentas. El plan gratuito
de Cloudflare Workers (100.000 peticiones al día) basta para empezar.

## Publicarlo

```bash
cd worker
npx wrangler login
# Edita wrangler.toml: ALLOWED_ORIGINS = "https://tu-dominio.com"
npx wrangler deploy
```

Wrangler muestra una URL del tipo `https://nivu-catalog-proxy.TU-USUARIO.workers.dev`.
Esa URL va en `VITE_CATALOG_PROXY_URL` al compilar la web.

## Publicar la web

```bash
echo "VITE_CATALOG_PROXY_URL=https://nivu-catalog-proxy.TU-USUARIO.workers.dev" >> .env.local
pnpm install && pnpm exec vite build
npx wrangler pages deploy dist --project-name nivu-music
```

(Cloudflare Pages sirve la web desde la raíz del dominio, como necesita la
instalación como app. `public/_redirects` ya contiene la regla para las rutas.)

## Listas colaborativas (`collab.js`)

Segundo Worker, independiente del proxy: guarda listas que cualquiera con el
enlace puede ver y a las que puede añadir canciones; solo quien las creó (clave
guardada en su navegador) puede quitar canciones, renombrarlas o borrarlas.
Usa un almacén KV gratuito.

El flujo de despliegue de la web lo publica solo (`worker/deploy-collab.sh`) si
el token de Cloudflare tiene permisos de **Workers Scripts: Edit** y
**Workers KV Storage: Edit**. A mano:

```bash
cd worker && bash deploy-collab.sh   # con CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID
```

La web lo usa a través de `VITE_COLLAB_URL` (ya fijada en el workflow).
