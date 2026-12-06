// === agente.js ===
// "Agente de seguridad": en un solo barrido se loguea, RASTREA la app, AUDITA cada página
// (auditoria.js, que ya incluye las reglas de seguridadExtra), SONDEA rutas sensibles/API,
// CONFIRMA de forma activa los candidatos a open redirect, y CONSOLIDA todos los hallazgos en un
// único informe con conteo por severidad y área. Opcionalmente pasa los hallazgos por la capa de
// IA (triajeIA.js) para priorizarlos y sugerir el siguiente paso.
//
// Reglas de alcance (importantes para no generar ruido ni tocar lo que no toca):
//   - El crawl NUNCA sale del origin inicial. Los enlaces que llevan una URL externa en un
//     parámetro (cebo de redirect) no se navegan; se guardan como candidatos a confirmar.
//   - Si una página redirige fuera del dominio, no se extraen sus enlaces.
//   - El sondeo de rutas y la confirmación de redirects usan SIEMPRE el mismo host objetivo.
//
// No toca la base de datos: eso lo maneja la ruta /api/agente (abre/cierra el navegador).

const auditoria = require('./auditoria');
const motor = require('./motor');
const se = require('./seguridadExtra');
const sondaApi = require('./sondaApi');
const jwt = require('./jwt');

const REDIRECT_PARAM = se._patrones.REDIRECT_PARAM;

// Rutas que se sondean a mano (GET same-origin). Genéricas, no específicas de una app concreta:
// ficheros de configuración/secretos, control de versiones, backups, listados y descubrimiento de API.
const RUTAS_SONDA = [
  '/.env', '/.env.local', '/.env.bak',
  '/.git/config', '/.git/HEAD',
  '/.aws/credentials', '/.ssh/id_rsa', '/.htpasswd',
  '/config.json', '/config.yml', '/config.yaml', '/settings.json',
  '/backup.zip', '/backup.sql', '/dump.sql', '/db.sqlite',
  '/ftp/', '/files/', '/uploads/', '/backup/',
  '/robots.txt', '/sitemap.xml', '/.well-known/security.txt',
  '/server-status', '/actuator', '/actuator/env', '/actuator/health',
  '/swagger.json', '/swagger/v1/swagger.json', '/openapi.json', '/api-docs',
  '/graphql', '/api', '/rest', '/metrics', '/debug', '/phpinfo.php',
];

function mismoOrigen(href, origin) {
  try { return new URL(href).origin === origin; } catch (e) { return false; }
}

