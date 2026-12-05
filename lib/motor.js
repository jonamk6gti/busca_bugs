// === motor.js ===
// Helpers de login/extracción/diálogos + el intérprete de pasos (ejecutarFlujo).
// Todo lo que sabe manejar el navegador (Playwright) vive aquí.

const fs = require('fs');
const { chromium } = require('playwright');

// --- navegador: límite de ejecuciones simultáneas y modo contenedor -------------------------------------
// Cada petición abre su propio Chromium (unos 300-500 MB). En un servidor compartido (ej. con Ollama) varias a la vez
// pueden agotar la memoria, así que se ejecutan como máximo MAX_NAVEGADORES a la vez (por defecto 2) y el resto espera.
// CHROMIUM_NO_SANDBOX=1 desactiva el sandbox de Chromium: hace falta dentro de Docker, donde el sandbox de usuario
// suele estar bloqueado por el perfil seccomp por defecto (el contenedor ya aísla el proceso).
const MAX_NAVEGADORES = Math.max(1, Number(process.env.MAX_NAVEGADORES) || 2);
let navegadoresActivos = 0;
const colaNavegadores = [];

function liberarNavegador() {
  navegadoresActivos--;
  const siguiente = colaNavegadores.shift();
  if (siguiente) { navegadoresActivos++; siguiente(); }
}

async function lanzarNavegador() {
  if (navegadoresActivos >= MAX_NAVEGADORES) await new Promise(resolve => colaNavegadores.push(resolve));
  else navegadoresActivos++;
  try {
    const args = process.env.CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
    const browser = await chromium.launch({ args });
    // el "hueco" se devuelve al cerrar el navegador (las rutas lo cierran siempre en un finally)
    const cerrar = browser.close.bind(browser);
    let liberado = false;
    browser.close = async () => {
      try { await cerrar(); } finally { if (!liberado) { liberado = true; liberarNavegador(); } }
    };
    return browser;
  } catch (e) {
    liberarNavegador();
    throw e;
  }
}

const USER_SELECTORS = ['#user', '#username', 'input[name="user"]', 'input[name="username"]'];
const PASS_SELECTORS = ['#password', 'input[name="password"]'];
const SUBMIT_SELECTORS = ['button.btn-submit', 'button[onclick*="login" i]', 'button[type="submit"]', 'input[type="submit"]'];

// evita clickear triggers de modal cuyo texto suena a acción destructiva (solo aplica al rastreo exploratorio,
// no a los flujos QA con pasos escritos a mano, donde "anular" puede ser justamente el paso a probar)
const PALABRAS_PELIGROSAS = /eliminar|borrar|delete|desactivar|anular|cancelar\s+suscrip/i;

async function firstVisible(page, selectors) {
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if (await loc.count() > 0) return loc;
  }
  return null;
}

// USER_SELECTORS/PASS_SELECTORS/SUBMIT_SELECTORS de arriba son los valores por defecto, genéricos, que sirven
// para la mayoría de los logins. "selectoresLogin" es el override OPCIONAL de un proyecto puntual cuya pantalla
// de login no usa ninguno de esos patrones (columna proyectos.selectores_login en la base, JSON con las claves
// usuario/password/submit, cada una una lista de selectores — ver lib/proyectos.js). Sin override, se usan los
// genéricos de siempre.
function resolverSelectoresLogin(selectoresLogin) {
  const o = selectoresLogin || {};
  return {
    usuario: (Array.isArray(o.usuario) && o.usuario.length) ? o.usuario : USER_SELECTORS,
    password: (Array.isArray(o.password) && o.password.length) ? o.password : PASS_SELECTORS,
    submit: (Array.isArray(o.submit) && o.submit.length) ? o.submit : SUBMIT_SELECTORS,
  };
}

// intenta loguear y VERIFICA que la sesión se haya creado (no solo que se clickeó submit)
// descarta overlays comunes (banners de bienvenida / cookies) que interceptan los clics del login
async function descartarOverlays(page) {
  const dismiss = [
    'button[aria-label="Close Welcome Banner"]', '.close-dialog',
    'button[aria-label*="close" i]', 'button[aria-label*="dismiss" i]',
    'a[aria-label*="dismiss" i]', '.cc-dismiss', '.cc-btn.cc-dismiss',
    'button[aria-label*="accept" i]', 'button[aria-label*="aceptar" i]',
  ];
  for (let intento = 0; intento < 2; intento++) {
    try { await page.keyboard.press('Escape'); } catch (e) { /* noop */ }
    for (const s of dismiss) {
      try {
        const loc = page.locator(s).first();
        if (await loc.count() && await loc.isVisible()) await loc.click({ timeout: 2000 }).catch(() => {});
      } catch (e) { /* noop */ }
    }
  }
}

async function intentarLogin(page, loginUrl, user, password, log, selectoresLogin) {
  const sel = resolverSelectoresLogin(selectoresLogin);
  await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 20000 });
  await descartarOverlays(page);
  const userField = await firstVisible(page, sel.usuario);
  const passField = await firstVisible(page, sel.password);
  if (!userField || !passField) {
    log.push('No se encontró campo de usuario/contraseña reconocible en ' + loginUrl);
    return { ok: false, motivo: 'no se encontró el formulario de login en ' + loginUrl };
  }
  await userField.fill(user);
  await passField.fill(password);
  const submitBtn = await firstVisible(page, sel.submit);
  if (!submitBtn) {
    log.push('No se encontró botón de submit reconocible');
    return { ok: false, motivo: 'no se encontró el botón de submit' };
  }
  await descartarOverlays(page);
  await submitBtn.click();
  await page.waitForTimeout(3000);
  log.push('Login intentado. URL tras login: ' + page.url());

  // verificación de sesión: si el formulario de login sigue visible, probablemente no entró
  const sigueFormulario = await firstVisible(page, sel.usuario);
  if (sigueFormulario) {
    log.push('El formulario de login sigue visible después de enviarlo — la sesión probablemente NO se creó.');
    return { ok: false, motivo: 'el formulario de login sigue visible tras enviarlo (credenciales inválidas o error de la app)' };
  }
  return { ok: true, motivo: 'sesión verificada: el formulario de login ya no está presente' };
}

