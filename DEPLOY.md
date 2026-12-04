# Despliegue en el servidor IA (`alice@100.84.195.20`)

> Desde tu PC el nombre `alice-ia` **no se resuelve** (`Could not resolve hostname`); usa la IP de Tailscale `100.84.195.20`.
> (Dentro del servidor el nombre de la máquina sí es `alice-ia`.)

Guía para subir ALC Inspector al servidor y dejarlo corriendo en Docker: el panel (`qa-inspector`) + una base **MariaDB**
(`qa-inspector-db`, contenedor aparte) donde viven los usuarios, los proyectos y sus flujos. El historial de ejecuciones
(JSON + capturas) sigue en disco, en un volumen, sin cambios.

> **Estado:** todo esto (migraciones, login, proyectos, editor de flujos) se probó de punta a punta en local contra una
> MariaDB real y contra `https://dev.alicesolutions.net/remesas/`. **La imagen Docker todavía no se construyó en el
> servidor con este código** (acá no hay Docker para probarla) — si `docker build`/`docker compose up` falla, copia el
> error tal cual y se corrige.
>
> **Si ya tenías una instancia de `qa-inspector` corriendo** (sin base de datos, de un despliegue anterior), esto es una
> actualización importante: agrega un contenedor MariaDB y cambia cómo se entra al panel. Andá directo a
> [Actualizar una instancia que ya corre](#actualizar-una-instancia-que-ya-corre-sin-base-de-datos).

## Qué se despliega

| Archivo | Para qué |
|---|---|
| `Dockerfile` | Imagen basada en `mcr.microsoft.com/playwright:v1.63.0-noble` (ya trae Chromium). La etiqueta debe coincidir con la versión de Playwright de `package-lock.json` |
| `docker-compose.yml` | Dos servicios: `mariadb` (imagen oficial `mariadb:11.4`, con su volumen) y `qa-inspector` (puerto `3003`, volumen `qa-inspector-data` para el historial, `ipc: host` e `init: true` recomendados por Playwright) |
| `.env` (lo creas tú) | `DB_ROOT_PASS`, `DB_USER`, `DB_PASS`, `DB_NAME`, `ADMIN_USER`, `ADMIN_PASS`, `PANEL_USER`, `PANEL_PASS`, `PUERTO_PUBLICO`, `MAX_NAVEGADORES`, `MAX_EJECUCIONES` (plantilla: `.env.example`) |
| `empaquetar.ps1` | Crea `qa-inspector.tar.gz` sin `node_modules`, sin `data/` y sin secretos |

## Base de datos: qué hace sola al arrancar

No hay un paso manual de "crear las tablas". La primera vez que el contenedor `qa-inspector` se conecta a una base vacía:

1. Aplica el esquema (`lib/migraciones/001_init.sql` y `002_proyecto_config.sql`: usuarios, proyectos, flujos, sesiones, ejecuciones).
2. Crea el primer usuario del panel con `ADMIN_USER`/`ADMIN_PASS` del `.env` (si no los definís, queda `admin` / `cambiar123`
   — **cambialo**, es solo para no bloquearte el primer arranque).
3. Migra el catálogo de 26 flujos de `lib/flujos.js` a un proyecto nuevo **"ALCWARE · Remesas"**, ya apuntando a
   `https://dev.alicesolutions.net/remesas/`. A partir de ahí ese archivo del código ya no se usa: los flujos se editan
   desde el panel (pestaña **Flujos QA → Editor de flujos**) y viven en la tabla `flujos`.
4. Separa 7 de esos 26 flujos (los que son patrones de QA genéricos — sesión, doble clic, búsqueda, paginación,
   exportar) a un segundo proyecto, **"Plantillas · Pruebas comunes"**, pensado como punto de partida para copiar a
   proyectos nuevos (con su historial ya corrido, si lo tenían). Los 19 restantes, específicos del negocio de la
   casa de cambio, quedan en "ALCWARE · Remesas". Este paso (`reorganizarComunes` en `lib/semilla.js`) es
   idempotente: en cada arranque revisa si hace falta reacomodar algo y, si no, no hace nada.

Si el contenedor arranca antes de que MariaDB esté lista, no se cae: reintenta solo cada 10 s (lo avisa por log) hasta
conectar.

## 1. Antes de tocar nada: ¿qué corre hoy en el puerto 3003?

Hoy hay un `alc-inspector` (versión anterior) respondiendo en `http://100.84.195.20:3003`. Averigua **cómo** corre, para poder
reemplazarlo y, si hace falta, volver atrás:

```bash
ssh alice@100.84.195.20
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}' | grep -i 3003     # ¿es un contenedor?
sudo ss -ltnp | grep ':3003'                                                     # ¿o un proceso suelto (node, pm2)?
pm2 ls 2>/dev/null; systemctl list-units --type=service | grep -i -E 'qa|inspector'
```

Apunta el resultado: es lo que hay que parar en el paso 4.

## 2. Empaquetar y subir (desde tu PC)

```powershell
cd C:\Users\jonak\Downloads\qa-server\qa-server
.\empaquetar.ps1
scp ..\qa-inspector.tar.gz alice@100.84.195.20:~/
```

(`scp` pedirá la contraseña de `alice`.)

## 2b. Si administras el servidor con **Portainer** (Stacks)

El editor web de Portainer solo recibe el texto del compose, **sin el `Dockerfile` ni el código**. Por eso `docker-compose.yml`
(que tiene `build: .`) da este error al desplegar el stack:

> `failed to read dockerfile: open Dockerfile: no such file or directory`

Se hace en dos pasos: primero se **construye la imagen por SSH**, y el stack solo la **usa**.

**Paso A: construir la imagen en el servidor** (una vez, y cada vez que actualices el código):

```bash
mkdir -p ~/qa-inspector && tar -xzf ~/qa-inspector.tar.gz -C ~/qa-inspector
cd ~/qa-inspector
docker build -t qa-inspector:latest .     # la primera vez descarga la imagen base (~1,5 GB) y tarda varios minutos
docker images | grep qa-inspector         # debe aparecer qa-inspector  latest
```

(`qa-inspector.tar.gz` es el paquete del código que genera `empaquetar.ps1`; **no** es una imagen de Docker, así que no se usa
con `docker load`. Si aun así ya tienes una imagen `qa-inspector:latest` cargada, salta al paso B.)

**Paso B: crear el stack en Portainer**

1. *Stacks → Add stack*, nombre `qa-inspector`, método **Web editor**.
2. Pega el contenido de **`docker-compose.portainer.yml`** (no el `docker-compose.yml`).
3. En *Environment variables* añade al menos: `DB_ROOT_PASS`, `DB_PASS`, `ADMIN_PASS` (tres contraseñas largas propias,
   distintas entre sí) y `PUERTO_PUBLICO` (`3004` para probar en paralelo a la instancia actual; `3003` cuando la
   sustituyas). `PANEL_USER`/`PANEL_PASS` son opcionales (capa extra con HTTP Basic, además del login del panel).
4. *Deploy the stack*.

Para actualizar más adelante: repite el paso A con el paquete nuevo y, en Portainer, abre el stack y pulsa **Update the stack**
(deja desactivado "Re-pull image", porque la imagen es local). Un simple *restart* del contenedor **no** recoge una imagen
reconstruida con el mismo nombre: hay que recrear el contenedor, que es lo que hace *Update the stack*.

## 3. Instalar en el servidor, **en paralelo** a la instancia actual (puerto 3004)

*(Si usas Portainer, ya lo has hecho en 2b: pasa a "Comprobar" más abajo.)* Con SSH y sin Portainer:

Primero se levanta la versión nueva en otro puerto para probarla sin tocar la que funciona:

```bash
mkdir -p ~/qa-inspector && tar -xzf ~/qa-inspector.tar.gz -C ~/qa-inspector
cd ~/qa-inspector
cp .env.example .env
nano .env            # DB_ROOT_PASS, DB_PASS y ADMIN_PASS con contraseñas largas propias; PUERTO_PUBLICO=3004
chmod 600 .env

docker compose up -d --build     # la primera vez descarga las imágenes base (playwright ~1,5 GB + mariadb) y tarda varios minutos
docker compose ps                # ambos servicios listados; mariadb "healthy" tras ~30 s
docker compose logs qa-inspector --tail 20    # debe mostrar "Inspector corriendo en puerto 3000" y "[db] conectada"
curl -s http://localhost:3004/salud                                   # {"ok":true}
curl -sI https://dev.alicesolutions.net/remesas/ | head -1            # el servidor debe alcanzar el dev (HTTP 200)
```

Desde tu PC abre `http://100.84.195.20:3004`: te manda a una pantalla de **login** (usuario del panel, no HTTP Basic) —
entrá con `ADMIN_USER`/`ADMIN_PASS` del `.env`. Comprueba que funciona:

1. El proyecto **"ALCWARE · Remesas"** ya está creado, con sus 26 flujos (pestaña **Flujos QA**).
2. Ejecutá `A1 · Sesión: login real y persistencia` (usuario/contraseña del dev, no del panel) → debe dar 10/10.
3. En **Auditoría** audita `https://dev.alicesolutions.net/remesas/`.
4. Mirá que en el **Historial** y el **Editor de flujos** aparezcan, y que todo siga ahí tras `docker compose restart`
   (usuarios, proyecto y flujos viven en MariaDB; el historial sigue en disco — los dos en volúmenes, así que ninguno se pierde).

## 4. Sustituir la instancia actual (3003)

Solo cuando el paso 3 esté bien:

```bash
# 4.1 para la instancia vieja (según lo que averiguaste en el paso 1). Ejemplos:
docker stop <nombre-del-contenedor-viejo>          # si era un contenedor  (no lo borres aún: sirve para volver atrás)
pm2 stop <nombre>                                  # si era pm2
# 4.2 pasa el nuevo al 3003
cd ~/qa-inspector
sed -i 's/^PUERTO_PUBLICO=.*/PUERTO_PUBLICO=3003/' .env
docker compose up -d
curl -s http://localhost:3003/salud
```

**Volver atrás:** `cd ~/qa-inspector && docker compose down`, y arranca de nuevo la instancia vieja
(`docker start <nombre-del-contenedor-viejo>` / `pm2 start <nombre>`).

## 5. Actualizar más adelante

```powershell
.\empaquetar.ps1
scp ..\qa-inspector.tar.gz alice@100.84.195.20:~/
```

```bash
cd ~/qa-inspector && tar -xzf ~/qa-inspector.tar.gz     # sobrescribe el código; tu .env no se toca
docker compose up -d --build                             # reconstruye y recrea el contenedor
```

El historial **no se pierde**: vive en el volumen `qa-inspector-data`, no dentro del contenedor. (`docker restart` solo NO
recoge una imagen reconstruida; hay que recrear con `up -d --build`.)

## 6. Ver o guardar las ejecuciones, y hacer copia de la base

```bash
# copia de seguridad del historial (JSON + capturas)
docker run --rm -v qa-inspector-data:/d -v "$PWD":/b alpine tar czf /b/historial-$(date +%F).tgz -C /d .
# abrir las capturas de una ejecución (ej. la #12) en el servidor
docker cp qa-inspector:/app/data/ejecuciones/12 ./captura-12

# copia de seguridad de la base (usuarios, proyectos, flujos) — reemplazá DB_PASS por el valor real del .env
docker exec qa-inspector-db sh -c 'exec mariadb-dump -u qa_inspector -p"$MARIADB_PASSWORD" qa_inspector' > respaldo-db-$(date +%F).sql
```

## Actualizar una instancia que ya corre (sin base de datos)

Si ya tenías `qa-inspector` funcionando de un despliegue anterior (usuario y contraseña únicos por `PANEL_USER`/`PANEL_PASS`,
flujos fijos en el código): esta versión agrega MariaDB, login individual por usuario y el editor de flujos. El
**historial de ejecuciones ya guardado no se toca** — sigue en el volumen `qa-inspector-data`, en disco, tal cual.

1. **Empaquetar y subir el código nuevo** (paso 2 de arriba) y **reconstruir la imagen** (`docker build -t qa-inspector:latest .`
   o `docker compose build qa-inspector`, según si administrás por SSH o Portainer).
2. **Agregar las variables nuevas** al `.env` (o a las *Environment variables* del stack en Portainer): `DB_ROOT_PASS`,
   `DB_USER`, `DB_PASS`, `DB_NAME`, `ADMIN_USER`, `ADMIN_PASS` — ver `.env.example`. `PANEL_USER`/`PANEL_PASS`, si ya los
   tenías, quedan igual (siguen siendo una capa extra opcional, no la reemplazan).
3. **Recrear el stack completo** (`docker compose up -d` o *Update the stack* en Portainer): ahora también levanta el
   contenedor `mariadb`. La primera vez que `qa-inspector` se conecta a esa base (vacía), crea el usuario `ADMIN_USER` y
   migra los 26 flujos fijos a un proyecto "ALCWARE · Remesas" — ver [Base de datos: qué hace sola al arrancar](#base-de-datos-qué-hace-sola-al-arrancar).
4. **A partir de ahora, para entrar hace falta loguearse** con `ADMIN_USER`/`ADMIN_PASS` (además de `PANEL_USER`/`PANEL_PASS`
   si lo tenías configurado — son dos capas independientes). El usuario y contraseña que antes se usaban en el formulario
   de **Flujos QA** (los del dev, `santiago`/…) siguen siendo un campo del formulario, sin cambios: eso nunca fue el login
   del panel.
5. **Importá el historial viejo a la base** (un solo comando, seguro de correr más de una vez): la lista del panel ahora
   sale de una tabla en MariaDB, así que las ejecuciones de antes de esta actualización no van a aparecer ahí hasta que
   las indexes — los archivos y sus capturas siguen intactos en disco durante todo este proceso, esto solo agrega filas
   de índice, no toca ni borra nada:
   ```bash
   docker compose exec qa-inspector node lib/importarHistorial.js
   ```
   Las asocia al proyecto "ALCWARE · Remesas" y, cuando el nombre del flujo coincide, también al flujo correspondiente
   (para que aparezcan en el tablero "Estado de las pruebas"). Sin este paso, esas ejecuciones viejas siguen siendo
   accesibles por su link directo `/informe/<id>` (que sigue siendo público), solo que no salen en la lista.

   > ⚠️ Corré este paso **antes** de generar ejecuciones nuevas en el servidor actualizado, no después. El código ya
   > ajusta solo el contador para que una ejecución nueva no pise un archivo viejo con el mismo número (ver
   > `sincronizarContadorEjecuciones` en `server.js`) — corrobóralo mirando el log de arranque
   > (`docker compose logs qa-inspector | grep 'siguiente id'`) antes de dar por buena la actualización.

## Cosas a tener en cuenta

- **Contraseña:** sin `PANEL_USER`/`PANEL_PASS` el panel queda abierto a cualquiera que llegue al puerto y puede hacer que
  el servidor navegue a cualquier dirección. Ponla siempre. La red Tailscale ya limita el acceso, pero no lo sustituye.
- **No lo pongas detrás de Cloudflare** (como Auditorias.IA): Cloudflare corta a los ~100 s y un rastreo profundo o un flujo largo
  puede tardar más (el rastreo de 12 páginas tardó 81 s). Acceso directo por Tailscale (`http://100.84.195.20:3003`).
- **Memoria:** cada ejecución abre un Chromium de ~300-500 MB y el servidor comparte RAM con Ollama. `MAX_NAVEGADORES=2` limita
  las simultáneas (las demás esperan en cola). Si Ollama va justo, bájalo a `1`.
- **Los flujos modifican datos** del ambiente que apuntes (clientes, transacciones, anulaciones): úsalos solo contra el dev.
- **Las credenciales del login** se escriben en cada ejecución y no se guardan; las capturas guardadas pueden mostrar datos reales.
- **Chromium sin sandbox:** dentro del contenedor se ejecuta con `--no-sandbox` (`CHROMIUM_NO_SANDBOX=1`), porque el perfil seccomp
  de Docker bloquea el sandbox de usuario. El contenedor es el aislamiento; no lo uses para navegar a sitios que no controles.

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `docker compose up` falla al descargar la imagen | El servidor necesita salida a `mcr.microsoft.com`. Prueba `docker pull mcr.microsoft.com/playwright:v1.63.0-noble` |
| `chown: invalid user: 'pwuser'` al construir | La imagen base no trae ese usuario: quita la línea `USER pwuser` y el `chown` del `Dockerfile` (correrá como root) |
| `bind: address already in use` | El puerto ya lo usa la instancia vieja u otro servicio: cambia `PUERTO_PUBLICO` o para la vieja (paso 4) |
| Error de Chromium (`Target closed`, `Failed to launch`) | Comprueba que `docker-compose.yml` conserva `ipc: host` e `init: true`; mira `docker compose logs` |
| El panel pide usuario y contraseña y no entra | Son los de `.env` (`PANEL_USER`/`PANEL_PASS`); tras cambiarlos, `docker compose up -d` |
| Los análisis se quedan "ejecutando" mucho rato | Hay más ejecuciones en cola que `MAX_NAVEGADORES`; espera o sube el límite si hay RAM |
| `unhealthy` en `docker compose ps` | `docker compose logs`: normalmente el proceso no arrancó; `curl localhost:3003/salud` dentro del contenedor |
