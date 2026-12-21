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