// ¿el hallazgo proviene de un iframe/recurso de OTRO host? (p.ej. accesibilidad de un widget de
// Google embebido: botón GSI, news.google.com…). Su "pagina" es la del objetivo, pero el detalle
// apunta a una URL de tercero -> es ruido que no es del código del sitio analizado. Se descarta.
function hallazgoDeTercero(f, baseHost) {
  if (!baseHost || !f || !f.detalle) return false;
  const m = /\bhttps?:\/\/([^/\s"'<>]+)/.exec(f.detalle);
  if (!m) return false;
  return m[1].toLowerCase() !== baseHost.toLowerCase();
}

// ¿la URL lleva una URL ABSOLUTA externa en algún parámetro? (cebo de redirect -> no navegar)
function llevaRedireccionExterna(href, origin) {
  try {
    for (const v of new URL(href).searchParams.values()) {
      if (/^https?:\/\//i.test(v) && !v.startsWith(origin)) return true;
      if (v.startsWith('//')) return true;
    }
  } catch (e) { /* noop */ }
  return false;
}

function tieneParamRedirect(href) {
  try { for (const k of new URL(href).searchParams.keys()) if (REDIRECT_PARAM.test(k)) return true; } catch (e) { /* noop */ }
  return false;
}

// recoge hasta maxPag URLs dentro del alcance (mismo origin), partiendo de la inicial (rastreo en anchura).
// Devuelve { encontradas, candidatosRedirect }.
async function recolectarUrls(context, urlInicial, { profundidad, maxPag, restringirRuta }, log) {
  let baseOrigin, basePrefijo;
  try {
    const u = new URL(urlInicial);
    baseOrigin = u.origin;
    const seg = u.pathname.split('/').filter(Boolean)[0];
    basePrefijo = seg ? '/' + seg : '/';
  } catch (e) { return { encontradas: [urlInicial], candidatosRedirect: [] }; }

  const visitadas = new Set();
  const cola = [{ href: urlInicial, prof: 0 }];
  const encontradas = [];
  const candidatosRedirect = new Set();

  while (cola.length && encontradas.length < maxPag) {
    const actual = cola.shift();
    const clave = actual.href.replace(/#.*$/, '');
    if (visitadas.has(clave)) continue;
    visitadas.add(clave);
    encontradas.push(actual.href);

    if (actual.prof >= profundidad) continue;
    const page = await context.newPage();
    try {
      await page.goto(actual.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
      // Margen breve para SPAs, sin bloquear: las webs grandes nunca llegan a "networkidle".
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      // Si la propia página saltó fuera del dominio, no seguimos sus enlaces.
      if (!mismoOrigen(page.url(), baseOrigin)) {
        log.push('Agente: ' + actual.href + ' redirigió fuera del dominio; no se rastrean sus enlaces.');
        continue;
      }
      const { links } = await motor.extraerDatosPagina(page);
      for (const l of links) {
        const c = l.href.replace(/#.*$/, '');
        if (visitadas.has(c)) continue;
        if (!mismoOrigen(l.href, baseOrigin)) continue;                 // nunca salir del origin
        if (tieneParamRedirect(l.href)) candidatosRedirect.add(l.href); // guardar para confirmación activa
        if (llevaRedireccionExterna(l.href, baseOrigin)) continue;      // no navegar cebos de redirect
        if (!motor.alcanceValido(l.href, baseOrigin, basePrefijo, restringirRuta)) continue;
        cola.push({ href: l.href, prof: actual.prof + 1 });
      }
    } catch (e) {
      log.push('Agente: no se pudo leer ' + actual.href + ' (' + e.message + ')');
    } finally {
      await page.close();
    }
  }
  return { encontradas, candidatosRedirect: Array.from(candidatosRedirect) };
}

// audita cada URL y junta los hallazgos, marcando en qué página salió cada uno
async function auditarPaginas(context, urls, log, onProgreso) {
  const paginas = [];
  const todos = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (onProgreso) onProgreso({ i: i + 1, total: urls.length, url });
    const page = await context.newPage({ viewport: { width: 1366, height: 800 } });
    motor.adjuntarManejoDialogos(page, log);
    try {
      const informe = await auditoria.auditar(page, url, log);
      paginas.push({ url, ok: true, titulo: informe.titulo, resumen: informe.resumen });
      for (const hz of informe.hallazgos) todos.push({ ...hz, pagina: url });
    } catch (e) {
      paginas.push({ url, ok: false, error: e.message });
      log.push('Agente: falló la auditoría de ' + url + ' (' + e.message + ')');
    } finally {
      await page.close();
    }
  }
  return { paginas, hallazgos: todos };
}

// --- Confirmación ACTIVA de open redirect: mete un dominio canario y mira el Location de la respuesta ---
async function confirmarRedirects(context, candidatos, log) {
  const out = [];
  const CANARIO_HOST = 'canario-open-redirect.example';
  const CANARIO = 'https://' + CANARIO_HOST + '/';
  let probados = 0;
  for (const base of candidatos) {
    if (probados >= 8) break;
    let u; try { u = new URL(base); } catch (e) { continue; }
    const param = [...u.searchParams.keys()].find(k => REDIRECT_PARAM.test(k));
    if (!param) continue;
    probados++;
    const prueba = new URL(base);
    prueba.searchParams.set(param, CANARIO);
    try {
      const r = await context.request.get(prueba.toString(), { maxRedirects: 0, timeout: 15000 });
      const st = r.status();
      const loc = r.headers()['location'] || '';
      let destino = ''; try { destino = new URL(loc, prueba).host; } catch (e) { /* noop */ }
      if (st >= 300 && st < 400 && destino === CANARIO_HOST) {
        out.push({
          area: 'seguridad', severidad: 'alta', pagina: base,
          titulo: 'Open Redirect CONFIRMADO en "' + param + '"',
          detalle: 'El parámetro "' + param + '" de ' + base + ' redirige (HTTP ' + st + ') a un dominio externo arbitrario. Comprobado con un dominio canario → Location: ' + loc,
          sugerencia: 'No redirigir a un host tomado del parámetro; permitir solo rutas relativas internas o una lista blanca de destinos.',
        });
      }
    } catch (e) {
      log.push('Agente: no se pudo confirmar redirect en ' + base + ' (' + e.message + ')');
    }
  }
  return out;
}

// rutas autenticadas habituales (SPA con hash routing) que suelen disparar endpoints con ID de usuario
const RUTAS_AUTEN = [
  '#/basket', '#/order-history', '#/orders', '#/address/saved', '#/wallet',
  '#/profile', '#/account', '#/saved-payment-methods', '#/order-summary', '#/recycle',
];

// --- Recolecta los endpoints de API que la app llama DE VERDAD (XHR/fetch same-origin) ---
// Carga la página inicial y escucha las peticiones durante un rato; nos quedamos con las que
// parecen de API (ruta /api|/rest|/graphql|/v1… o con ID numérico o con parámetros).
async function recolectarApiUrls(context, url, log) {
  let origin = ''; try { origin = new URL(url).origin; } catch (e) { return []; }
  const page = await context.newPage();
  const pedidas = new Set();
  let authHeader = '';
  const interesa = (u) => {
    try {
      const x = new URL(u);
      if (x.origin !== origin) return false;
      if (/\/(api|rest|graphql|v\d+|service|services|data)\b/i.test(x.pathname)) return true;
      const segs = x.pathname.split('/').filter(Boolean);
      if (segs.length && /^\d+$/.test(segs[segs.length - 1])) return true;   // .../42
      if ([...x.searchParams.keys()].length) return true;                     // ?q=... ?id=...
      return false;
    } catch (e) { return false; }
  };
  page.on('request', r => {
    const u = r.url();
    if (interesa(u)) pedidas.add(u);
    // capturamos el token que la app añade a sus llamadas (para que las sondas vayan autenticadas)
    if (!authHeader) { const a = (r.headers() || {})['authorization']; if (a && /\S/.test(a)) authHeader = a; }
  });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // visita unas rutas autenticadas habituales para que la app pida sus endpoints (cesta, pedidos,
    // perfil, cartera…). Así la sonda ve más recursos con ID sin tener que apuntarle a mano.
    for (const ruta of RUTAS_AUTEN) {
      try {
        await page.goto(origin + '/' + ruta, { waitUntil: 'domcontentloaded', timeout: 12000 });
        await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(800);
      } catch (e) { /* la ruta puede no existir: normal */ }
    }
  } catch (e) {
    log.push('Agente: no se pudieron recolectar endpoints de API (' + e.message + ')');
  } finally {
    await page.close();
  }
  const lista = Array.from(pedidas);
  log.push('Agente: ' + lista.length + ' endpoint(s) de API observados' + (authHeader ? ' (con sesión)' : '') + '.');
  return { apiUrls: lista, authHeader };
}

// --- Ejercita la API: IDOR + inyección (error-based). Solo contra el host objetivo (autorizado). ---
async function ejercitarApi(context, url, log, opciones = {}) {
  const { apiUrls, authHeader } = await recolectarApiUrls(context, url, log);
  const out = [];
  // Análisis del token de sesión capturado (JWT): alg:none, secreto HMAC débil, sin exp, PII.
  // Es pasivo (no hace red) y no depende de que haya endpoints con ID, así que va primero.
  if (authHeader) {
    try {
      const hz = jwt.analizarJwt(authHeader, url);
      if (hz.length) { out.push(...hz); log.push('Agente: análisis de JWT → ' + hz.length + ' hallazgo(s).'); }
    } catch (e) { log.push('Agente: fallo analizando el JWT (' + e.message + ')'); }
  }
  if (!apiUrls.length) return out;
  const conId = sondaApi.extraerEndpointsConId(apiUrls);
  const conParam = sondaApi.extraerEndpointsConParam(apiUrls);
  try { out.push(...await sondaApi.probarIdor(context, conId, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda IDOR (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarInyeccion(context, conParam, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda de inyección (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarInyeccionRuta(context, conId, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda de inyección en ruta (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarFaltaAuth(context, conId, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda de falta de auth (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarCors(context, [url, ...apiUrls], log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda CORS (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarBfla(context, url, apiUrls, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda BFLA (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarLfi(context, conParam, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda LFI (' + e.message + ')'); }
  try { out.push(...await sondaApi.probarGraphql(context, url, apiUrls, log, authHeader)); }
  catch (e) { log.push('Agente: fallo en sonda GraphQL (' + e.message + ')'); }
  // Las sondas que ESCRIBEN: solo si el usuario lo activa explícitamente (opt-in).
  if (opciones.probarEscritura === true) {
    try { out.push(...await sondaApi.probarMassAssignment(context, conId, log, authHeader)); }
    catch (e) { log.push('Agente: fallo en sonda mass assignment (' + e.message + ')'); }
    try { out.push(...await sondaApi.probarRegistroMass(context, url, log)); }
    catch (e) { log.push('Agente: fallo en sonda registro/mass assignment (' + e.message + ')'); }
  }
  return out;
}

// --- Sondeo ACOTADO de rutas sensibles / descubrimiento de API (GET same-origin) ---
async function sondearRutas(context, baseOrigin, log) {
  const out = [];
  const origen = (() => { try { return new URL(baseOrigin).origin; } catch (e) { return baseOrigin; } })();
  for (const ruta of RUTAS_SONDA) {
    const url = origen + ruta;
    try {
      const r = await context.request.get(url, { maxRedirects: 0, timeout: 12000 });
      const st = r.status();
      if (st < 200 || st >= 400) continue;      // solo respuestas servidas de verdad
      const headers = r.headers();
      const ct = headers['content-type'] || '';
      // Una SPA devuelve su index.html (text/html) para cualquier ruta inexistente. Eso NO es
      // ni el fichero sensible ni una API: es el catch-all. Si llega html, la ruta "no está".
      if (/text\/html/i.test(ct)) continue;
      let cuerpo = '';
      try { cuerpo = (await r.body()).slice(0, 256 * 1024).toString('utf8'); } catch (e) { /* noop */ }
      const hz = se.revisarRespuesta({ url, status: st, headers, cuerpo, contentType: ct });
      for (const f of hz) out.push({ ...f, pagina: url });
      // Descubrimiento de superficie de API: solo si devolvió algo tipo documento de API (JSON),
      // no el html de la SPA (ya filtrado arriba).
      if (/(swagger|openapi|api-docs|graphql|\/rest|\/api|actuator)/i.test(ruta) && st === 200 && /json|yaml|yml/i.test(ct)) {
        out.push({
          area: 'seguridad', severidad: 'baja', pagina: url,
          titulo: 'Superficie de API expuesta: ' + ruta,
          detalle: 'Responde 200 OK en ' + url + ' (' + ct + '). Punto de entrada para probar IDOR, autenticación y autorización a mano.',
          sugerencia: 'Revisar que cada endpoint exige autenticación y comprueba la autorización por recurso.',
        });
      }
    } catch (e) { /* ruta no accesible: normal, se ignora */ }
  }
  if (out.length) log.push('Agente: sondeo de rutas → ' + out.length + ' hallazgo(s).');
  return out;
}

// Colapsa los hallazgos de configuración GLOBAL del sitio (ambito:'sitio' — cabeceras y cookies):
// el mismo fallo se repite en cada página, así que se junta en UNA entrada por título con el número
// de páginas afectadas. Reduce informes de cientos de líneas a las ~pocas cosas reales que arreglar.
function colapsarPorSitio(hallazgos) {
  const grupos = new Map(); // titulo -> { base, paginas:Set }
  const otros = [];
  for (const f of hallazgos) {
    if (f.ambito === 'sitio') {
      const g = grupos.get(f.titulo) || { base: f, paginas: new Set() };
      if (f.pagina) g.paginas.add(f.pagina);
      grupos.set(f.titulo, g);
    } else {
      otros.push(f);
    }
  }
  const colapsados = [];
  for (const { base, paginas } of grupos.values()) {
    const f = { ...base };
    delete f.ambito;
    const n = paginas.size;
    if (n > 1) {
      f.detalle = base.detalle + ' Afecta a ' + n + ' páginas (es configuración global del servidor: se arregla una vez para todo el sitio).';
      f.pagina = 'todo el sitio · ' + n + ' páginas';
    }
    colapsados.push(f);
  }
  return [...otros, ...colapsados];
}

function consolidar(hallazgos) {
  // dedup por título + detalle + página
  const vistos = new Set();
  const unicos = [];
  for (const f of hallazgos) {
    const clave = f.titulo + '|' + f.detalle + '|' + (f.pagina || '');
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    unicos.push(f);
  }
  const orden = { alta: 0, media: 1, baja: 2 };
  unicos.sort((a, b) => (orden[a.severidad] - orden[b.severidad]));
  const cuenta = (campo, valor) => unicos.filter(x => x[campo] === valor).length;
  const resumen = {
    total: unicos.length,
    alta: cuenta('severidad', 'alta'), media: cuenta('severidad', 'media'), baja: cuenta('severidad', 'baja'),
    porArea: {
      seguridad: cuenta('area', 'seguridad'), accesibilidad: cuenta('area', 'accesibilidad'),
      rendimiento: cuenta('area', 'rendimiento'), calidad: cuenta('area', 'calidad'),
    },
  };
  return { hallazgos: unicos, resumen };
}

// --- entrada principal; la ruta pasa un navegador ya lanzado por motor.lanzarNavegador() ---
// User-Agent identificable: muchos programas (GitHub, Visa, Acronis) piden poder distinguir
// el tráfico de investigación. `contacto` lo pone el usuario (p. ej. su alias de HackerOne);
// si va vacío, el UA sigue siendo identificable pero sin datos personales.
function construirUserAgent(contacto) {
  const base = 'jonamk6gti-cazador/1.0 (+https://github.com/jonamk6gti/busca_bugs; investigacion-seguridad autorizada';
  const c = (contacto == null ? '' : String(contacto)).trim().replace(/[\r\n]+/g, ' ').slice(0, 120);
  return base + (c ? '; contacto: ' + c : '') + ')';
}

// Cabeceras extra. Algunos programas (Epic Games) exigen una cabecera para identificar el
// tráfico de investigación: X-Bug-Bounty: Hackerone-<usuario>. Solo se envía si el usuario
// marca la casilla y pone su usuario de HackerOne.
function construirCabeceras(opciones = {}) {
  const h = {};
  const user = (opciones.hackerOneUser == null ? '' : String(opciones.hackerOneUser)).trim().replace(/[\r\n]+/g, '').slice(0, 80);
  if (opciones.cabeceraBugBounty === true && user) {
    h['X-Bug-Bounty'] = 'Hackerone-' + user;
  }
  return h;
}

// Throttle: espacia las peticiones de las sondas activas al menos `minMs` entre sí (p. ej. 1000 => ≤1 req/s).
// El `context.request` de Playwright NO pasa por context.route, así que envolvemos sus métodos.
function aplicarThrottle(context, minMs) {
  const ms = Math.max(0, Number(minMs) || 0);
  if (!ms || !context || !context.request) return ms;
  let ultimo = 0;
  let cadena = Promise.resolve();
  const turno = () => {
    cadena = cadena.then(async () => {
      const espera = ultimo + ms - Date.now();
      if (espera > 0) await new Promise(r => setTimeout(r, espera));
      ultimo = Date.now();
    });
    return cadena;
  };
  const req = context.request;
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch']) {
    if (typeof req[m] === 'function') {
      const orig = req[m].bind(req);
      req[m] = async (...args) => { await turno(); return orig(...args); };
    }
  }
  return ms;
}

async function ejecutar({ browser, url, loginUrl, user, password, selectoresLogin, opciones = {}, log = [], onProgreso, triaje }) {
  const profundidad = Math.max(0, Math.min(3, Number(opciones.profundidad) || 1));
  const maxPag = Math.max(1, Math.min(20, Number(opciones.maxPaginas) || 8));
  const restringirRuta = opciones.restringirRuta !== false;
  const sondear = opciones.sondearRutas !== false;
  const probarApi = opciones.ejercitarApi !== false;

  let baseOrigin = '';
  try { baseOrigin = new URL(url).origin; } catch (e) { /* noop */ }

  const minIntervaloMs = Math.max(0, Math.min(10000, Number(opciones.minIntervaloMs) || 0));
  const cabeceras = construirCabeceras(opciones);
  const ctxOpts = { userAgent: construirUserAgent(opciones.contacto) };
  if (Object.keys(cabeceras).length) ctxOpts.extraHTTPHeaders = cabeceras;
  const context = await browser.newContext(ctxOpts);
  const throttleMs = aplicarThrottle(context, minIntervaloMs);
  if (throttleMs) log.push('Agente: modo educado — límite de 1 petición cada ' + throttleMs + ' ms en las sondas activas.');
  if (cabeceras['X-Bug-Bounty']) log.push('Agente: enviando cabecera X-Bug-Bounty: ' + cabeceras['X-Bug-Bounty'] + ' en todas las peticiones.');
  if (loginUrl && user && password) {
    const loginPage = await context.newPage();
    await motor.intentarLogin(loginPage, loginUrl, user, password, log, selectoresLogin);
    await loginPage.close();
  }

  log.push('Agente: recolectando URLs (profundidad ' + profundidad + ', máx ' + maxPag + ')…');
  const { encontradas: urls, candidatosRedirect } = await recolectarUrls(context, url, { profundidad, maxPag, restringirRuta }, log);
  log.push('Agente: ' + urls.length + ' página(s) a auditar' + (candidatosRedirect.length ? ', ' + candidatosRedirect.length + ' candidato(s) a redirect' : '') + '.');

  const { paginas, hallazgos } = await auditarPaginas(context, urls, log, onProgreso);

  // Comprobaciones activas (solo contra el host objetivo, que es autorizado).
  if (candidatosRedirect.length) {
    try { hallazgos.push(...await confirmarRedirects(context, candidatosRedirect, log)); }
    catch (e) { log.push('Agente: fallo confirmando redirects (' + e.message + ')'); }
  }
  if (sondear && baseOrigin) {
    try { hallazgos.push(...await sondearRutas(context, baseOrigin, log)); }
    catch (e) { log.push('Agente: fallo en el sondeo de rutas (' + e.message + ')'); }
  }
  if (probarApi && baseOrigin) {
    try { hallazgos.push(...await ejercitarApi(context, url, log, { probarEscritura: opciones.probarEscritura === true })); }
    catch (e) { log.push('Agente: fallo ejercitando la API (' + e.message + ')'); }
  }

  // quita el ruido de iframes/recursos de terceros (widgets de Google, etc.) antes de consolidar
  let baseHost = ''; try { baseHost = new URL(url).host; } catch (e) { /* noop */ }
  const sinTerceros = hallazgos.filter(f => !hallazgoDeTercero(f, baseHost));
  const descartados = hallazgos.length - sinTerceros.length;
  if (descartados > 0) log.push('Agente: ' + descartados + ' hallazgo(s) de iframes/recursos de terceros descartados.');

  // colapsa los fallos de configuración global (cabeceras/cookies) repetidos en cada página
  const antesColapso = sinTerceros.length;
  const colapsados = colapsarPorSitio(sinTerceros);
  if (antesColapso - colapsados.length > 0) log.push('Agente: ' + (antesColapso - colapsados.length) + ' hallazgo(s) de config del sitio colapsados (cabeceras/cookies).');

  const { hallazgos: consolidados, resumen } = consolidar(colapsados);
  await context.close();

  let analisisIA = null;
  if (triaje && consolidados.length) {
    try { analisisIA = await triaje(consolidados, { url, resumen }); }
    catch (e) { log.push('Agente: la IA no pudo priorizar (' + e.message + ')'); }
  }

  return {
    ok: true, tipo: 'agente', timestamp: new Date().toISOString(),
    urlSolicitada: url, titulo: 'Agente de seguridad — ' + url,
    log, resumen, hallazgos: consolidados, paginas, analisisIA,
  };
}

module.exports = { ejecutar, recolectarUrls, auditarPaginas, consolidar, colapsarPorSitio, confirmarRedirects, sondearRutas, recolectarApiUrls, ejercitarApi, hallazgoDeTercero, construirUserAgent, aplicarThrottle, construirCabeceras };
