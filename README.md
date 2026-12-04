# ALC Inspector (qa-server)

Servidor web de QA automatizado para **varias aplicaciones** (cada una es un "proyecto": su URL, su login y su propio
catálogo de flujos). Levanta un panel en el navegador, con cuentas de usuario propias, desde el que se puede
**analizar una página**, **rastrear varias páginas buscando errores**, **ejecutar flujos QA completos** (crear cliente,
vender, anular…) que se loguean, siguen los pasos, sacan una captura de cada paso y diagnostican por qué falla lo que
falla, o **auditar** seguridad/accesibilidad/rendimiento de cualquier página. Los flujos se crean y editan desde el
propio panel — no hace falta tocar código para ajustar un selector o sumar una prueba nueva.

Por debajo usa [Playwright](https://playwright.dev/) (Chromium *headless*), [Express](https://expressjs.com/) y
**MariaDB** (usuarios, proyectos y flujos; el historial de ejecuciones sigue en disco, como JSON + capturas).

---

## Índice

1. [Requisitos e instalación](#requisitos-e-instalación)
2. [Cómo arrancarlo](#cómo-arrancarlo)
3. [Cuentas, proyectos y el editor de flujos](#cuentas-proyectos-y-el-editor-de-flujos)
4. [Qué hace](#qué-hace)
5. [Los flujos QA de ALCWARE (proyecto semilla)](#los-flujos-qa) · [Estado de las pruebas (tablero)](#estado-de-las-pruebas-tablero-del-panel) · [Plan de pruebas](PLAN_DE_PRUEBAS.md)
6. [API HTTP](#api-http)
7. [Cómo se define un flujo (lenguaje de pasos)](#cómo-se-define-un-flujo-lenguaje-de-pasos)
8. [Estructura del proyecto](#estructura-del-proyecto)
9. [Limitaciones y seguridad](#limitaciones-y-seguridad) · [Despliegue en el servidor](#despliegue-en-un-servidor)
10. [Solución de problemas](#solución-de-problemas)

---

## Requisitos e instalación

- **Node.js 18 o superior.**
- **Una MariaDB accesible** (10.5+; se probó contra 11.4). En Docker la trae el propio `docker-compose.yml`; para
  correr en local sin Docker hace falta una instancia propia (ver más abajo).
- Acceso de red a las aplicaciones que se van a probar.

```bash
npm install
```

`npm install` instala las dependencias **y además descarga Chromium** (script `postinstall` →
`playwright install chromium`, unos 300 MB la primera vez). Sin ese navegador ningún análisis funciona.

Si la descarga de Chromium se saltó o falló, se puede repetir a mano:

```bash
npx playwright install chromium
```

> En Linux (servidores, contenedores) puede hacer falta además `npx playwright install-deps chromium`
> para instalar las librerías del sistema que necesita el navegador.

### Variables de entorno de la base de datos

| Variable | Por defecto | Para qué |
|---|---|---|
| `DB_HOST` | `127.0.0.1` | Host de MariaDB |
| `DB_PORT` | `3306` | Puerto |
| `DB_USER` | `root` | Usuario |
| `DB_PASS` | *(vacía)* | Contraseña |
| `DB_NAME` | `qa_inspector` | Base (tiene que existir; el servidor crea las tablas dentro, no la base) |
| `ADMIN_USER`, `ADMIN_PASS` | `admin` / `cambiar123` | Primer usuario del panel, se crea solo la primera vez |

Sin Docker, para tener una MariaDB local rápido: la versión "zip" portátil de mariadb.org no necesita instalador
(`mariadb-install-db.exe --datadir=... --password=root` y después `mariadbd.exe --datadir=...` para levantarla).

## Cómo arrancarlo

```bash
npm start
```

Abre <http://localhost:3000> — pide **iniciar sesión** (ver [siguiente sección](#cuentas-proyectos-y-el-editor-de-flujos)).
El puerto se cambia con la variable de entorno `PORT`:

```powershell
$env:PORT = 8080; npm start      # PowerShell
PORT=8080 npm start              # bash
```

Al arrancar: si falta el binario de Chromium lo avisa con el comando para instalarlo; si la base de datos no está
lista, reintenta conectar sola cada 10 s (no hace falta reiniciar el proceso) y mientras tanto el panel muestra
"la base de datos no está lista todavía".

---

## Cuentas, proyectos y el editor de flujos

**Login:** cada persona entra con su propio usuario y contraseña (tabla `usuarios` en MariaDB, ver
[lib/auth.js](lib/auth.js)) — no hay una contraseña única compartida para todo el panel. El primer usuario (`ADMIN_USER`)
se crea solo la primera vez que arranca con una base vacía. Para agregar más cuentas, por ahora es un `INSERT` directo
(no hay pantalla de alta de usuarios todavía):

```js
node -e "require('./lib/auth').crearUsuario('maria', 'María Pérez', 'una-contraseña-larga').then(()=>process.exit())"
```

(hay que correrlo con las variables `DB_*` del entorno donde vive la base). La sesión dura 14 días, con cookie httpOnly.

**Proyectos:** cada aplicación a probar es un proyecto, con su nombre, su URL base y su URL de login. Arriba del panel
hay un selector de proyecto + un botón **"+ nuevo proyecto"**. Al cambiar de proyecto, todo lo demás (flujos, tablero,
historial, editor) se recarga para ese proyecto — son completamente independientes entre sí.

**Usuario de prueba por proyecto:** en **Flujos QA**, debajo del usuario/contraseña de la app, el botón **"💾 guardar en
el proyecto"** los deja guardados (columnas `login_usuario` y `login_password_cifrada`, migración 003). Al elegir el
proyecto, el usuario se rellena solo en todos los formularios y la contraseña se deja **vacía**: el servidor usa la
guardada cuando llega vacía con ese mismo usuario (flujos, generador IA, análisis, rastreo y auditoría). La contraseña se
guarda cifrada con AES-256-GCM ([lib/cifrado.js](lib/cifrado.js)) y **ninguna respuesta de la API la devuelve**. La clave
de cifrado sale de `CLAVE_CIFRADO` o, si no está definida, de `DB_PASS`: si cambia, hay que volver a guardar las
contraseñas. "olvidar" las borra del proyecto.

Dos ajustes **avanzados** por proyecto (`iframe_contenido` y `selectores_login`, columnas de `proyectos`) no están
todavía en el formulario del panel — se ponen con `PUT /api/proyectos/:id`, solo hacen falta si la app tiene una
pantalla rara:

- **`iframeContenido`** (texto): si una pantalla de la app envuelve TODO su contenido en un `<iframe>` con nombre fijo
  (como "Cambios" en ALCWARE), los pasos de los flujos de ese proyecto van a buscar los elementos ahí en vez de en la
  página. Antes esto era una constante fija en el código que aplicaba a cualquier proyecto; ahora es un dato del
  proyecto — la mayoría de las apps no lo necesita (queda en `null`, y los pasos trabajan sobre la página normal).
- **`selectoresLogin`** (objeto `{ usuario: [...], password: [...], submit: [...] }`, cada clave opcional): si la
  pantalla de login del proyecto no usa ninguno de los selectores genéricos (ver
  [Cómo detecta el login](#cómo-detecta-el-login)), se puede dar una lista propia por proyecto en vez de tocar
  [lib/motor.js](lib/motor.js) (que afectaría a todos los proyectos a la vez).

```bash
curl -b cookies.txt -X PUT http://localhost:3000/api/proyectos/2 \
  -H "Content-Type: application/json" \
  -d '{"iframeContenido":"mi-iframe-de-contenido","selectoresLogin":{"usuario":["#correo"]}}'
```

**Editor de flujos:** en el panel, pestaña **Flujos QA**, hay un bloque **"Editor de flujos"** con la lista de flujos del
proyecto elegido. Al hacer clic en uno se carga en el formulario para editarlo; "+ nuevo flujo" limpia el formulario
para crear uno. Los campos: nombre, descripción, si **modifica datos**, si **falla esperada** (para una función que
todavía no existe en la app — ver el tablero), un **hallazgo** opcional (texto libre, se ve en el tablero cuando el
flujo falla) y los **pasos**, en un textarea de JSON (mismo [lenguaje de pasos](#cómo-se-define-un-flujo-lenguaje-de-pasos)
de siempre). El botón "guardar flujo" valida el JSON antes de mandarlo; "eliminar" es un borrado lógico — las
ejecuciones ya guardadas de ese flujo no se tocan, solo deja de listarse y de poder ejecutarse.

**Generar un flujo con IA:** en el mismo editor, el bloque **"Generar un flujo con IA"** escribe los pasos a partir de
una descripción en lenguaje natural ("dar de alta un cliente y comprobar que aparece en el listado") y, opcionalmente,
la ruta de la pantalla. Usa el usuario/contraseña del formulario **Flujos QA** para entrar a la app y
([lib/generadorFlujos.js](lib/generadorFlujos.js)):

1. abre la pantalla con Playwright y lee sus campos, botones, enlaces y tablas **reales** (también dentro de iframes);
2. abre sin guardar nada los botones que parecen abrir un formulario ("Nuevo", "Añadir", "Editar"…) y lee sus campos;
3. le manda ese mapa a la IA junto con el lenguaje de pasos y 2 flujos del proyecto como ejemplo de estilo;
4. valida la respuesta: descarta acciones que no existen y **avisa** de cada selector que no apareció en la pantalla.

El resultado se carga en el formulario de abajo **sin guardarse**: se revisa, se ajusta si hace falta y se guarda con
"guardar flujo". La IA es cualquier servidor compatible con la API de OpenAI (`/v1/chat/completions`); en el servidor,
el llama.cpp de Auditorias.IA (`Qwen3.8-27B`) por la red `red_servidor`. Variables: `IA_URL`, `IA_MODELO` (el `id`
que devuelve `GET /v1/models`), `IA_API_KEY` e `IA_TIMEOUT_MS` (300000 por defecto). Sin `IA_URL`, el botón responde con un error claro y el resto del panel funciona igual.

**Corregir con IA:** cuando un flujo falla, el botón **"🔧 corregir con IA"** (en el resultado de la ejecución y en el
editor) le pasa a la IA el flujo, el resultado de cada paso y el **mapa de la pantalla en el momento del fallo** (que el
motor guarda en `pasos[].pantallaAlFallar`). La IA decide si el flujo está mal escrito (y carga los pasos corregidos en
el editor) o si es un **bug de la app** (y rellena el "hallazgo" para marcarlo como falla esperada). Nada se guarda
hasta pulsar "guardar flujo".

**Grupos y limpieza:** cada flujo tiene un **grupo** (la pantalla o área: "Clientes", "Expedientes"…) que ordena el
editor, el tablero (con filtro por grupo) y "ejecutar varios" (con una casilla por grupo para lanzar todos sus flujos).
Un flujo marcado como **limpieza** borra los datos de prueba `QA_` con la acción `clickTodos`: no se marca por defecto y
siempre corre al final.

**Ejecución programada y avisos** ([lib/programador.js](lib/programador.js)): en el panel "Ejecución programada" de cada
proyecto se elige la hora (zona `ZONA_HORARIA`, Europe/Madrid por defecto), si solo corren los flujos de solo lectura,
si al final se limpia, y un **webhook** (Teams, Slack, Google Chat). Cada día a esa hora corre los flujos con el usuario
guardado en el proyecto y avisa si hay **fallos nuevos** (antes pasaban o no se habían corrido), **arreglados** o un
error; los links a los informes usan `URL_PUBLICA`. "▶ ejecutar ahora" lanza la misma corrida al momento y avisa siempre.

**Usuarios del panel:** los administradores tienen el botón **"usuarios"** arriba: alta, rol (editor/admin),
desactivar (cierra sus sesiones) y contraseña nueva. Nunca deja el panel sin ningún admin activo. Cualquiera puede
cambiar su propia contraseña con **"mi contraseña"**.

> El catálogo original de 26 flujos de la casa de cambio (ALCWARE · Remesas) se migra **solo, una vez**, la primera vez
> que el servidor se conecta a una base vacía (ver [lib/semilla.js](lib/semilla.js)). [lib/flujos.js](lib/flujos.js)
> queda desde ese momento solo como semilla/referencia — el catálogo que se usa en runtime vive en la tabla `flujos`.

## Qué hace

El panel tiene cuatro modos (pestañas *Simple*, *Rastreo*, *Flujos QA* y *Auditoría*) y un **historial** de las últimas
ejecuciones, todo dentro del proyecto elegido arriba. Al cambiar de proyecto, las URLs de los formularios se
autocompletan con la URL base / URL de login de ese proyecto.

### 1. Análisis simple

Abre **una** URL (con login opcional) y devuelve:

- título de la página y URL final (tras redirecciones),
- todos los `input`, `select` y `textarea` (id, name, tipo),
- los `<form>` (id, action, method),
- los botones (`button`, `a.btn`, `input[type=submit]`),
- los links (texto + URL, ignorando `#`, `javascript:`, `mailto:` y `tel:`),
- una captura de pantalla,
- el log de lo que pasó durante el login.

### 2. Rastreo profundo

Recorre varias páginas a partir de una URL inicial (con login opcional) y reúne, **por página**:

- todo lo del análisis simple,
- **errores de consola** (`console.error`),
- **excepciones JavaScript** no capturadas,
- **requests fallidos** (error de red),
- **respuestas HTTP 4xx/5xx**,
- **modales**: detecta los disparadores (`onclick*="modal"`, `data-toggle="modal"`, `data-bs-toggle="modal"`),
  los abre **sin enviar ningún formulario**, lee los campos del iframe que aparece y los cierra con `Escape`.
  Salta los disparadores cuyo texto suena destructivo (`eliminar`, `borrar`, `delete`, `desactivar`, `anular`,
  `cancelar suscrip…`). Máximo 5 modales por página.

Además, al terminar hace una pasada de **links rotos**: pide con `GET` hasta 80 links únicos vistos durante el rastreo y
marca los que responden ≥ 400 o no responden.

Parámetros:

| Parámetro | Rango / valor por defecto | Qué hace |
|---|---|---|
| Profundidad | 0–3 (por defecto 1) | 0 = solo la página inicial; 1 = además los links que salen de ella; etc. |
| Máx. páginas | 1–20 (por defecto 8) | Tope de páginas visitadas |
| Limitar a la misma ruta | activado | Solo sigue links del mismo origen **y** del mismo primer segmento de ruta (ej. `/remesas`). Sin marcar, sigue cualquier link del mismo origen |

### 3. Auditoría (sirve para cualquier aplicación web)

Revisa **una página** sin flujos ni selectores propios de la app (con login opcional) y devuelve una lista de **hallazgos**
con severidad (alta / media / baja) y sugerencia. Solo lee la página: no envía formularios ni modifica nada.

| Área | Qué revisa |
|---|---|
| **Seguridad** | HTTPS; cabeceras (`Content-Security-Policy`, anti-clickjacking, `X-Content-Type-Options`, `Referrer-Policy`, HSTS, `Permissions-Policy`); versión del servidor expuesta; cookies sin `HttpOnly`/`Secure`/`SameSite` (las de sesión se marcan como altas); contenido mixto; formularios que envían por HTTP; enlaces `target="_blank"` sin `noopener` |
| **Accesibilidad** | [axe-core](https://github.com/dequelabs/axe-core) (WCAG) sobre la página **y sus iframes**, con los textos en español: contraste, textos alternativos, etiquetas de formulario, encabezados, etc. |
| **Rendimiento** | Tiempo hasta el primer byte, DOM listo y carga completa; número y peso de los recursos; los más lentos y los más pesados; tamaño del DOM |
| **Calidad** | Excepciones JS, errores de consola, respuestas 4xx/5xx, peticiones fallidas, imágenes rotas, `<title>` y `<meta viewport>` |

El resultado tiene pestañas (Resumen, Hallazgos, Seguridad, Accesibilidad, Rendimiento, Screenshot, JSON) y, como el resto, se
guarda en disco, se puede descargar como informe HTML y compartir por link. Las cabeceras se leen de la respuesta de la página
auditada; la accesibilidad depende de lo que axe pueda ver en ese momento (contenido cargado por AJAX incluido, tras 1,5 s de margen).

### 4. Flujos QA

Ejecutan una secuencia de pasos que simula a un usuario real. Requieren login (URL, usuario y contraseña). Para cada flujo:

1. Se loguea y **verifica** que la sesión se creó (espera 3 s y comprueba que el formulario de login ya no está). Si no
   entró, el flujo **se aborta** y el informe lo dice (`abortadoEnLogin`), en vez de fallar en cascada.
2. Genera **datos de prueba únicos** por corrida (`nombre = QA_<timestamp>`, `email = qa_<timestamp>@test.com`) para no chocar entre ejecuciones.
3. Ejecuta los pasos uno a uno. **Tras cada paso guarda una captura de pantalla.**
4. Si un paso obligatorio falla, **el flujo se detiene** ahí; los pasos marcados `opcional: true` registran el error pero el flujo sigue.
5. Cada fallo trae un **diagnóstico** que intenta distinguir entre:
   - selector desactualizado o placeholder (busca el selector en **todos** los frames y por id/name parecido, por si el id tiene un sufijo dinámico),
   - elemento existente pero no interactuable (oculto, deshabilitado, tapado),
   - resultado esperado que no aparece (posible bug real de la aplicación),
   - valor guardado que no coincide (posible fallo de persistencia).
6. Los diálogos nativos del navegador se manejan solos y **quedan registrados en el log**: los `confirm()` se **aceptan**
   (si el paso está en el flujo es porque se quiere probar esa acción, p. ej. "Anular") y los `alert()` se descartan.

### Resultados e informes

Cada ejecución se muestra en pestañas (resumen, pasos/páginas, errores, links rotos, JSON crudo) con una **galería de capturas**
navegable. Desde cada resultado se puede:

- **⧉ copiar JSON** completo,
- **⬇ descargar informe (HTML)**: un único archivo autocontenido (capturas embebidas en base64) para adjuntar a un ticket o mandar por correo,
- **🔗 copiar link público**: `/informe/<id>`, una página de **solo lectura** que muestra ese informe sin exponer el formulario de análisis.

### Estado de las pruebas (tablero del panel)

Debajo del resultado, el panel muestra el **tablero "Estado de las pruebas"**: los 26 flujos del catálogo, cada uno con el
resultado de su **última ejecución guardada** (pasos, fecha y hora). Se actualiza solo tras cada ejecución y al recargar la
página. **Pulsa una fila** para abrir el informe de esa ejecución con sus capturas.

| Icono | Significa |
|---|---|
| ✔ verde | El flujo pasó completo |
| ✘ rojo | Falló (o el login falló). Si el flujo tiene un `hallazgo`, se muestra en ámbar debajo |
| ⚠ ámbar | Falló **como se esperaba**: la función que prueba aún no existe (`fallaEsperada: true` en [lib/flujos.js](lib/flujos.js)) |
| – gris | Todavía no se ha ejecutado |

Dos propiedades opcionales de cada flujo en [lib/flujos.js](lib/flujos.js) alimentan el tablero: `fallaEsperada: true` y
`hallazgo: 'texto'` (una nota sobre lo que la prueba encontró en la app; bórrala cuando se corrija). Los datos salen de
`GET /api/estado`.

El historial de la izquierda lista cada ejecución con borde verde (pasó) o rojo (falló) y su número (`#21`).

### Ejecutar varios flujos seguidos

En el modo **Flujos QA**, debajo del botón de un solo flujo, el bloque **"Ejecutar varios seguidos"** lista todos los flujos con
una casilla cada uno:

- Atajos: **solo lectura** (los que no crean, editan ni anulan nada; son los que vienen marcados por defecto), **todos** y **ninguno**.
- Los flujos que **modifican datos** llevan la etiqueta ámbar *modifica datos*. Si el grupo elegido incluye alguno, el panel pide
  confirmación antes de empezar.
- Usa el login que hayas escrito arriba. Se ejecutan **uno tras otro** y el panel **"Ejecución en serie"** muestra el avance en
  vivo (✔ pasa · ✘ falla · ⚠ falla como se esperaba). Pulsa una fila terminada para abrir su informe.
- **■ detener** para la serie al terminar el flujo en curso. Si el login falla, la serie se corta sola (el resto fallaría igual).
- Cada flujo se guarda en el historial al terminar y el tablero "Estado de las pruebas" se actualiza sobre la marcha.

Es el navegador quien va lanzando los flujos de uno en uno (con `POST /api/flujo`): **si cierras la pestaña, la serie se
detiene**. Un flujo nuevo cuenta como "modifica datos" hasta que se añada a la lista `SOLO_LECTURA` al final de
[lib/flujos.js](lib/flujos.js) (más seguro por defecto). Los 9 de solo lectura tardan unos 100 s en total.

### Las ejecuciones se guardan en disco

Cada análisis, rastreo y flujo se guarda en `data/ejecuciones/` y **sobrevive a los reinicios** (los links públicos
`/informe/<id>` siguen funcionando):

```
data/ejecuciones/
  7.json          resultado completo, sin capturas (unos 2 KB)
  7/paso-1.png    cada captura como PNG aparte (también captura.png y pagina-N.png)
```

- El panel lista las **últimas 50**; `GET /api/historial?limite=200` (máx. 500) muestra más. **Todas siguen en disco.**
- Los PNG se pueden abrir directamente para revisar una prueba sin levantar el panel.
- No se guardan las credenciales: ni el usuario ni la contraseña forman parte del resultado.
- Variables de entorno: `DATA_DIR` cambia la carpeta y `MAX_EJECUCIONES=200` borra las más antiguas al pasar de ese
  número (por defecto **no** borra nada; la carpeta crece unos 1–3 MB por flujo).
- Si el disco falla, la ejecución igual se devuelve en pantalla y solo se avisa por consola.

---

## Los flujos QA

Hay **26 flujos**, repartidos en dos proyectos (ver [Cuentas, proyectos y el editor de flujos](#cuentas-proyectos-y-el-editor-de-flujos)):

- **"ALCWARE · Remesas"** (19 flujos): las pruebas del *negocio* de la casa de cambio — crear cliente, vender, anular,
  validaciones propias de sus formularios, etc. (Parte B del plan de pruebas).
- **"Plantillas · Pruebas comunes"** (7 flujos): patrones de QA genéricos que sirven para **cualquier** proyecto —
  sesión, doble clic, búsqueda, paginación, exportar (Parte A). No es una app real (su URL es un *placeholder*): para
  usarlos en otro proyecto, se copia el flujo a ese proyecto desde el editor y se ajustan sus selectores al HTML real
  de esa app (los que tienen hoy son los de ALCWARE, de donde se migraron).

Esta separación la hace sola, una vez, [lib/semilla.js](lib/semilla.js) (función `reorganizarComunes`, idempotente).

Qué partes del plan de pruebas están automatizadas y cuáles no (con el motivo) está en
[PLAN_DE_PRUEBAS.md](PLAN_DE_PRUEBAS.md).

> ⚠️ **Los flujos operan sobre datos reales del entorno al que apuntes.** Crean clientes, registran transacciones y anulan
> operaciones. Úsalos **solo contra el entorno de desarrollo/pruebas**, nunca contra producción.

### ALCWARE · Remesas

| Flujo (`id`) | Pasos | Qué prueba | Estado |
|---|---:|---|---|
| `alta_cliente` | 9 | Crea un cliente nuevo y verifica que su dashboard se abre con el nombre correcto | Selectores validados |
| `editar_cliente` | 8 | Edita el apellido del primer cliente y verifica que el cambio quedó guardado | Parcial: el selector del apellido es placeholder |
| `venta` | 18 | Registra una operación de cambio de moneda en el formulario "Registrar cambio" (busca cliente, elige servicio y cuentas, precio 1, cantidad 1) y la envía | Selectores confirmados. Pendiente: confirmar que la búsqueda `a` devuelve algún cliente en dev, y cuál es la señal visual real de éxito (el assert final es *best-effort*, revisar la captura) |
| `anular` | 6 | **Anula la primera transacción sin saldar** (ícono "Anular" + `confirm()` aceptado) y busca la tarjeta "Anulada" | Selectores confirmados; el assert final es *best-effort* |
| `validaciones_datos` | 8 | Intenta guardar un cliente con email inválido y verifica que el sistema lo rechace | Placeholder: falta el texto exacto del mensaje de validación |
| `historial_transacciones` | 4 | Comprueba que "Cambios" lista tarjetas de transacciones sin saldar (obligatorio) y saldadas (opcional: puede estar vacío) | Selectores confirmados |
| `tc_del_dia` | 5 | Busca el bloque "Ganancia OTC / TC del Día" en el detalle de una transacción | **Falla a propósito**: esa funcionalidad aún no existe. Detectará el día que se implemente |
| `comision_empleado` | 5 | Busca el bloque de "Comisión" en el detalle de una transacción | **Falla a propósito**: funcionalidad no implementada |
| `costos_manuales` | 5 | Busca el bloque "Costos manuales" en el detalle de una transacción | **Falla a propósito**: funcionalidad no implementada |
| `precision_numerica` | 10 | Rellena Precio `1.234567891` × Cantidad `50000` y comprueba que el Total ≈ `61728.39` (busca corrupción de decimales). **No envía** el formulario | Selectores confirmados |
| `historial_mezclado` | 6 | Comprueba que la sección "Pagos realizados" del detalle tiene movimientos; el chequeo de costos es opcional y hoy falla | Parcial: depende de que exista el bloque de costos |
| `multi_moneda` | 16 | Igual que `venta` pero eligiendo el **segundo** servicio del combo, para detectar lógica atada a un solo par de monedas | Igual que `venta` |
| `cliente_ficha_completa` | 30 | Crea un cliente con 7 datos, lo encuentra en el listado y comprueba en "Editar información" que cada dato coincide | ✅ 30/30 |
| `editar_cliente_persistencia` | 31 | Cambia teléfono y dirección, refresca y comprueba que persisten y que se ven en el listado | ✅ 31/31 |
| `validaciones_cliente_vacio` | 7 | Guardar un cliente sin ningún dato no debe crearlo | ✅ 7/7 |
| `documento_duplicado` | 19 | Dos clientes con el mismo número de identificación: el segundo debe rechazarse | ❌ la app lo acepta |
| `validaciones_transaccion_vacia` | 12 | Enviar "Registrar cambio" vacío debe avisar y no crear nada; el campo Cantidad no debe aceptar letras | ❌ no avisa y acepta `abc` |
| `validaciones_monto_cero` | 17 | Una operación válida con Cantidad 0 debe rechazarse | ❌ la registra |
| `validaciones_monto_negativo` | 18 | Una operación válida con Cantidad -5 debe rechazarse | ❌ la registra como +5.00 |

### Plantillas · Pruebas comunes (sirven de base para cualquier proyecto)

| Flujo (`id`) | Pasos | Plan | Qué prueba | Estado |
|---|---:|---|---|---|
| `sesion_login` | 10 | A1 | Arranca sin sesión. Login válido → el formulario desaparece; refresca y navega a Clientes y Cambios → la sesión se mantiene. Cierra sesión y prueba una contraseña incorrecta (la real + un sufijo) → el formulario debe seguir visible con un error | Corrido en el dev real: **pasa 10/10** |
| `doble_click_guardar` | 13 | A3 | Alta de cliente con **doble clic** en Guardar; el nombre debe aparecer **una sola vez** en el listado | Corrido en el dev real: **pasa 13/13** (el doble clic no duplica el cliente) |
| `doble_click_anular` | 7 | A3 | Doble clic en "Anular"; el número de tarjetas "Anulada" debe subir exactamente en 1 | Corrido en el dev real: **pasa 7/7** (una sola anulación). **Anula una transacción real** |
| `sesion_expirada` | 15 | A4 | Rellena un alta, borra las cookies (sesión expirada) y guarda: la app debe pedir login; tras volver a loguearse, **no** debe existir un cliente "fantasma" | Corrido en el dev real: **detecta un fallo en silencio** (con la sesión caída, Guardar no pide login ni avisa; no se guarda nada) |
| `busqueda_clientes` | 27 | A6 | Crea un cliente y lo busca por nombre, email, documento y texto parcial (ni de más ni de menos); un texto inexistente muestra "sin resultados" | ✅ 27/27 |
| `paginacion_clientes` | 15 | A6 | 10 filas por defecto; 25 y 50 por página devuelven exactamente esa cantidad; la página 2 trae otros registros | ✅ 15/15 |
| `exportar_clientes` | 7 | A7 | Exporta CSV y Excel con un filtro aplicado: el Excel se descarga; el CSV debe tener los mismos registros y columnas que la pantalla y celdas sin código | ❌ el CSV trae la cabecera `uFEFFNombre` y la columna Acciones con JavaScript |

Estos flujos **crean datos de prueba** en el ambiente (clientes `QA_…`, y transacciones si la app no las rechaza).

Además de correrlos contra el dev real, se comprobó en una réplica local que cada flujo **pasa** con una app sana y **falla**
con bugs inyectados a propósito (login que acepta cualquier clave, doble envío sin protección, API que guarda sin sesión).
Los 26 flujos se han corrido ya contra el dev real. El detalle de la última
corrida (incluidos los hallazgos) está en [PLAN_DE_PRUEBAS.md](PLAN_DE_PRUEBAS.md#última-corrida-contra-el-dev-real).

Cómo interpretar un resultado: un flujo "completo" significa que **todos** sus pasos pasaron. Que `tc_del_dia`,
`comision_empleado`, `costos_manuales` (y el paso opcional de `historial_mezclado`) fallen hoy es **lo esperado**.

Los datos de configuración de cada flujo (descripción larga, qué está confirmado y qué no) están en [lib/flujos.js](lib/flujos.js).

---

## API HTTP

Todas las respuestas son JSON. Los errores de validación devuelven `400` con `{ ok: false, error }`; los errores de
ejecución (timeout, navegador, etc.) devuelven `200` con `{ ok: false, error, log }`. **Toda la API pide sesión**
(cookie de login), con dos excepciones a propósito: `POST /api/login` (es la que la crea) y `GET /api/historial/:id`
(el link público de un informe — así fue siempre, se mantiene).

| Método y ruta | Cuerpo | Qué hace |
|---|---|---|
| `POST /api/login` | `{ usuario, password }` | Inicia sesión (pone la cookie). `401` si las credenciales no son válidas |
| `POST /api/logout` | — | Cierra la sesión |
| `GET /api/yo` | — | `{ usuario: { id, usuario, nombre, rol } }`, o `401` sin sesión |
| `GET /api/proyectos` | — | Lista de proyectos |
| `POST /api/proyectos` | `{ nombre, urlBase, loginUrl? }` | Crea un proyecto |
| `PUT /api/proyectos/:pid` | `{ nombre?, urlBase?, loginUrl?, iframeContenido?, selectoresLogin? }` | Edita un proyecto |
| `GET /api/proyectos/:pid/flujos` | — | Flujos del proyecto: `[{ id, nombre, descripcion, pasos, modificaDatos, fallaEsperada, autenticacion, hallazgo }]` |
| `POST /api/proyectos/:pid/flujos` | `{ nombre, descripcion?, pasos, modificaDatos?, fallaEsperada?, hallazgo? }` | Crea un flujo |
| `PUT /api/proyectos/:pid/flujos/:fid` | igual, todo opcional | Edita un flujo |
| `DELETE /api/proyectos/:pid/flujos/:fid` | — | Borra un flujo (lógico: sus ejecuciones pasadas no se tocan) |
| `POST /api/proyectos/:pid/flujos/:fid/ejecutar` | `{ loginUrl?, user, password }` | Ejecuta un flujo QA (`loginUrl` opcional: si falta, usa la del proyecto) |
| `GET /api/proyectos/:pid/estado` | — | Tablero: cada flujo activo con su última ejecución |
| `POST /api/analizar` | `{ url, loginUrl?, user?, password?, proyectoId? }` | Análisis simple |
| `POST /api/rastrear` | `{ url, loginUrl?, user?, password?, profundidad?, maxPaginas?, restringirRuta?, proyectoId? }` | Rastreo profundo |
| `POST /api/auditar` | `{ url, loginUrl?, user?, password?, proyectoId? }` | Auditoría: `resumen`, `hallazgos[]`, `seguridad`, `accesibilidad`, `rendimiento` |
| `GET /api/historial` | `?proyecto=ID&limite=N` (50 por defecto, máx. 500) | Resumen de las últimas ejecuciones (lee un índice en MariaDB, no el disco) |
| `GET /api/historial/:id` | — | **Pública.** Resultado completo de una ejecución, con capturas, leído de disco (`404` si no existe) |
| `GET /` | — | Panel web (redirige a `/login.html` sin sesión) |
| `GET /informe/:id` | — | Página pública de solo lectura de un informe |
| `GET /salud` | — | `{"ok":true}`, sin autenticación (para Docker/monitores) |

Ejemplo:

```bash
curl -c cookies.txt -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" -d '{"usuario":"admin","password":"CLAVE_DEL_PANEL"}'

curl -b cookies.txt -X POST http://localhost:3000/api/proyectos/1/flujos/5/ejecutar \
  -H "Content-Type: application/json" \
  -d '{"user":"USUARIO_DEL_DEV","password":"CLAVE_DEL_DEV"}'
```

Forma del resultado de un flujo (resumida):

```jsonc
{
  "ok": true, "tipo": "flujo", "id": 53, "timestamp": "…",
  "flujoId": 1, "flujoNombre": "Alta de cliente", "proyectoId": 1,
  "autenticacion": { "ok": true, "motivo": "sesión verificada: …" },
  "datosDePrueba": { "timestamp": 1700000000000, "nombre": "QA_1700000000000", "email": "qa_…@test.com" },
  "pasos": [
    { "numero": 1, "accion": "goto", "descripcion": "…", "ok": true, "screenshot": "<base64 png>" },
    { "numero": 2, "accion": "click", "ok": false, "error": "…", "diagnostico": "…", "screenshot": "…" }
  ],
  "resumen": { "totalPasos": 9, "pasosOk": 1, "pasosFallidos": 1, "abortadoEnLogin": false, "completo": false },
  "log": ["Login intentado. URL tras login: …"]
}
```

### Cómo detecta el login

El motor busca, en este orden, el primer elemento que exista:

- **Usuario:** `#user`, `#username`, `input[name="user"]`, `input[name="username"]`
- **Contraseña:** `#password`, `input[name="password"]`
- **Botón:** `button.btn-submit`, `button[onclick*="login" i]`, `button[type="submit"]`, `input[type="submit"]`

Si la página de login de un proyecto puntual usa otros selectores, no hace falta tocar código: se le da un override
con `PUT /api/proyectos/:id` (`selectoresLogin`, ver [más arriba](#cuentas-proyectos-y-el-editor-de-flujos)). Cambiar
las constantes de [lib/motor.js](lib/motor.js) solo tiene sentido para ajustar los valores **genéricos**, que se
usan cuando un proyecto no tiene su propio override.

---

## Cómo se define un flujo (lenguaje de pasos)

Un flujo es un objeto con `nombre`, `descripcion` y una lista `pasos`. Cada paso tiene una `accion`, una `descripcion` (es lo
que se ve en el informe) y, opcionalmente, `opcional: true` para que su fallo no detenga el flujo.

| Acción | Parámetros | Qué hace |
|---|---|---|
| `goto` | `ruta` | Navega a `ruta` **relativa a la URL de login** (por eso la URL de login debe ser la base de la app, con `/` final, ej. `…/remesas/`) |
| `click` | `selector` | Clic en la página principal. Si aparece un iframe nuevo, pasa a ser el "frame actual" |
| `fillFrame` | `selector` o `campo`, `valor`, `escribir?` | Rellena un campo en el frame actual (o la página). Con `escribir: true` teclea carácter a carácter (necesario si la app reacciona a `keyup`, p. ej. buscadores con AJAX) |
| `clickFrame` | `selector` o `campo` | Clic dentro del frame actual (o la página) |
| `selectFrame` | `selector` o `campo`, y `valor` \| `etiqueta` \| `indice` | Elige una opción de un `<select>` |
| `esperar` | `ms` (1000 por defecto) | Pausa fija |
| `esperarFrame` | `patron` (regex sobre la URL), `timeout?` (10000) | Espera a que aparezca un iframe cuya URL coincida y lo fija como frame actual |
| `assert` | `selector` o `campo`, `contiene?` | Comprueba que el elemento existe (y opcionalmente que su texto contiene algo) en la página principal |
| `assertFrame` | `contiene` | Comprueba que el `<body>` del frame actual contiene un texto |
| `assertValorFrame` | `selector`, `contiene` | Comprueba el `value` de un input del frame actual |
| `dobleClickFrame` | `selector` o `campo` | Doble clic rápido en el frame actual (o la página): para probar doble envío |
| `recargar` | — | Refresca la página (F5) |
| `cerrarSesion` | — | Borra cookies y storage del navegador: simula que la sesión expiró o se cerró desde otra pestaña |
| `login` | `credenciales` (`'validas'` \| `'invalidas'`), `esperar` (`'sesion'` \| `'rechazo'`) | Se loguea **como paso** del flujo. Con `'invalidas'` usa la contraseña real + un sufijo. Con `esperar: 'rechazo'` pasa solo si la sesión **no** se creó (y avisa en `nota` si no ve ningún texto de error) |
| `assertLoginVisible` | `visible` (`true` por defecto; `false` = "no debe haber login") | Busca un formulario de login (usuario + contraseña visibles) en la página **y en todos los iframes** |
| `contar` | `selector`, `variable` | Guarda en `{{variable}}` cuántos elementos coinciden ahora |
| `assertContar` | `selector`, `cantidad`, `delta?` **o** `minimo` | Exige un número exacto de elementos (`cantidad` puede ser `'{{variable}}'` de un `contar` previo, y `delta` se le suma), o al menos `minimo` |
| `guardarTexto` / `assertTexto` | `selector`, `variable` (+ `esperar: 'igual'\|'distinto'` en `assertTexto`) | Guarda el texto de un elemento y más tarde comprueba si cambió. Sirve para saber si una acción **creó algo** (ej. la primera tarjeta de un listado) |
| `assertDialogo` | `contiene?`, `ninguno?` | Comprueba los `alert()`/`confirm()` que apareció desde el último `assertDialogo`. Los diálogos de cada paso también quedan como evidencia en el informe |
| `assertSinFrame` | `patron` (regex) | Exige que **no** exista ninguna página ni iframe con esa URL (ej. que un guardado inválido no avance al dashboard) |
| `clickTodos` | `selector`, `max?` (50), `esperaMs?`, `minimo?` | Pulsa de uno en uno **todos** los elementos que coinciden (acepta los `confirm()`), p. ej. el "borrar" de cada fila `QA_` en un flujo de limpieza. Se corta con error si un clic no tiene efecto |
| `exportar` | `selector`, `extension?`, `contiene?`, `filasTabla?`, `cabecerasTabla?`, `sinCodigo?` | Pulsa un botón de exportar y verifica la descarga: no vacía, extensión, texto, mismos registros y columnas que la tabla de pantalla (con un parser CSV real) y celdas sin código/HTML. Informa **todos** los problemas de una vez |

Otras opciones: `assertValorFrame` acepta `noContiene` y `normalizarNumero`; `assert` acepta `adjunto: true`; `{{prefijo}}` es el nombre sin sus 4 últimos dígitos (para probar búsquedas parciales).

Detalles útiles:

- **Variables:** en cualquier texto se puede usar `{{nombre}}`, `{{email}}` y `{{timestamp}}` (datos únicos de la corrida).
- **`campo` en vez de `selector`:** ubica el elemento por un nombre lógico probando en cascada `#id`, `[name]`, `[data-testid]`,
  `[data-test]`, id/name que *empiecen* por ese nombre (ids dinámicos), `placeholder`, `aria-label` y, por último, un `<label>` cuyo
  texto lo contenga. Útil cuando aún no se conoce el selector exacto.
- **Timeouts:** 8 s por acción, 20 s para las navegaciones.
- **`goto` y `recargar` olvidan el iframe actual**: tras navegar la página principal, los pasos `...Frame` vuelven a apuntar a la página.
- **`autenticacion: 'propia'`** (propiedad del flujo, junto a `nombre`): el servidor **no** hace el login previo y el flujo arranca sin
  sesión, para poder probar el login en sí (ver `sesion_login`). Sin esta propiedad, el flujo arranca ya logueado.

## Cómo añadir o modificar un flujo

Desde el panel: pestaña **Flujos QA → Editor de flujos** (ver [Cuentas, proyectos y el editor de flujos](#cuentas-proyectos-y-el-editor-de-flujos)).
No hace falta reiniciar el servidor ni tocar código — el flujo queda disponible al instante en el desplegable, en la
lista de "ejecutar varios seguidos" y en el tablero.

Para una **acción de paso nueva** (que ninguno de los flujos existentes ya cubre), sí hay que tocar código: añadir un
`case` en `ejecutarFlujo` de [lib/motor.js](lib/motor.js).

---

## Despliegue en un servidor

La guía completa (Docker, puerto 3003, actualizar y volver atrás) está en **[DEPLOY.md](DEPLOY.md)**. Resumen de lo que trae
el proyecto para eso: `Dockerfile`, `docker-compose.yml`, `.env.example` y `empaquetar.ps1`.

Variables de entorno que entiende el servidor:

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto en el que escucha |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | — | Conexión a MariaDB (obligatoria) |
| `ADMIN_USER`, `ADMIN_PASS` | `admin` / `cambiar123` | Primer usuario del panel, se crea solo la primera vez |
| `PANEL_USER`, `PANEL_PASS` | *(vacías)* | Capa **extra** opcional: si están las dos, todo el panel y la API piden además usuario y contraseña por HTTP Basic, antes de llegar siquiera al login del panel; `/salud` queda abierto |
| `MAX_NAVEGADORES` | `2` | Ejecuciones simultáneas (cada una abre un Chromium de ~300-500 MB); las demás esperan en cola |
| `CHROMIUM_NO_SANDBOX` | *(vacía)* | `1` ejecuta Chromium sin sandbox: necesario dentro de Docker (el `Dockerfile` ya lo activa) |
| `DATA_DIR` | `data/ejecuciones` | Carpeta del historial guardado en disco |
| `MAX_EJECUCIONES` | `0` | Cuántas ejecuciones conservar (0 = todas) |

`GET /salud` devuelve `{"ok":true}` y sirve para el `HEALTHCHECK` de Docker y monitores.

## Estructura del proyecto

```
server.js          Punto de entrada: Express, conexión a MariaDB, /salud, archivos estáticos, aviso si falta Chromium
Dockerfile, docker-compose.yml, docker-compose.portainer.yml, .env.example, empaquetar.ps1, DEPLOY.md   despliegue
lib/
  db.js            Conexión a MariaDB (pool) y migraciones (lib/migraciones/*.sql)
  migraciones/     Esquema SQL, se aplica solo al arrancar (001_init.sql: usuarios, proyectos, flujos, sesiones, ejecuciones)
  auth.js          Cuentas de usuario y sesiones (login individual, cookie + tabla "sesiones")
  semilla.js       Crea el primer usuario admin y migra lib/flujos.js a la base la primera vez
  proyectos.js     CRUD de proyectos (aplicaciones a probar)
  flujosDb.js      CRUD de flujos QA en la base (lo que edita el panel)
  importarHistorial.js   Utilidad de un solo uso: indexa en la base el historial que ya estaba en disco de antes
  rutas.js         Endpoints /api/... (delegan en motor.js, auditoria.js, almacen.js, auth.js, proyectos.js, flujosDb.js)
  almacen.js       Guarda/lee las ejecuciones en data/ejecuciones/ (JSON + capturas PNG)
  motor.js         Todo lo que maneja el navegador: login, extracción de datos, modales,
                   intérprete de pasos (ejecutarFlujo), manejo de diálogos y diagnóstico de fallos
  flujos.js        Catálogo FIJO original (26 flujos); ya no se usa en runtime, solo como semilla (ver semilla.js)
  auditoria.js     Auditoría de una página: seguridad, accesibilidad (axe-core), rendimiento y calidad
vista/
  index.html       Panel principal (pide sesión)
  login.html        Pantalla de login
  informe.html     Vista pública de solo lectura de un informe
  app-comun.js     Renderizado de resultados, galería, generador del informe HTML descargable, apiFetch()
  estilos.css      Estilos del panel
```

---

## Limitaciones y seguridad

- **El login individual es la protección principal.** Cada cuenta es un usuario en la tabla `usuarios`, sin distinción
  de permisos todavía (el campo `rol` existe pero nada lo aplica: cualquier cuenta logueada puede crear proyectos,
  editar flujos y ejecutar los que modifican datos). `PANEL_USER`/`PANEL_PASS` (HTTP Basic) es una capa de red
  **opcional adicional**, no un reemplazo — sin ninguna de las dos, cualquiera con acceso a la URL puede entrar.
- **Sobre HTTPS:** las cookies de sesión, HTTP Basic y las credenciales de los logins viajan sin cifrar por HTTP plano;
  úsalo en una red de confianza (Tailscale) o detrás de un proxy con HTTPS.
- **Las credenciales de los flujos** (usuario/contraseña de la app que se prueba) viajan en el cuerpo de la petición y
  el servidor no las guarda, pero sí quedan capturas de pantalla en el historial: ten en cuenta que pueden mostrar datos reales.
- **El historial en disco no se borra solo** (salvo que definas `MAX_EJECUCIONES`) y las capturas pueden mostrar datos reales: no subas la carpeta `data/` a un repositorio.
- **La base de datos tampoco tiene copia de seguridad automática** — ver "Ver o guardar las ejecuciones" en [DEPLOY.md](DEPLOY.md) para el volcado de MariaDB.
- **Un Chromium nuevo por ejecución**, limitado por `MAX_NAVEGADORES` (por defecto 2 a la vez; las demás esperan en cola).
- **Los flujos modifican datos** del entorno objetivo (ver el aviso en [Los flujos QA](#los-flujos-qa)).
- Los selectores de los flujos dependen del HTML actual de la aplicación probada; si cambia, se editan desde el panel
  (el diagnóstico de cada fallo ayuda a decidir si es un selector viejo o un bug real).

---

## Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `Error: browserType.launch: Executable doesn't exist at …chromium-…` | Falta Chromium. Ejecuta `npx playwright install chromium` |
| `Cannot find module 'express'` / `'playwright'` | Faltan dependencias. Ejecuta `npm install` |
| El servidor avisa `[!] Falta el navegador Chromium de Playwright` al arrancar | Lo mismo: `npx playwright install chromium` |
| En Linux: errores de librerías compartidas (`libnss3`, `libatk`…) al lanzar el navegador | `npx playwright install-deps chromium` |
| El flujo se aborta con "el formulario de login sigue visible tras enviarlo" | Credenciales inválidas, o la página de login usa selectores que el motor no reconoce (ver [Cómo detecta el login](#cómo-detecta-el-login)) |
| El `goto` de un flujo va a una ruta inesperada | La URL de login debe ser la base de la app **con `/` final** (`…/remesas/`); las rutas de los flujos se resuelven contra ella |
| Un paso falla con "No se encontró el elemento…" | Lee el campo `diagnostico` del paso: indica si el selector existe en otro frame, si hay ids parecidos o si parece un selector desactualizado |
| El panel se ve **sin estilos** (texto negro sobre blanco) o los botones no hacen nada | Lo abriste con **Live Server** (`localhost:5502/...`) o como archivo suelto. El panel solo funciona servido por Node: ejecuta `npm start` y abre <http://localhost:3000>. Si lo abres sin servidor, el panel ahora muestra un aviso en rojo explicándolo |
| `EADDRINUSE` al arrancar | El puerto ya está en uso: cambia `PORT` |
| Un link público `/informe/<id>` dice "no encontrado" | Ese `id` no existe en `data/ejecuciones/` (se borró la carpeta, se cambió `DATA_DIR` o `MAX_EJECUCIONES` lo podó) |
| El panel dice "la base de datos no está lista todavía" y no avanza | El servidor no pudo conectar a MariaDB (revisá `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASS`/`DB_NAME`); reintenta solo cada 10 s, mirá el log del proceso |
| `ER_ACCESS_DENIED_ERROR` / `ECONNREFUSED` al arrancar | Credenciales o host de MariaDB incorrectos, o la base todavía no terminó de inicializar (en Docker, esperá a que `mariadb` esté `healthy`) |
| Entrás con usuario y contraseña correctos y da igual 401 | La cookie de sesión no se está guardando (¿estás en `http://` desde otro origen, con un proxy que la descarta, o con cookies bloqueadas en el navegador?) |
| Un flujo que antes andaba ahora no aparece en el desplegable | Alguien lo borró desde el editor (borrado lógico): sigue en la base con `activo=0`, sus ejecuciones pasadas no se tocaron |
| El historial de antes de esta versión no aparece en la lista | Ese historial vivía solo en disco, sin índice en la base — correr `node lib/importarHistorial.js` una vez (ver [DEPLOY.md](DEPLOY.md#actualizar-una-instancia-que-ya-corre-sin-base-de-datos)) |