// --- extracción de datos de una página ya cargada (compartida por análisis simple y rastreo profundo) ---
async function extraerDatosPagina(page) {
  const titulo = await page.title();
  const inputs = await page.locator('input, select, textarea').evaluateAll(els =>
    els.map(el => ({ tag: el.tagName, id: el.id, name: el.getAttribute('name'), type: el.getAttribute('type') }))
  );
  const buttons = await page.locator('button, a.btn, input[type=submit]').evaluateAll(els =>
    els.map(el => (el.textContent || '').trim().replace(/\s+/g, ' ') || el.getAttribute('value') || '').filter(Boolean)
  );
  const forms = await page.locator('form').evaluateAll(els =>
    els.map(el => ({ id: el.id, action: el.getAttribute('action'), method: el.getAttribute('method') }))
  );
  const links = await page.locator('a[href]').evaluateAll(els =>
    els.map(el => ({ text: (el.textContent || '').trim().replace(/\s+/g, ' '), href: el.href }))
       .filter(l => l.text && l.href && !l.href.endsWith('#') && !l.href.startsWith('javascript:') && !l.href.startsWith('mailto:') && !l.href.startsWith('tel:'))
  );
  return { titulo, inputs, buttons, forms, links };
}

// --- detecta triggers de modal/iframe (onclick*=modal, data-toggle=modal), los abre SIN enviar ningún form,
//     lee los campos que aparecen dentro y cierra con Escape. Salta triggers con texto de acción destructiva. ---
async function detectarModales(page) {
  const modales = [];
  let triggers = [];
  try {
    triggers = await page.locator('[onclick*="modal" i], [data-toggle="modal"], [data-bs-toggle="modal"]').all();
  } catch (e) {
    return modales;
  }

  const MAX_MODALES = 5;
  for (const trigger of triggers.slice(0, MAX_MODALES)) {
    let texto = '';
    try { texto = ((await trigger.textContent()) || '').trim().replace(/\s+/g, ' '); } catch (e) { /* noop */ }

    if (PALABRAS_PELIGROSAS.test(texto)) {
      modales.push({ trigger: texto || '(sin texto)', omitido: 'posible acción destructiva, no se clickeó' });
      continue;
    }

    const framesAntes = page.frames().length;
    try {
      await trigger.click({ timeout: 5000 });
    } catch (e) {
      continue;
    }
    await page.waitForTimeout(1200);

    const framesAhora = page.frames();
    const nuevoFrame = framesAhora.length > framesAntes ? framesAhora[framesAhora.length - 1] : null;

    if (nuevoFrame) {
      let campos = [];
      try {
        campos = await nuevoFrame.locator('input, select, textarea').evaluateAll(els =>
          els.map(el => ({ tag: el.tagName, id: el.id, name: el.getAttribute('name'), type: el.getAttribute('type') }))
        );
      } catch (e) { /* noop */ }
      modales.push({ trigger: texto || '(sin texto)', urlFrame: nuevoFrame.url(), campos });
    } else {
      modales.push({ trigger: texto || '(sin texto)', nota: 'se clickeó pero no se detectó un iframe/modal nuevo' });
    }

    try { await page.keyboard.press('Escape'); } catch (e) { /* noop */ }
    await page.waitForTimeout(300);
  }
  return modales;
}

function alcanceValido(href, baseOrigin, basePrefijo, restringirRuta) {
  try {
    const u = new URL(href);
    if (u.origin !== baseOrigin) return false;
    if (restringirRuta && !u.pathname.startsWith(basePrefijo)) return false;
    return true;
  } catch (e) {
    return false;
  }
}

// parser CSV mínimo pero correcto: respeta las comillas dobles, las comas y los saltos de línea DENTRO de una celda
function parsearCsv(texto) {
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += c;
    } else if (c === '"') {
      comillas = true;
    } else if (c === ',') {
      fila.push(campo); campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else {
      campo += c;
    }
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter(f => f.some(x => x.trim() !== ''));
}

// ¿hay un formulario de login (campo de usuario + contraseña visibles) en la página o en algún iframe?
// Se usa para verificar que la sesión existe (o que se perdió) sin depender de textos concretos.
async function hayFormularioLogin(page, selectoresLogin) {
  const sel = resolverSelectoresLogin(selectoresLogin);
  for (const f of page.frames()) {
    try {
      const u = await firstVisible(f, sel.usuario);
      const p = await firstVisible(f, sel.password);
      if (u && p && await u.isVisible() && await p.isVisible()) return true;
    } catch (e) { /* frame destruido a mitad de la comprobación, ignorar */ }
  }
  return false;
}

// ============================================================
// FLUJOS QA — secuencias de pasos que simulan un flujo de usuario real
// (crear, editar, vender, anular) y verifican el resultado paso a paso.
// ============================================================

// datos de prueba únicos por corrida (principio: timestamp para no chocar entre corridas)
function generarContexto() {
  const timestamp = Date.now();
  // "prefijo" = el nombre sin sus últimos 4 dígitos: sirve para probar búsquedas por texto parcial
  return { timestamp, nombre: 'QA_' + timestamp, email: 'qa_' + timestamp + '@test.com', prefijo: 'QA_' + String(timestamp).slice(0, 9) };
}

function interpolar(str, ctx) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{(\w+)\}\}/g, (_, k) => (ctx && ctx[k] != null ? String(ctx[k]) : ''));
}

