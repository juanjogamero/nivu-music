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
