# Plan de pruebas: qué está automatizado y qué falta

> **Actualización de arquitectura (22/09/2026):** los 26 flujos que se describen abajo ya no viven fijos en
> `lib/flujos.js` — se migraron a MariaDB y desde ahí se editan desde el panel (pestaña Flujos QA → Editor de
> flujos). Además quedaron repartidos en **dos proyectos**: los 19 específicos del negocio de la casa de cambio
> en **"ALCWARE · Remesas"**, y los 7 que son patrones de QA genéricos (Parte A: sesión, doble clic, búsqueda,
> paginación, exportar) en **"Plantillas · Pruebas comunes"**, pensados para copiarlos a otros proyectos.
> Los resultados, hallazgos y estados (✅/🟡/⛔) de este documento siguen siendo válidos: la migración copió cada
> flujo tal cual estaba. Ver [README.md](README.md#cuentas-proyectos-y-el-editor-de-flujos).

Este documento cruza el plan de pruebas de ALCWARE (Partes A a F) con lo que el inspector ejecuta hoy. Cada prueba está en uno
de estos estados:

| Estado | Significa |
|---|---|
| ✅ | Automatizada y **verificada**: se comprobó que pasa con una app sana y falla con un bug inyectado, usando una réplica local |
| 🟡 | Automatizada, pero **con selectores o supuestos sin confirmar** contra la app real, o que cubre solo **parte** de la prueba |
| ⛔ | **No automatizada todavía**. Se indica qué falta |

> Estado a 22/09/2026: **los 26 flujos se corrieron contra `https://dev.alicesolutions.net/remesas/`** (ver
> [Última corrida contra el dev real](#última-corrida-contra-el-dev-real)). Cada ejecución queda guardada en
> `data/ejecuciones/` con sus capturas. Los marcados ✅ pasan con una app sana y fallan con bugs inyectados en una réplica
> local; los 🟡 cubren solo parte de la prueba del plan.

Los flujos se ejecutan desde el panel (**Flujos QA**) o por `POST /api/flujo`. Cómo funcionan: [README.md](README.md).

---

## Parte A: pruebas generales

| Prueba | Estado | Flujo | Qué cubre y qué falta |
|---|---|---|---|
| **A1** Verificación real de sesión | ✅ | `sesion_login` | Corrido en el dev real: pasa 10/10. Login válido → el formulario desaparece; tras refrescar y navegar a otras dos secciones la sesión sigue; contraseña incorrecta → el formulario sigue visible y **no** se crea sesión. Detecta el bug "login inválido que entra igual" (probado). El "error claro" se busca por palabras habituales (incorrecto, inválido, error…); si no encuentra ninguna, el paso pasa pero deja un aviso para mirar la captura |
| **A2** Permisos por rol | ⛔ | — | Necesita un **segundo usuario de rol limitado** (el panel solo admite un usuario por ejecución) y saber qué URL/endpoint restringido forzar por módulo. Con eso se puede añadir: login con el usuario limitado → comprobar que los botones no existen → `goto` a la URL directa → comprobar bloqueo |
| **A3** Doble clic / doble envío | ✅ | `doble_click_guardar`, `doble_click_anular` | Corridos en el dev real: **ambos pasan** (un solo cliente; una sola anulación). Ambos detectan el duplicado en la réplica (probado). Falta el alta de proyecto/producto/campaña/lead (módulos C–F) |
| **A4** Expiración de sesión a mitad de operación | ✅ | `sesion_expirada` | Corrido en el dev real: **detecta un fallo en silencio** (con la sesión caída, Guardar no pide login ni avisa) y confirma que no queda registro "fantasma". Detecta también la API que guarda sin sesión (réplica) |
| **A5** Registro de auditoría | ⛔ | — | No sé si existe una vista de log ni dónde está. Con su URL y selectores: crear + editar + anular un registro y comprobar que aparecen las 3 entradas con el usuario correcto |
| **A6** Búsqueda y filtros | 🟡 | `busqueda_clientes`, `paginacion_clientes` | **Listado de clientes ✅** (real): búsqueda por nombre, email, documento y texto parcial (ni de más ni de menos), "sin resultados", y paginación de 10/25/50 filas. Falta: filtros por rango de fechas y por estado, y combinar dos filtros (el listado de clientes no los tiene; los de transacciones/reportes sin explorar), y los demás listados |
| **A7** Exportación de listados | 🟡 | `exportar_clientes` | El motor ya captura descargas. **Listado de clientes (real):** el Excel se descarga bien; el **CSV falla**: cabecera `uFEFFNombre` (falta la barra en `"﻿"`) y la columna Acciones exportada con código JavaScript. El filtro sí se respeta (1 registro = 1 fila). El contenido del Excel no se compara (binario). Faltan los demás listados que exporten |

## Parte B: Casa de cambio / OTC

Los flujos de la casa de cambio cubren B1–B12; algunos comprueban menos que el plan (marcado 🟡).

| Prueba | Estado | Flujo | Qué cubre y qué falta |
|---|---|---|---|
| **B1** Crear cliente | ✅ | `alta_cliente`, `cliente_ficha_completa` | Crea el cliente con 7 datos, verifica el dashboard, lo encuentra en el listado (una sola vez) y comprueba en "Editar información" que cada dato coincide con lo tecleado (real: 30/30) |
| **B2** Crear transacción de cambio | 🟡 | `venta` | Rellena y envía el formulario "Registrar cambio" y comprueba que aparece como primera tarjeta de "saldadas" (corrido en el dev real). Falta: verificar el monto convertido con la tasa (usa precio 1 × cantidad 1), abrir el detalle y el ticket, y distinguirla de una corrida anterior con el mismo servicio |
| **B3** Editar cliente | 🟡 | `editar_cliente`, `editar_cliente_persistencia` | Cambia dos campos (teléfono y dirección), guarda, refresca y comprueba que persisten, y que la dirección nueva se ve en el listado (real: 31/31). Falta: ver el dato actualizado dentro de una transacción que referencie al cliente |
| **B4** Anular transacción | 🟡 | `anular` | Anula y busca la tarjeta "Anulada". Falta: confirmar que sigue en el listado como anulada, el documento de anulación, que no cuente en reportes/saldos, y que no se pueda anular dos veces (la doble anulación por clic sí la cubre `doble_click_anular`) |
| **B5** Validaciones de datos inválidos | ✅ | `validaciones_datos`, `validaciones_cliente_vacio`, `documento_duplicado`, `validaciones_transaccion_vacia`, `validaciones_monto_cero`, `validaciones_monto_negativo` | Cubre los 5 casos del plan en cliente y transacción (real). **Encuentra 5 problemas:** email inválido aceptado, documento duplicado aceptado, monto 0 registrado, monto -5 registrado como +5.00, y el campo Cantidad acepta letras; además enviar el formulario de transacción vacío no avisa de nada. Bien: un cliente vacío se rechaza |
| **B6** Historial / reportes | 🟡 | `historial_transacciones` | Comprueba que los listados de sin saldar y saldadas tienen tarjetas. Falta: filtrar por fecha de hoy y cliente, ver la de B2 y la anulada de B4 con su estado, y los totales |
| **B7** TC del Día | ⛔ | `tc_del_dia` | El flujo existe pero **falla a propósito**: el bloque "Ganancia OTC" no existe hoy en la app (confirmado por inspección real). Cuando se implemente hay que escribir los pasos reales |
| **B8** Comisión del empleado | ⛔ | `comision_empleado` | Igual que B7: el bloque no existe todavía |
| **B9** Costos manuales | ⛔ | `costos_manuales` | Igual que B7: el bloque no existe todavía |
| **B10** Precisión numérica | 🟡 | `precision_numerica` | Verifica que el Total calculado en pantalla ≈ 61728.39 con precio de 9 decimales. **No envía** el formulario, así que falta: guardar y comprobar que Precio conserva 9 decimales y Cantidad/Total quedan a 2 decimales |
| **B11** Historial: pagos, comisión y costos | ⛔ | `historial_mezclado` | Solo valida la sección "Pagos realizados". Depende de que existan comisión y costos (B8, B9) |
| **B12** Multi-moneda | 🟡 | `multi_moneda` | Repite `venta` con el **segundo** servicio del combo. Falta: comprobar que existe tasa para el par o que avisa, y que el cálculo, la Ganancia OTC y el ticket usan las monedas correctas |

## Partes C a F: Proyectos, CRM, E-commerce y Marketing

**Ninguna está automatizada.** No tengo las URLs, los selectores ni los usuarios de esos módulos, e inventarlos daría flujos que
fallan por selectores falsos (el motivo por el que `flujos.js` no simula cosas que no existen). Para cada módulo necesito lo mismo
que se usó en la casa de cambio: **URL base, un usuario de prueba, y el HTML (o los selectores desde DevTools) de las pantallas
implicadas**.

| Prueba | Estado | Qué falta además de lo anterior |
|---|---|---|
| **C1–C6** Proyectos y tareas (crear/editar/eliminar) | ⛔ | Con las pantallas se pueden armar con las acciones actuales. C3 (hard delete) y C6 necesitan además contar tareas huérfanas/contadores en otros listados: se puede hacer con `contar` + `assertContar` |
| **C7** Asignar usuario (regresión de duplicados) | ⛔ | Encaja con `assertContar` (una sola fila por usuario tras asignar dos veces) |
| **C8** Tablero con dos usuarios | ⛔ | El motor maneja **una sola sesión de navegador** por ejecución; hay que añadir un segundo contexto/usuario |
| **D1–D4** CRM (lead, conversión, actividades, pipeline) | ⛔ | Falta saber si "lead" y "cliente" son la misma entidad en este CRM (el plan lo indica) |
| **E1–E4** E-commerce (producto, compra, stock, cancelación) | ⛔ | Falta el catálogo/checkout real y un método de pago de prueba |
| **E5** Estado del pedido vs. pago real | ⛔ | Necesita un sandbox de pagos que permita simular fallo y éxito |
| **F1** Creación de campaña | ⛔ | Falta la pantalla real |
| **F2–F4** Envío de prueba, métricas, bajas | ⛔ | Requieren **leer un correo real** y abrir/clicar links desde él: el navegador automatizado solo ve la app, no una bandeja de entrada. Habría que integrar un buzón de pruebas (p. ej. un servicio tipo Mailpit/MailHog o una cuenta con API) |

---

## Última corrida contra el dev real

Usuario `santiago`, `https://dev.alicesolutions.net/remesas/`, 21/09/2026.

| Flujo | Resultado | Qué significa |
|---|---|---|
| `sesion_login` (A1) | ✅ 10/10 | El login crea sesión, persiste al refrescar y navegar, y con contraseña incorrecta **no** entra (el formulario sigue visible) |
| `doble_click_guardar` (A3) | ✅ 13/13 | El doble clic en Guardar **no** duplica el cliente (un solo registro) |
| `sesion_expirada` (A4) | ❌ 15/16 | **Hallazgo:** con la sesión caída, Guardar **no hace nada visible**: el modal queda igual, sin pedir login ni mostrar error (falla en silencio). Sí es correcto que no se guardó nada: no queda cliente "fantasma" |
| `alta_cliente` (B1) | ✅ 9/9 | Crea el cliente y abre su dashboard con el nombre |
| `editar_cliente` (B3) | ✅ 8/8 | Cambia el apellido del primer cliente del listado (quedó `QAedit_…`) y el formulario lo conserva tras Guardar |
| `venta` (B2) | ✅ 18/18 | Registra un cambio (VENTA DE DOLAR POR EURO, 1 × 1): la app limpia el formulario y la operación aparece como **primera tarjeta de "saldadas"** (no hay toast de éxito; esa es la señal real) |
| `multi_moneda` (B12) | ✅ 16/16 | Igual con otro par (COMPRA DE DOLAR POR SOLES): aparece arriba de "saldadas" |
| `anular` (B4) | ✅ 6/6 | Anula la primera transacción sin saldar (el `confirm()` se acepta) y aparece como tarjeta **"Anulada"** |
| `doble_click_anular` (A3) | ✅ 7/7 | El doble clic en Anular anula **una sola vez** (el conteo de "Anulada" sube exactamente 1) |
| `validaciones_datos` (B5) | ❌ 7/8 | **Hallazgo:** la app **acepta un email inválido** (`esto-no-es-un-email`) y crea el cliente; no hay validación de formato |
| `historial_transacciones` (B6) | ✅ 4/4 | Las listas de sin saldar y saldadas tienen tarjetas |
| `precision_numerica` (B10) | ❌ 9/11 | **Hallazgo:** el campo Precio (input de texto con máscara) **no conserva los 9 decimales**: `1.234567891` queda `1.23` con `fill`, y tecleando carácter a carácter queda `1.05`. El Total sale `61500.00` en vez de ≈ `61728.39` |
| `tc_del_dia`, `comision_empleado`, `costos_manuales` (B7–B9) | ❌ 4/5 | Llegan al detalle real de la transacción y fallan justo en el assert esperado: las funciones **no existen** todavía |
| `historial_mezclado` (B11) | 5/6 | Solo falla el paso opcional de costos (esperado) |

**Datos que dejó esta corrida en el dev** (todo de prueba, conviene limpiarlo):
- Seis clientes `QA_…`: `alta_cliente`, `doble_click_guardar` y `validaciones_datos` (este con el email inválido) se corrieron dos veces cada uno (la segunda vez, para dejar sus resultados guardados en el historial). `sesion_expirada` no guardó ninguno.
- El primer cliente del listado (`ANTONIO …`) quedó con el apellido `QAedit_…` por `editar_cliente`; sobre él (y los `QA_…`) se registraron las ventas.
- 3 ventas de 1 unidad (2 × VENTA DE DOLAR POR EURO y 1 × COMPRA DE DOLAR POR SOLES; `venta` y `multi_moneda` se corrieron dos veces cada una) y **2 transacciones anuladas** (las de `anular` y `doble_click_anular`, ambas de `michel`: MONICA SANDOVAL y FABRICIO CASTELLINO).

Cosa a tener en cuenta para `venta`/`multi_moneda`: el buscador de cliente **necesita más de 1 carácter** (con `a` no devuelve nada),
así que buscan `QA_`; si borras todos los clientes de prueba, corre antes `alta_cliente`.

### Ampliación del 22/09/2026 (10 flujos nuevos + modo Auditoría)

| Flujo | Resultado | Qué significa |
|---|---|---|
| `busqueda_clientes` (A6) | ✅ 27/27 | La búsqueda por nombre, email, documento y texto parcial devuelve exactamente lo que corresponde; un texto inexistente muestra "sin resultados" |
| `paginacion_clientes` (A6) | ✅ 15/15 | 10/25/50 filas por página y la página 2 con otros registros |
| `exportar_clientes` (A7) | ❌ 6/7 | **Hallazgo:** el Excel se descarga bien; el CSV tiene la cabecera `uFEFFNombre` y la columna Acciones con código JavaScript en las celdas. Respeta el filtro |
| `cliente_ficha_completa` (B1) | ✅ 30/30 | Los 7 datos guardados coinciden con lo tecleado |
| `editar_cliente_persistencia` (B3) | ✅ 31/31 | Teléfono y dirección persisten tras refrescar y se ven en el listado |
| `validaciones_cliente_vacio` (B5) | ✅ 7/7 | Un cliente sin datos se rechaza |
| `documento_duplicado` (B5) | ❌ 18/19 | **Hallazgo:** la app acepta dos clientes con el mismo número de identificación |
| `validaciones_transaccion_vacia` (B5) | ❌ 10/12 | **Hallazgo:** enviar el formulario vacío no muestra ningún aviso (aunque no crea nada) y el campo Cantidad acepta letras (`abc`) |
| `validaciones_monto_cero` (B5) | ❌ 16/17 | **Hallazgo:** la app registra una transacción con monto 0 (ENTREGA 0.00 / RECIBE 0.00) |
| `validaciones_monto_negativo` (B5) | ❌ 17/18 | **Hallazgo:** con Cantidad -5 el campo conserva el signo pero la app registra una transacción **positiva** de 5.00, sin rechazarla ni avisar |

**Rastreo real** (12 páginas de Clientes, `restringirRuta`): ningún link roto de 55, pero **6 excepciones JavaScript** en los dashboards de
cliente (`ReferenceError: simCosteUnitarioFormatted is not defined`), un `404` en `/remesas/uploads/400x300.png` y un error de
certificado (`ERR_CERT_COMMON_NAME_INVALID`) al cargar `https://nakia.alcware.app/uploads/flags/usa.png`.

**Auditoría real** (pantalla "Clientes", con sesión): 20 hallazgos (4 altos). Los más importantes:
- La cookie de sesión **`alc_token_access_user` no es `HttpOnly` ni `Secure`** (un XSS o una conexión sin cifrar la expone).
- Faltan `Content-Security-Policy`, protección anti-clickjacking (`X-Frame-Options`/`frame-ancestors`), HSTS, `X-Content-Type-Options`, `Referrer-Policy` y `Permissions-Policy`; `X-Powered-By` revela `PleskLin`.
- Accesibilidad: contraste de color insuficiente y **27 enlaces sin texto** (los `mailto:` de la tabla).
- 30 enlaces `target="_blank"` sin `rel="noopener"`.

**Datos de prueba que dejó esta ampliación en el dev:** unos 10 clientes `QA_…` (varios con el mismo documento por `documento_duplicado`,
uno con teléfono/dirección editados) y tres transacciones de más: una de monto **0.00**, una de **5.00** (la del "-5") y las que crean
`venta`/`multi_moneda` si se vuelven a correr.

### Cosas que se descubrieron del HTML real y que arreglaron el motor

- **"Cambios" es un cascarón**: todo su contenido vive en el iframe `cm__dynamic-iframe`. El motor ahora usa ese iframe como destino por defecto (y busca el selector en los demás frames si no está ahí).
- En `#transacciones-hoy` los primeros hijos son un loader y cabeceras de fecha: `.cheque-item-card:first-child` nunca coincidía. Se usa `.cheque-item-card` (el primero).
- `#service_id`, `#quantity_accounts` y `#total_accounts` son `<select>` **nativos ocultos** (`display:none`) tras un widget: se fuerza la selección. Además **no traen opción vacía**, así que la primera cuenta es el índice 0.
- El buscador del listado de clientes es `input[type="search"]` (no `#cm__DataTable_filter input`).
- La app formatea los importes con espacio de miles (`61 500.00`); la acción `assertValorFrame` puede normalizarlo con `normalizarNumero: true`.

---

## Cómo se clasifican los fallos

El plan pide anotar el tipo de problema. El inspector ya lo hace en el campo `diagnostico` de cada paso fallido:

| Qué pasó | Qué indica el diagnóstico |
|---|---|
| El botón/campo ni siquiera estaba | Selector desactualizado o función no disponible (busca el selector en todos los frames y por ids parecidos) |
| Estaba pero no reaccionó | Problema de interfaz/UX: oculto, deshabilitado o tapado |
| Se completó el paso pero el resultado no fue el esperado | Bug funcional real (revisar con prioridad) |