// algunos formularios (ej. "Registrar cambio") disparan alert()/confirm() nativos de validación
// del lado del cliente (ej. "Debe seleccionar un cliente de la lista..."). Sin este handler,
// Playwright se queda colgado esperando que alguien responda el diálogo nativo. Lo registramos
// en el log y lo descartamos automáticamente para que el flujo pueda seguir (y para que el
// mensaje del diálogo quede visible como evidencia de qué validación se disparó).
function adjuntarManejoDialogos(page, log) {
  page.__dialogos = page.__dialogos || []; // { tipo, mensaje } de cada diálogo: ejecutarFlujo los muestra por paso y assertDialogo los comprueba
  page.on('dialog', async (dialog) => {
    log.push('[diálogo nativo detectado] ' + dialog.type() + ': "' + dialog.message() + '"');
    page.__dialogos.push({ tipo: dialog.type(), mensaje: dialog.message() });
    // los confirm() de esta app siempre están gatillados por un click explícito de un paso del
    // flujo (ej. "Anular" -> confirm("¿Está seguro...")). Si el paso está en el flujo es porque
    // se QUIERE probar esa acción, así que aceptamos el confirm (antes se descartaba siempre,
    // lo que en la práctica cancelaba cualquier acción protegida por un confirm(), como anular).
    // Los alert() (solo informativos/validación) se siguen descartando igual que antes.
    try {
      if (dialog.type() === 'confirm') {
        await dialog.accept();
      } else {
        await dialog.dismiss();
      }
    } catch (e) {
      try { await dialog.accept(); } catch (e2) { /* noop */ }
    }
  });
}

// busca "pistas" sobre un selector que no aparece en el objetivo actual: lo busca en TODOS los
// frames de la página (por si vive en un iframe que nunca se fijó con esperarFrame) y hace una
// búsqueda "difusa" por id/name que empiece igual (por si el id real tiene un sufijo dinámico,
// ej. "search-bar_710" en vez de "search-bar"). Devuelve un array de strings con lo que encontró
// (vacío si no encontró nada). Extraído a función propia para poder reutilizarlo también en los
// pasos assert/assertFrame/assertValorFrame, que antes no hacían esta búsqueda.
async function buscarPistasSelector(page, selector) {
  const detalles = [];
  const idBase = (selector.match(/^#([a-zA-Z0-9_-]+)/) || [])[1];
  for (const f of page.frames()) {
    try {
      const c = await f.locator(selector).count();
      if (c > 0) {
        detalles.push('[COINCIDENCIA] El selector SÍ existe en el frame url="' + f.url() + '" (name="' + f.name() + '") con ' + c + ' elemento(s) — probablemente falta un paso "esperarFrame" antes de este paso para fijar ese frame.');
      }
    } catch (e) { /* frame puede haberse destruido, ignorar */ }
  }
  if (idBase) {
    for (const f of [page, ...page.frames()]) {
      try {
        const parecidos = await f.locator('[id^="' + idBase + '"], [name^="' + idBase + '"]').evaluateAll(
          (els) => els.map(e => ({ tag: e.tagName, id: e.id, name: e.getAttribute('name') })).slice(0, 10)
        );
        if (parecidos.length > 0) {
          const donde = f === page ? 'page principal' : 'frame url="' + f.url() + '"';
          detalles.push('[SIMILARES en ' + donde + '] ' + JSON.stringify(parecidos) + ' — si el id real tiene un sufijo dinámico (ej. por id de formulario/transacción), hay que ajustar el selector para usar [id^="' + idBase + '"] o el id exacto que aparece aquí.');
        }
      } catch (e) { /* ignorar */ }
    }
  }
  const framesInfo = page.frames().map(f => f.url()).filter(u => u && u !== 'about:blank');
  if (framesInfo.length > 0) detalles.push('Frames presentes en la página en este momento: ' + JSON.stringify(framesInfo));
  return detalles;
}

// intenta diferenciar "esto es un selector desactualizado / placeholder" de "esto parece un bug real de la app"
async function diagnosticarFallo(page, frameActual, paso, error, iframeContenido) {
  if (paso.accion === 'login') {
    return paso.esperar === 'rechazo'
      ? 'El login con credenciales inválidas no se comportó como se esperaba: si la sesión se creó igual, es un fallo grave de autenticación (revisar con prioridad).'
      : 'No se pudo crear una sesión con las credenciales dadas — verificar usuario/contraseña, o que la pantalla de login use selectores reconocidos (constantes USER_SELECTORS/PASS_SELECTORS al inicio de motor.js).';
  }
  if (paso.accion === 'assertLoginVisible') {
    return paso.visible === false
      ? 'La app mostró el formulario de login: la sesión no persistió o se perdió al refrescar/navegar (revisar cookies y manejo de sesión).'
      : 'No apareció el formulario de login con la sesión cerrada: la app siguió aceptando la operación (posible operación guardada con sesión inválida — revisar con prioridad) o mostró otra pantalla (ver la captura).';
  }
  if (paso.accion === 'assertDialogo') {
    return 'La app no mostró el mensaje de validación esperado. Si la acción anterior se aceptó igual, falta validación (bug real); si lo muestra con otro texto o dentro de la página (no como alert), ajustar "contiene" (ver la nota del paso y la captura).';
  }
  if (paso.accion === 'assertSinFrame') {
    return 'La app aceptó el guardado y avanzó a la pantalla siguiente cuando debía rechazarlo: falta una validación (bug real, revisar con prioridad).';
  }
  if (paso.accion === 'assertTexto') {
    return 'El listado cambió tras la acción: si se esperaba que la app la rechazara, se creó un registro que no debía existir (falta validación, revisar con prioridad). Si se esperaba un cambio y no ocurrió, la acción no tuvo efecto.';
  }
  if (paso.accion === 'exportar') {
    return 'La exportación no se comportó como se esperaba: sin descarga (el botón no exporta o tardó más de 15 s), archivo vacío, formato distinto, o un archivo que no coincide con lo que muestra la pantalla (faltan/sobran filas).';
  }
  if (paso.accion === 'assertContar') {
    return 'Si hay MÁS elementos de los esperados, es un posible registro/acción duplicada (bug real: falta protección contra doble envío). Si hay MENOS, puede que la acción no se guardó, o que el listado esté paginado/filtrado y no muestre el registro (ver la captura).';
  }
  if (paso.accion === 'esperarFrame') {
    return 'No apareció ningún iframe/modal nuevo que coincida con el patrón esperado — probablemente el paso anterior no abrió el modal correctamente, o la app cambió su flujo de navegación.';
  }
  if (paso.accion === 'assert' || paso.accion === 'assertFrame' || paso.accion === 'assertValorFrame') {
    const base = paso.accion === 'assertValorFrame'
      ? 'El campo existe pero su valor no coincide con lo esperado — puede ser que el guardado no persistió, o que el campo se resetea/recarga con otro valor (revisar con prioridad).'
      : 'La acción anterior se completó pero el resultado esperado no aparece — esto sí puede ser un bug funcional real de la aplicación (revisar con prioridad).';
    // antes esto se devolvía tal cual, sin buscar el selector en otros frames ni de forma difusa
    // (a diferencia de click/fillFrame/etc.), lo que dejaba el assert de historial_transacciones
    // (tabla de resultados) sin ninguna pista real. Ahora, si el paso tiene selector, se hace la
    // misma búsqueda de pistas y se agrega al mensaje cuando encuentra algo.
    if (paso.selector) {
      try {
        const objetivo = objetivoPorDefecto(page, frameActual, iframeContenido);
        const count = await objetivo.locator(paso.selector).count().catch(() => 0);
        if (count === 0) {
          const detalles = await buscarPistasSelector(page, paso.selector);
          if (detalles.length > 0) {
            return base + ' Además, se encontraron pistas sobre el selector: ' + detalles.join(' | ');
          }
        }
      } catch (e) { /* si la búsqueda de pistas falla, devolver el mensaje base igual */ }
    }
    return base;
  }
  if (!paso.selector) {
    return 'Fallo en un paso sin selector (' + paso.accion + '): ' + error;
  }
  try {
    const objetivo = objetivoPorDefecto(page, frameActual, iframeContenido);
    const count = await objetivo.locator(paso.selector).count().catch(() => 0);
    if (count === 0) {
      const detalles = await buscarPistasSelector(page, paso.selector);
      if (detalles.length > 0) {
        return 'No se encontró el elemento en el objetivo actual, PERO se encontraron pistas: ' + detalles.join(' | ');
      }
      return 'No se encontró ningún elemento con este selector en ningún frame de la página (incluida una búsqueda difusa por id/name similar) — probablemente es un selector placeholder que falta ajustar, o un cambio real en la interfaz (revisar manualmente).';
    }
    return 'El elemento existe en la página pero no se pudo interactuar con él (no visible, deshabilitado, o tapado por otro elemento) — probable problema de interfaz/UX, no necesariamente un bug de datos.';
  } catch (e) {
    return 'No se pudo evaluar el selector (' + error + ') — revisar manualmente.';
  }
}

// ubica un campo por "nombre lógico" probando varias estrategias en cascada, para no depender
// de un selector CSS confirmado a mano en cada flujo. Sirve como alternativa a "selector":
// { accion: 'fillFrame', campo: 'search-bar', valor: 'a' } en vez de { selector: '#search-bar' }.
async function localizarCampo(objetivo, campo) {
  const c = campo.replace(/"/g, '');
  const candidatos = [
    '#' + c,
    '[name="' + c + '"]',
    '[data-testid="' + c + '"]',
    '[data-test="' + c + '"]',
    '[id^="' + c + '"]',
    '[name^="' + c + '"]',
    '[placeholder="' + c + '" i]',
    '[placeholder*="' + c + '" i]',
    '[aria-label*="' + c + '" i]',
  ];
  for (const sel of candidatos) {
    try {
      const loc = objetivo.locator(sel).first();
      if ((await loc.count()) > 0) return { locator: loc, selectorUsado: sel };
    } catch (e) { /* selector inválido/no soportado, seguir con el próximo */ }
  }
  // último recurso: un <label> cuyo texto contenga el nombre del campo, usando su atributo "for"
  try {
    const forId = await objetivo.evaluate((campoBuscado) => {
      const labels = Array.from(document.querySelectorAll('label'));
      const l = labels.find(l => l.textContent && l.textContent.toLowerCase().includes(campoBuscado.toLowerCase()));
      return l ? l.getAttribute('for') : null;
    }, c);
    if (forId) {
      const loc = objetivo.locator('#' + forId).first();
      if ((await loc.count()) > 0) return { locator: loc, selectorUsado: '#' + forId + ' (resuelto vía <label>)' };
    }
  } catch (e) { /* frame sin evaluate disponible, ignorar */ }
  return null;
}

// Algunas apps (ej. "Cambios"/gestion-transacciones de ALCWARE) son un cascarón: TODO su contenido vive en un
// iframe con nombre fijo. Antes esto era una constante única ('cm__dynamic-iframe') que se aplicaba a
// cualquier proyecto; ahora es "iframeContenido", un dato **por proyecto** (columna proyectos.iframe_contenido
// en la base, ver lib/proyectos.js) — cada proyecto puede no tener ninguno (la mayoría de las apps no envuelven
// su contenido así, y null es lo correcto para esas) o el suyo propio, distinto al de ALCWARE.

// destino de un paso: el frame fijado a mano (modal) si sigue vivo; si no, el iframe de contenido del
// proyecto (si tiene uno configurado y existe en la página); y si no, la página principal
function objetivoPorDefecto(page, frameActual, iframeContenido) {
  if (frameActual && !frameActual.isDetached()) return frameActual;
  if (iframeContenido) {
    const f = page.frames().find(f => f.name() === iframeContenido && f !== page.mainFrame());
    if (f) return f;
  }
  return page.mainFrame();
}

// Devuelve el frame donde está "selector": primero el destino por defecto y después el resto de frames
// (por si el elemento vive en un iframe que no se fijó). Espera hasta "espera" ms a que aparezca (los
// iframes cargan por AJAX); si no aparece en ninguno, devuelve el destino por defecto para que el paso
// falle con su mensaje normal.
async function esperarObjetivo(page, preferido, selector, espera) {
  const limite = Date.now() + espera;
  for (;;) {
    for (const f of [preferido, ...page.frames().filter(x => x !== preferido)]) {
      try { if (await f.locator(selector).count() > 0) return f; } catch (e) { /* frame destruido, seguir */ }
    }
    if (Date.now() >= limite) return preferido;
    await page.waitForTimeout(250);
  }
}

// devuelve el locator de un paso, ya sea por "selector" o por "campo" (nombre lógico, ver localizarCampo)
async function resolverLocator(objetivo, paso, ctx, resultado) {
  if (paso.campo) {
    const encontrado = await localizarCampo(objetivo, interpolar(paso.campo, ctx));
    if (!encontrado) throw new Error('no se pudo localizar el campo "' + paso.campo + '" con ninguna estrategia (id, name, data-testid, placeholder, aria-label, label)');
    resultado.selectorUsado = encontrado.selectorUsado;
    return encontrado.locator;
  }
  return objetivo.locator(interpolar(paso.selector, ctx)).first();
}

// "credenciales" = { loginUrl, user, password } tal como las escribió el usuario en el panel; se pasan
// aparte de "ctx" a propósito, porque ctx se devuelve en el informe (datosDePrueba) y no debe llevar la contraseña.
// "iframeContenido" = proyecto.iframe_contenido y "selectoresLogin" = proyecto.selectores_login (ambos pueden ser
// null/undefined: la mayoría de los proyectos no necesita ninguno de los dos, ver objetivoPorDefecto y
// resolverSelectoresLogin más arriba).
async function ejecutarFlujo(page, def, ctx, baseUrl, credenciales = {}, iframeContenido = null, selectoresLogin = null) {
  const pasos = [];
  let frameActual = null;
  page.__dialogos = page.__dialogos || [];
  let dialogosConsumidos = 0; // los diálogos ya revisados por un paso assertDialogo
  const textos = {};          // textos guardados por "guardarTexto", para compararlos después con "assertTexto"

  // frame donde ejecutar un paso (ver objetivoPorDefecto/esperarObjetivo); "espera" = ms para que aparezca el selector
  const destino = async (paso, espera = 8000) => {
    const base = objetivoPorDefecto(page, frameActual, iframeContenido);
    if (paso.campo || !paso.selector) return base;
    return esperarObjetivo(page, base, interpolar(paso.selector, ctx), espera);
  };

  for (let i = 0; i < def.pasos.length; i++) {
    const paso = def.pasos[i];
    const resultado = { numero: i + 1, accion: paso.accion, descripcion: paso.descripcion, ok: false };
    const dialogosAntes = page.__dialogos.length;
    try {
      switch (paso.accion) {
        case 'assertDialogo': {
          // revisa los alert()/confirm() nativos aparecidos desde el último assertDialogo (o desde el inicio)
          const vistos = page.__dialogos.slice(dialogosConsumidos);
          dialogosConsumidos = page.__dialogos.length;
          const textosVistos = vistos.map(d => d.mensaje);
          resultado.nota = vistos.length ? 'diálogos: ' + vistos.map(d => d.tipo + ' "' + d.mensaje + '"').join(' | ') : 'no apareció ningún diálogo';
          if (paso.ninguno) {
            if (vistos.length) throw new Error('no se esperaba ningún diálogo pero apareció: ' + textosVistos.join(' | '));
          } else {
            const esperado = interpolar(paso.contiene || '', ctx).toLowerCase();
            if (!vistos.length) throw new Error('se esperaba un mensaje de validación (alert) y no apareció ninguno');
            if (esperado && !textosVistos.some(t => t.toLowerCase().includes(esperado))) throw new Error('ningún diálogo contiene "' + paso.contiene + '" (aparecieron: ' + textosVistos.join(' | ') + ')');
          }
          resultado.ok = true;
          break;
        }
        case 'assertSinFrame': {
          // exige que NO haya ninguna página/iframe cuya URL coincida (ej. que no se redirija al dashboard tras un guardado inválido)
          const patron = new RegExp(interpolar(paso.patron, ctx));
          const coincide = [page.url(), ...page.frames().map(f => f.url())].find(u => patron.test(u));
          if (coincide) throw new Error('apareció ' + coincide + ', que no debería existir');
          resultado.ok = true;
          break;
        }
        case 'guardarTexto': {
          const objetivo = await destino(paso, 0);
          const loc = objetivo.locator(interpolar(paso.selector, ctx)).first();
          textos[paso.variable] = (await loc.count()) ? ((await loc.innerText()) || '').replace(/\s+/g, ' ').trim() : '';
          resultado.nota = 'texto guardado: "' + textos[paso.variable].slice(0, 120) + '"';
          resultado.ok = true;
          break;
        }
        case 'assertTexto': {
          // compara el texto actual de un elemento con el guardado antes ("esperar": 'igual' | 'distinto')
          const objetivo = await destino(paso, 0);
          const loc = objetivo.locator(interpolar(paso.selector, ctx)).first();
          const ahora = (await loc.count()) ? ((await loc.innerText()) || '').replace(/\s+/g, ' ').trim() : '';
          const antes = textos[paso.variable];
          if (antes === undefined) throw new Error('no hay ningún texto guardado con el nombre "' + paso.variable + '"');
          const igual = ahora === antes;
          resultado.nota = (igual ? 'sin cambios' : 'cambió') + ': antes "' + antes.slice(0, 240) + '" / ahora "' + ahora.slice(0, 240) + '"';
          if (paso.esperar === 'distinto' ? igual : !igual) throw new Error(paso.esperar === 'distinto' ? 'el texto no cambió' : 'el texto cambió (se creó o modificó algo que no debía)');
          resultado.ok = true;
          break;
        }
        case 'exportar': {
          // clic en un botón de exportación (CSV/Excel), captura la descarga y la verifica
          const objetivo = await destino(paso);
          const locator = await resolverLocator(objetivo, paso, ctx, resultado);
          const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), locator.click({ timeout: 8000 })]);
          const nombre = descarga.suggestedFilename();
          const buf = fs.readFileSync(await descarga.path());
          let nota = 'archivo "' + nombre + '" (' + buf.length + ' bytes)';
          if (!buf.length) throw new Error('el archivo exportado "' + nombre + '" está vacío');
          if (paso.extension && !nombre.toLowerCase().endsWith(paso.extension.toLowerCase())) throw new Error('se esperaba un archivo ' + paso.extension + ' y se descargó "' + nombre + '"');
          const texto = buf.toString('utf8');
          // se juntan TODOS los problemas del archivo y se informan de una vez (no solo el primero)
          const problemas = [];
          if (paso.contiene && !texto.includes(interpolar(paso.contiene, ctx))) problemas.push('el archivo no contiene "' + interpolar(paso.contiene, ctx) + '"');
          if (paso.filasTabla || paso.cabecerasTabla || paso.sinCodigo) {
            const filas = parsearCsv(texto.replace(/^﻿/, '')); // CSV real: respeta comillas y saltos de línea dentro de las celdas
            const cabecera = filas[0] || [];
            const datos = filas.slice(1);
            nota += ': ' + datos.length + ' registro(s) de datos';
            resultado.valorUsado = datos.length;
            if (paso.filasTabla) {
              const enPantalla = await (await destino({ selector: paso.filasTabla }, 0)).locator(paso.filasTabla).count();
              nota += ' frente a ' + enPantalla + ' fila(s) en pantalla';
              if (datos.length !== enPantalla) problemas.push('el archivo tiene ' + datos.length + ' registro(s) de datos y la pantalla muestra ' + enPantalla);
            }
            if (paso.cabecerasTabla) {
              // las columnas del archivo deben ser las de la tabla (mismo texto, mismo orden)
              const objetivoT = await destino({ selector: paso.cabecerasTabla }, 0);
              const enTabla = (await objetivoT.locator(paso.cabecerasTabla).allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
              const enArchivo = cabecera.map(t => t.replace(/\s+/g, ' ').trim());
              if (enTabla.join('|').toLowerCase() !== enArchivo.join('|').toLowerCase()) {
                problemas.push('las columnas del archivo [' + enArchivo.join(' | ') + '] no coinciden con las de la pantalla [' + enTabla.join(' | ') + ']');
              }
            }
            if (paso.sinCodigo) {
              // celdas que llevan código o marcado de la interfaz en vez de datos (ej. la columna "Acciones" exportada)
              const raras = [];
              datos.forEach((f, i) => f.forEach((c, j) => { if (/<\/?[a-z][^>]*>|function\s*\(|typeof\s|window\.|=>|\bvar\s|\bconst\s/i.test(c)) raras.push('fila ' + (i + 1) + ', columna "' + (cabecera[j] || j + 1) + '": "' + c.replace(/\s+/g, ' ').trim().slice(0, 70) + '…"'); }));
              if (raras.length) problemas.push('hay celdas con código/HTML de la interfaz en vez de datos (' + raras.slice(0, 3).join('; ') + (raras.length > 3 ? '; +' + (raras.length - 3) + ' más' : '') + ')');
            }
          }
          resultado.nota = nota;
          if (problemas.length) throw new Error(problemas.join(' || '));
          resultado.ok = true;
          break;
        }
        case 'goto': {
          const destino = new URL(interpolar(paso.ruta, ctx), baseUrl).toString();
          await page.goto(destino, { waitUntil: 'networkidle', timeout: 20000 });
          frameActual = null; // al navegar la página principal, cualquier iframe anterior quedó destruido
          resultado.ok = true;
          break;
        }
        case 'recargar': {
          await page.reload({ waitUntil: 'networkidle', timeout: 20000 });
          frameActual = null;
          resultado.ok = true;
          break;
        }
        case 'cerrarSesion': {
          // simula que la sesión expiró / se cerró desde otra pestaña: borra las cookies del navegador
          await page.context().clearCookies();
          try { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); } catch (e) { /* about:blank o storage bloqueado */ }
          resultado.ok = true;
          break;
        }
        case 'login': {
          // login como PASO del flujo (para probar la autenticación en sí). "credenciales: 'invalidas'" usa la
          // contraseña real con un sufijo, así que nunca acierta por casualidad. "esperar: 'rechazo'" invierte el
          // criterio: el paso pasa solo si la sesión NO se creó.
          const esperaSesion = paso.esperar !== 'rechazo';
          const clave = paso.credenciales === 'invalidas'
            ? (credenciales.password || '') + '_incorrecta_' + ctx.timestamp
            : credenciales.password;
          const auth = await intentarLogin(page, credenciales.loginUrl || baseUrl, credenciales.user, clave, [], selectoresLogin);
          frameActual = null;
          resultado.nota = auth.motivo;
          if (esperaSesion && !auth.ok) throw new Error('se esperaba una sesión válida pero: ' + auth.motivo);
          if (!esperaSesion) {
            if (auth.ok) throw new Error('el login con credenciales inválidas NO fue rechazado: la sesión se creó igual');
            const texto = ((await page.locator('body').innerText()) || '').replace(/\s+/g, ' ');
            if (!/incorrect|inv[aá]lid|error|no coincid|credencial|denegad|equivocad/i.test(texto)) {
              resultado.nota += ' | AVISO: no se detectó un mensaje de error visible; revisar la captura para confirmar que el error es claro.';
            }
          }
          resultado.ok = true;
          break;
        }
        case 'assertLoginVisible': {
          const hayLogin = await hayFormularioLogin(page, selectoresLogin);
          const esperado = paso.visible !== false;
          if (hayLogin !== esperado) {
            throw new Error(esperado
              ? 'se esperaba ver el formulario de login (sesión cerrada) y no apareció'
              : 'el formulario de login está visible: no hay sesión válida');
          }
          resultado.ok = true;
          break;
        }
        case 'dobleClickFrame': {
          const objetivo = await destino(paso);
          const locator = await resolverLocator(objetivo, paso, ctx, resultado);
          const framesAntes = page.frames().length;
          await locator.dblclick({ timeout: 8000 });
          await page.waitForTimeout(800);
          const framesAhora = page.frames();
          if (framesAhora.length > framesAntes) frameActual = framesAhora[framesAhora.length - 1];
          resultado.ok = true;
          break;
        }
        case 'contar': {
          // guarda en ctx[variable] cuántos elementos hay ahora, para comparar después con assertContar
          const n = await (await destino(paso, 0)).locator(interpolar(paso.selector, ctx)).count();
          ctx[paso.variable] = n;
          resultado.valorUsado = n;
          resultado.ok = true;
          break;
        }
        case 'assertContar': {
          // cantidad exacta (o relativa a un "contar" previo: cantidad '{{variable}}' + delta)
          const sel = interpolar(paso.selector, ctx);
          if (paso.minimo !== undefined) {
            // "minimo": basta con que haya al menos N elementos
            const cuantos = await (await destino(paso, 0)).locator(sel).count();
            resultado.valorUsado = cuantos;
            if (cuantos < paso.minimo) throw new Error('se contaron ' + cuantos + ' elemento(s) con "' + sel + '" y se esperaba al menos ' + paso.minimo);
            resultado.ok = true;
            break;
          }
          const textoBase = interpolar(String(paso.cantidad), ctx).trim();
          if (textoBase === '' || isNaN(Number(textoBase))) throw new Error('la cantidad esperada no es un número: "' + paso.cantidad + '"');
          const esperado = Number(textoBase) + (paso.delta || 0);
          const n = await (await destino(paso, 0)).locator(sel).count();
          resultado.valorUsado = n;
          if (n !== esperado) throw new Error('se contaron ' + n + ' elemento(s) con "' + sel + '" y se esperaba ' + esperado);
          resultado.ok = true;
          break;
        }
        case 'clickTodos': {
          // pulsa, de uno en uno, TODOS los elementos que coinciden (ej. el "borrar" de cada fila QA_ en un flujo de
          // limpieza): siempre el primero, hasta que no quede ninguno o se llegue a "max". Los confirm() se aceptan solos.
          // Si tras un clic el primero sigue siendo el MISMO nodo del DOM (no uno igual: los botones "borrar" de todas
          // las filas suelen tener el mismo HTML), la acción no tuvo efecto: se corta con error en vez de pulsarlo una
          // y otra vez.
          const sel = interpolar(paso.selector, ctx);
          const max = Math.max(1, Math.min(200, Number(paso.max) || 50));
          let n = 0;
          for (; n < max; n++) {
            const objetivo = await destino(paso, n === 0 ? 3000 : 0);
            const loc = objetivo.locator(sel).first();
            if (!(await loc.count())) break;
            const nodo = await loc.elementHandle();
            await loc.click({ timeout: 8000 });
            await page.waitForTimeout(paso.esperaMs || 1500);
            await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
            const siguiente = (await destino(paso, 0)).locator(sel).first();
            const mismo = (await siguiente.count()) ? await siguiente.evaluate((e, previo) => e === previo, nodo).catch(() => false) : false;
            await nodo.dispose().catch(() => {});
            if (mismo) throw new Error('tras pulsar "' + sel + '" el mismo elemento sigue ahí: la acción no tuvo efecto (' + n + ' pulsado(s) antes)');
          }
          resultado.valorUsado = n;
          resultado.nota = 'se pulsaron ' + n + ' elemento(s)' + (n >= max ? ' — se llegó al máximo (' + max + '), puede que queden más' : '');
          if (paso.minimo && n < paso.minimo) throw new Error('se esperaba pulsar al menos ' + paso.minimo + ' y se pulsaron ' + n);
          resultado.ok = true;
          break;
        }
        case 'click': {
          const sel = interpolar(paso.selector, ctx);
          const framesAntes = page.frames().length;
          await (await destino(paso)).locator(sel).first().click({ timeout: 8000 });
          await page.waitForTimeout(800);
          const framesAhora = page.frames();
          if (framesAhora.length > framesAntes) frameActual = framesAhora[framesAhora.length - 1];
          resultado.ok = true;
          break;
        }
        case 'fillFrame': {
          const valor = interpolar(paso.valor, ctx);
          const objetivo = await destino(paso);
          let locator;
          if (paso.campo) {
            const encontrado = await localizarCampo(objetivo, interpolar(paso.campo, ctx));
            if (!encontrado) throw new Error('no se pudo localizar el campo "' + paso.campo + '" con ninguna estrategia (id, name, data-testid, placeholder, aria-label, label)');
            locator = encontrado.locator;
            resultado.selectorUsado = encontrado.selectorUsado;
          } else {
            const sel = interpolar(paso.selector, ctx);
            locator = objetivo.locator(sel).first();
          }
          if (paso.escribir) {
            // .fill() setea el value directo y NO dispara eventos de teclado reales (keydown/keyup).
            // Algunos campos (ej. #search-bar en "Cambios") tienen su lógica de búsqueda atada a un
            // listener jQuery de "keyup" — con .fill() ese listener nunca se ejecuta y el dropdown de
            // resultados nunca aparece, aunque el campo quede con el texto visualmente correcto.
            // pressSequentially() escribe carácter por carácter disparando eventos de teclado reales.
            await locator.pressSequentially(valor, { timeout: 8000 });
          } else {
            await locator.fill(valor, { timeout: 8000 });
          }
          resultado.ok = true;
          resultado.valorUsado = valor;
          break;
        }
        case 'clickFrame': {
          const objetivo = await destino(paso);
          let locator;
          if (paso.campo) {
            const encontrado = await localizarCampo(objetivo, interpolar(paso.campo, ctx));
            if (!encontrado) throw new Error('no se pudo localizar el campo "' + paso.campo + '" con ninguna estrategia (id, name, data-testid, placeholder, aria-label, label)');
            locator = encontrado.locator;
            resultado.selectorUsado = encontrado.selectorUsado;
          } else {
            const sel = interpolar(paso.selector, ctx);
            locator = objetivo.locator(sel).first();
          }
          await locator.click({ timeout: 8000 });
          resultado.ok = true;
          break;
        }
        case 'esperar': {
          await page.waitForTimeout(paso.ms || 1000);
          resultado.ok = true;
          break;
        }
        case 'esperarFrame': {
          const patron = new RegExp(paso.patron);
          const limite = Date.now() + (paso.timeout || 10000);
          let encontrado = null;
          while (Date.now() < limite && !encontrado) {
            encontrado = page.frames().find(f => patron.test(f.url()));
            if (!encontrado) await page.waitForTimeout(300);
          }
          if (!encontrado) throw new Error('timeout esperando un frame que matchee ' + paso.patron);
          frameActual = encontrado;
          resultado.ok = true;
          break;
        }
        case 'assert': {
          const objetivo = await destino(paso);
          let locator;
          if (paso.campo) {
            const encontrado = await localizarCampo(objetivo, interpolar(paso.campo, ctx));
            if (!encontrado) throw new Error('no se pudo localizar el campo "' + paso.campo + '" con ninguna estrategia (id, name, data-testid, placeholder, aria-label, label)');
            locator = encontrado.locator;
            resultado.selectorUsado = encontrado.selectorUsado;
          } else {
            const sel = interpolar(paso.selector, ctx);
            locator = objetivo.locator(sel).first();
          }
          // "adjunto: true" = basta con que exista en el DOM (necesario para <option> de un <select> oculto, que nunca son "visibles")
          await locator.waitFor({ timeout: 8000, state: paso.adjunto ? 'attached' : 'visible' });
          if (paso.contiene) {
            const texto = await locator.textContent();
            const esperado = interpolar(paso.contiene, ctx);
            if (!texto || !texto.includes(esperado)) throw new Error('el texto no contiene "' + esperado + '"');
          }
          resultado.ok = true;
          break;
        }
        case 'assertFrame': {
          const objetivo = objetivoPorDefecto(page, frameActual, iframeContenido);
          await objetivo.locator('body').waitFor({ timeout: 8000 });
          const texto = await objetivo.locator('body').textContent();
          const esperado = interpolar(paso.contiene, ctx);
          if (!texto || !texto.includes(esperado)) throw new Error('el contenido del frame no contiene "' + esperado + '"');
          resultado.ok = true;
          break;
        }
        case 'selectFrame': {
          const objetivo = await destino(paso);
          let locator;
          if (paso.campo) {
            const encontrado = await localizarCampo(objetivo, interpolar(paso.campo, ctx));
            if (!encontrado) throw new Error('no se pudo localizar el campo "' + paso.campo + '" con ninguna estrategia (id, name, data-testid, placeholder, aria-label, label)');
            locator = encontrado.locator;
            resultado.selectorUsado = encontrado.selectorUsado;
          } else {
            const sel = interpolar(paso.selector, ctx);
            locator = objetivo.locator(sel).first();
          }
          // en esta app muchos <select> son nativos pero están OCULTOS (display:none) detrás de un widget
          // personalizado; Playwright se niega a operar un elemento invisible, así que en ese caso se fuerza
          // la selección (igual dispara los eventos input/change que activan la lógica AJAX de la app)
          const opcionesSelect = { timeout: 8000 };
          if (!(await locator.isVisible().catch(() => false))) {
            opcionesSelect.force = true;
            resultado.nota = 'el <select> nativo está oculto (widget personalizado): se forzó la selección';
          }
          if (paso.valor !== undefined) {
            await locator.selectOption(interpolar(paso.valor, ctx), opcionesSelect);
          } else if (paso.etiqueta !== undefined) {
            await locator.selectOption({ label: interpolar(paso.etiqueta, ctx) }, opcionesSelect);
          } else if (paso.indice !== undefined) {
            await locator.selectOption({ index: paso.indice }, opcionesSelect);
          } else {
            throw new Error('el paso selectFrame necesita "valor", "etiqueta" o "indice"');
          }
          resultado.ok = true;
          break;
        }
        case 'assertValorFrame': {
          const objetivo = await destino(paso);
          const sel = interpolar(paso.selector, ctx);
          await objetivo.locator(sel).first().waitFor({ timeout: 8000 });
          let valor = await objetivo.locator(sel).first().inputValue();
          // "normalizarNumero": la app formatea con separador de miles ("61 500.00"); se quitan los espacios para comparar
          if (paso.normalizarNumero) valor = valor.replace(/[\s  ]/g, '');
          resultado.valorUsado = valor;
          if (paso.contiene !== undefined) {
            const esperado = interpolar(paso.contiene, ctx);
            if (!valor || !valor.includes(esperado)) throw new Error('el valor del campo "' + sel + '" no contiene "' + esperado + '" (valor actual: "' + valor + '")');
          }
          if (paso.noContiene !== undefined) {
            const prohibido = interpolar(paso.noContiene, ctx);
            if (valor.includes(prohibido)) throw new Error('el valor del campo "' + sel + '" contiene "' + prohibido + '" y no debería (valor actual: "' + valor + '")');
          }
          resultado.ok = true;
          break;
        }
        default:
          throw new Error('acción de paso desconocida: ' + paso.accion);
      }
    } catch (e) {
      resultado.ok = false;
      resultado.error = e.message;
      resultado.diagnostico = await diagnosticarFallo(page, frameActual, paso, e.message, iframeContenido);
      // qué había en la pantalla cuando falló: lo usa "corregir con IA" (generadorFlujos.corregir) para proponer
      // el arreglo con los selectores REALES de ese momento (require diferido: generadorFlujos también usa este módulo)
      try {
        const gen = require('./generadorFlujos');
        const frames = await gen.mapearTodosLosFrames(page, iframeContenido);
        resultado.pantallaAlFallar = { url: page.url(), mapa: gen.mapaATexto(frames, [], baseUrl).slice(0, 15000) };
      } catch (e2) { /* sin mapa: la corrección con IA trabaja solo con el error y el diagnóstico */ }
    }
    // alert()/confirm() que provocó este paso (mensajes de validación de la app): quedan como evidencia en el informe
    if (paso.accion !== 'assertDialogo' && page.__dialogos.length > dialogosAntes) {
      resultado.dialogos = page.__dialogos.slice(dialogosAntes).map(d => d.tipo + ': ' + d.mensaje);
    }

    try {
      resultado.screenshot = (await page.screenshot({ fullPage: false })).toString('base64');
    } catch (e) { /* noop */ }

    pasos.push(resultado);
    // si el paso está marcado como "opcional: true", un fallo no detiene el flujo — se registra
    // el error/diagnóstico igual (queda visible en el resultado) pero se sigue con el próximo paso.
    // Útil para pasos tipo "aplicar filtro de fecha" cuyo selector real todavía no está confirmado
    // y que, si fallan, no impiden verificar el resto del flujo.
    if (!resultado.ok && !paso.opcional) break; // el flujo se detiene en el primer paso obligatorio que falla
  }

  return pasos;
}

module.exports = {
  lanzarNavegador,
  firstVisible,
  intentarLogin,
  extraerDatosPagina,
  detectarModales,
  alcanceValido,
  hayFormularioLogin,
  generarContexto,
  interpolar,
  adjuntarManejoDialogos,
  buscarPistasSelector,
  diagnosticarFallo,
  localizarCampo,
  ejecutarFlujo,
};
