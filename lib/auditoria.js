// === auditoria.js ===
// Auditoría de UNA página de cualquier aplicación web, sin flujos ni selectores propios de la app:
//   seguridad     cabeceras HTTP, cookies, HTTPS, contenido mixto, formularios y enlaces inseguros
//   accesibilidad motor axe-core (WCAG) sobre la página y sus iframes
//   rendimiento   tiempos de carga, cantidad y peso de recursos, DOM
//   calidad       errores de consola/JS, requests fallidos, respuestas 4xx/5xx, imágenes rotas, título, viewport
// Devuelve una lista de hallazgos con severidad (alta/media/baja) y el detalle de cada área.

const fs = require('fs');
const seguridadExtra = require('./seguridadExtra');

const AXE_JS = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

// cuántas respuestas y cuánto de cada una se leen para las reglas de cuerpo (secretos, PII, errores…)
const MAX_RESP_CUERPO = 50;
const MAX_BYTES_CUERPO = 512 * 1024;
const TIPO_TEXTO = /text\/|application\/(json|javascript|xml|.*\+json)/i;
let AXE_ES = null; // traducción oficial de axe (los textos de las reglas salen en español); si faltara, quedan en inglés
try { AXE_ES = JSON.parse(fs.readFileSync(require.resolve('axe-core/locales/es.json'), 'utf8')); } catch (e) { /* sin traducción */ }
const COOKIE_DE_SESION = /sess|sid|token|auth|login|jwt|remember/i;
const SEVERIDAD_AXE = { critical: 'alta', serious: 'alta', moderate: 'media', minor: 'baja' };

function h(area, severidad, titulo, detalle, sugerencia) {
  return { area, severidad, titulo, detalle, sugerencia: sugerencia || null };
}

function revisarCabeceras(cab, esHttps) {
  const out = [];
  const csp = cab['content-security-policy'] || '';
  if (!csp) out.push(h('seguridad', 'baja', 'Sin Content-Security-Policy', 'La respuesta no envía la cabecera CSP, que limita desde dónde puede cargar scripts la página y frena buena parte de los ataques XSS.', 'Añadir Content-Security-Policy (se puede empezar en modo report-only).'));
  if (!cab['x-frame-options'] && !/frame-ancestors/i.test(csp)) out.push(h('seguridad', 'baja', 'La página se puede incrustar en un iframe ajeno (clickjacking)', 'No hay X-Frame-Options ni CSP frame-ancestors.', 'Enviar X-Frame-Options: SAMEORIGIN o CSP frame-ancestors \'self\'.'));
  if (!/nosniff/i.test(cab['x-content-type-options'] || '')) out.push(h('seguridad', 'baja', 'Falta X-Content-Type-Options: nosniff', 'El navegador puede "adivinar" el tipo de los archivos y ejecutar contenido no esperado.', 'Enviar X-Content-Type-Options: nosniff.'));
  if (!cab['referrer-policy']) out.push(h('seguridad', 'baja', 'Falta Referrer-Policy', 'Las URLs de la app (con posibles identificadores) pueden filtrarse en la cabecera Referer hacia sitios externos.', 'Enviar Referrer-Policy: strict-origin-when-cross-origin.'));
  if (esHttps && !cab['strict-transport-security']) out.push(h('seguridad', 'baja', 'Falta Strict-Transport-Security (HSTS)', 'Sin HSTS el navegador puede aceptar una primera conexión sin cifrar.', 'Enviar Strict-Transport-Security: max-age=31536000.'));
  if (!cab['permissions-policy']) out.push(h('seguridad', 'baja', 'Falta Permissions-Policy', 'No se restringe el acceso a cámara, micrófono, geolocalización, etc.', 'Enviar Permissions-Policy con solo lo necesario.'));
  if (/\d/.test(cab['server'] || '')) out.push(h('seguridad', 'baja', 'La cabecera Server revela la versión del software', 'Server: ' + cab['server'], 'Ocultar la versión en la configuración del servidor.'));
  if (cab['x-powered-by']) out.push(h('seguridad', 'baja', 'X-Powered-By revela la tecnología del servidor', 'X-Powered-By: ' + cab['x-powered-by'], 'Quitar la cabecera X-Powered-By.'));
  return out;
}

function revisarCookies(cookies, esHttps) {
  const out = [];
  for (const c of cookies) {
    const sesion = COOKIE_DE_SESION.test(c.name);
    if (!c.httpOnly) out.push(h('seguridad', sesion ? 'media' : 'baja', 'Cookie "' + c.name + '" sin HttpOnly', 'Un script de la página puede leerla' + (sesion ? ' (parece una cookie de sesión: si hay un XSS, se roba la sesión)' : '') + '.', 'Marcarla HttpOnly.'));
    if (esHttps && !c.secure) out.push(h('seguridad', sesion ? 'media' : 'baja', 'Cookie "' + c.name + '" sin Secure', 'Puede viajar por una conexión sin cifrar.', 'Marcarla Secure.'));
    if (c.sameSite === 'None' && !c.secure) out.push(h('seguridad', 'baja', 'Cookie "' + c.name + '" sin SameSite restringido', 'Sin SameSite=Lax/Strict se envía en peticiones entre sitios (riesgo CSRF).', 'Usar SameSite=Lax o Strict.'));
  }
  return out;
}

// axe-core en la página y en cada iframe accesible (las pantallas de esta app viven dentro de un iframe)
async function correrAxe(page) {
  const violaciones = [];
  const origen = new URL(page.url()).origin;
  for (const f of page.frames()) {
    if (!f.url() || f.url() === 'about:blank') continue;
    try {
      await f.evaluate(AXE_JS); // evaluate no lo bloquea la CSP de la app (a diferencia de inyectar un <script>)
      if (AXE_ES) await f.evaluate(loc => window.axe.configure({ locale: loc }), AXE_ES);
      const r = await f.evaluate(async () => {
        const x = await window.axe.run(document, { resultTypes: ['violations'] });
        return x.violations.map(v => ({
          id: v.id, impacto: v.impact, ayuda: v.help, url: v.helpUrl, nodos: v.nodes.length,
          ejemplo: v.nodes[0] ? ((v.nodes[0].target || []).join(' ') + ' → ' + (v.nodes[0].html || '').replace(/\s+/g, ' ').slice(0, 130)) : '',
        }));
      });
      r.forEach(v => violaciones.push({ ...v, frame: f === page.mainFrame() ? 'página' : f.url().replace(origen, '') }));
    } catch (e) { /* frame de otro origen o destruido: se omite */ }
  }
  return violaciones;
}

async function auditar(page, url, log) {
  const consola = [], errJs = [], reqFallidos = [], respError = [], http = [];
  page.on('console', m => { if (m.type() === 'error') consola.push(m.text()); });
  page.on('pageerror', e => errJs.push(String(e)));
  page.on('requestfailed', r => reqFallidos.push({ url: r.url(), error: (r.failure() || {}).errorText || 'desconocido' }));
  page.on('response', r => { if (r.status() >= 400) respError.push({ url: r.url(), status: r.status() }); });
  page.on('request', r => { if (r.url().startsWith('http:')) http.push(r.url()); });

  // --- recogida de tráfico para seguridadExtra (URLs pedidas + cuerpos de respuestas de texto) ---
  const urlsPedidas = [];
  const cuerposProm = [];
  page.on('request', r => { urlsPedidas.push(r.url()); });
  page.on('response', r => {
    if (cuerposProm.length >= MAX_RESP_CUERPO) return;
    const tipo = (r.headers()['content-type'] || '');
    if (!TIPO_TEXTO.test(tipo)) return;
    cuerposProm.push((async () => {
      try {
        const buf = await r.body();
        const cuerpo = buf.slice(0, MAX_BYTES_CUERPO).toString('utf8');
        return { url: r.url(), status: r.status(), headers: r.headers(), cuerpo, contentType: tipo, esHtml: /text\/html/i.test(tipo) };
      } catch (e) { return null; }
    })());
  });

  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // Las webs grandes nunca llegan a "networkidle" (analítica/anuncios): margen breve, sin bloquear.
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(1500); // margen para contenido cargado por AJAX / iframes
  const urlFinal = page.url();
  const esHttps = urlFinal.startsWith('https:');
  const hallazgos = [];

  // ---- seguridad ----
  const cabeceras = resp ? resp.headers() : {};
  if (!esHttps) {
    let hostF = ''; try { hostF = new URL(urlFinal).hostname; } catch (e) { /* noop */ }
    const local = seguridadExtra.esHostLocal(hostF);
    hallazgos.push(h('seguridad', local ? 'baja' : 'alta', 'La página no usa HTTPS',
      'La conexión viaja sin cifrar: usuario, contraseña y sesión pueden interceptarse.'
        + (local ? ' (Entorno local/privado: aceptable en un lab, pero en producción debe ir por HTTPS.)' : ''),
      'Servir la aplicación solo por HTTPS.'));
  }
  // Cabeceras y cookies son configuración GLOBAL del servidor: el mismo fallo sale en todas las
  // páginas. Se marcan con ambito:'sitio' para que el agente los colapse en una sola entrada.
  hallazgos.push(...revisarCabeceras(cabeceras, esHttps).map(f => ({ ...f, ambito: 'sitio' })));
  const cookies = await page.context().cookies(urlFinal);
  hallazgos.push(...revisarCookies(cookies, esHttps).map(f => ({ ...f, ambito: 'sitio' })));
  if (esHttps && http.length) hallazgos.push(h('seguridad', 'media', 'Contenido mixto: recursos cargados por HTTP dentro de una página HTTPS', http.length + ' recurso(s), ej.: ' + http.slice(0, 3).join(', '), 'Cargar todos los recursos por HTTPS.'));

  // reglas extra (seguridadExtra): secretos, PII, IDOR, token en URL, open redirect, CORS, errores, rutas sensibles, XSS reflejado
  try {
    const respuestas = (await Promise.all(cuerposProm)).filter(Boolean);
    let origenPagina = '';
    try { origenPagina = new URL(urlFinal).origin; } catch (e) { /* noop */ }
    // Host objetivo = el de la URL que se pidió auditar (NO urlFinal: si hubo un redirect
    // fuera del dominio, urlFinal sería el externo y acabaríamos auditando otra web).
    let hostObjetivo = '';
    try { hostObjetivo = new URL(url).host; } catch (e) { /* noop */ }
    if (hostObjetivo) { try { if (new URL(urlFinal).host !== hostObjetivo) log.push('Auditoría: la página redirigió fuera del dominio (' + urlFinal + '); se analiza solo lo de ' + hostObjetivo + '.'); } catch (e) { /* noop */ } }
    const extra = seguridadExtra.analizarTrafico({
      urls: Array.from(new Set([urlFinal, ...urlsPedidas])),
      respuestas,
      origenPagina,
      hostObjetivo,
    });
    hallazgos.push(...extra);
  } catch (e) {
    log.push('seguridadExtra: ' + e.message);
  }

  const dom = await page.evaluate(() => ({
    nodos: document.getElementsByTagName('*').length,
    titulo: document.title,
    lang: document.documentElement.lang,
    viewport: !!document.querySelector('meta[name=viewport]'),
    imgRotas: Array.from(document.images).filter(i => i.complete && i.naturalWidth === 0 && i.src).map(i => i.src).slice(0, 10),
    blankSinRel: Array.from(document.querySelectorAll('a[target=_blank]')).filter(a => !/noopener|noreferrer/.test(a.rel || '')).length,
    formsInseguros: Array.from(document.querySelectorAll('form')).filter(f => /^http:/i.test(f.getAttribute('action') || '')).length,
    passwordEnPagina: !!document.querySelector('input[type=password]'),
  }));
  if (!esHttps && dom.passwordEnPagina) hallazgos.push(h('seguridad', 'alta', 'Hay un campo de contraseña en una página sin HTTPS', 'Las credenciales se enviarían sin cifrar.', 'Servir el login por HTTPS.'));
  if (esHttps && dom.formsInseguros) hallazgos.push(h('seguridad', 'alta', 'Formularios que envían los datos por HTTP', dom.formsInseguros + ' formulario(s) con action http://', 'Usar action con HTTPS.'));
  if (dom.blankSinRel) hallazgos.push(h('seguridad', 'baja', 'Enlaces con target="_blank" sin rel="noopener"', dom.blankSinRel + ' enlace(s): la página abierta puede controlar la ventana de origen.', 'Añadir rel="noopener noreferrer".'));

  // ---- accesibilidad ----
  const violaciones = await correrAxe(page);
  for (const v of violaciones) {
    hallazgos.push(h('accesibilidad', SEVERIDAD_AXE[v.impacto] || 'baja', v.ayuda, v.nodos + ' elemento(s) en ' + v.frame + ' — regla "' + v.id + '" — ej.: ' + v.ejemplo, v.url));
  }

  // ---- rendimiento ----
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return n ? { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), carga: Math.round(n.loadEventEnd), bytes: n.transferSize || n.encodedBodySize || 0 } : null;
  });
  const recursos = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ url: r.name, tipo: r.initiatorType, ms: Math.round(r.duration), bytes: r.transferSize || r.encodedBodySize || 0 })));
  const pesoTotal = recursos.reduce((a, r) => a + r.bytes, 0);
  if (nav) {
    if (nav.ttfb > 800) hallazgos.push(h('rendimiento', nav.ttfb > 2000 ? 'alta' : 'media', 'Respuesta inicial lenta (TTFB ' + nav.ttfb + ' ms)', 'El servidor tarda en enviar el primer byte.', 'Revisar la lógica del servidor, la base de datos y el caché.'));
    if (nav.carga > 3000) hallazgos.push(h('rendimiento', nav.carga > 6000 ? 'alta' : 'media', 'Carga completa lenta (' + nav.carga + ' ms)', 'La página tarda en terminar de cargar.', 'Reducir recursos, comprimir y diferir lo no crítico.'));
  }
  if (recursos.length > 100) hallazgos.push(h('rendimiento', 'baja', 'Muchas peticiones (' + recursos.length + ')', 'Cada petición añade latencia.', 'Agrupar o diferir recursos.'));
  if (pesoTotal > 3 * 1024 * 1024) hallazgos.push(h('rendimiento', 'media', 'Página pesada (' + (pesoTotal / 1048576).toFixed(1) + ' MB transferidos)', 'Peso total de los recursos.', 'Comprimir imágenes y minificar JS/CSS.'));
  const lentos = recursos.filter(r => r.ms > 2000).sort((a, b) => b.ms - a.ms);
  if (lentos.length) hallazgos.push(h('rendimiento', 'baja', lentos.length + ' recurso(s) tardan más de 2 s', lentos.slice(0, 3).map(r => r.url.slice(0, 90) + ' (' + r.ms + ' ms)').join(' · '), null));
  if (dom.nodos > 3000) hallazgos.push(h('rendimiento', 'media', 'DOM muy grande (' + dom.nodos + ' elementos)', 'Un DOM grande ralentiza el renderizado y el uso de memoria.', 'Paginar o virtualizar las listas largas.'));

  // ---- calidad ----
  if (errJs.length) hallazgos.push(h('calidad', 'alta', errJs.length + ' excepción(es) JavaScript sin capturar', errJs.slice(0, 3).join(' | '), null));
  // ¿Un WAF/Cloudflare está bloqueando el escaneo? (muchos 429 o pantalla de reto). Si es así,
  // los 429/errores/consola no son hallazgos: son el síntoma del bloqueo. Avisamos una vez y
  // ocultamos ese ruido, porque los resultados de la página no son fiables.
  const n429 = respError.filter(r => r.status === 429).length;
  let retoWaf = false;
  try {
    retoWaf = await page.evaluate(() => {
      if (document.querySelector('.cf_challenge_container, #challenge-form, #cf-challenge-running, [class*="cf-challenge"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"]')) return true;
      const t = ((document.title || '') + ' ' + (document.body ? document.body.innerText.slice(0, 400) : '')).toLowerCase();
      return /just a moment|checking your browser|attention required|verify you are human|cf-chl|enable javascript and cookies/.test(t);
    });
  } catch (e) { /* noop */ }
  const bloqueadoWaf = retoWaf || n429 >= 3;
  if (bloqueadoWaf) {
    hallazgos.push(h('calidad', 'media', 'El escaneo fue limitado/bloqueado por el WAF (Cloudflare)',
      (retoWaf ? 'Apareció una pantalla de verificación (Cloudflare/hCaptcha). ' : '') + (n429 ? n429 + ' respuesta(s) 429 (demasiadas peticiones). ' : '') + 'Los resultados de esta página son incompletos y NO fiables; baja el ritmo (modo educado/respetuoso) o pide permiso al programa.',
      'Reducir la frecuencia de peticiones (modo educado) o solicitar al programa que permita herramientas automáticas.'));
  } else {
    if (consola.length) hallazgos.push(h('calidad', 'media', consola.length + ' error(es) en la consola del navegador', consola.slice(0, 3).join(' | ').slice(0, 300), null));
    if (respError.length) hallazgos.push(h('calidad', 'media', respError.length + ' respuesta(s) HTTP 4xx/5xx', respError.slice(0, 4).map(r => r.status + ' ' + r.url.slice(0, 80)).join(' · '), null));
    if (reqFallidos.length) hallazgos.push(h('calidad', 'media', reqFallidos.length + ' petición(es) fallidas', reqFallidos.slice(0, 3).map(r => r.error + ' ' + r.url.slice(0, 80)).join(' · '), null));
  }
  if (dom.imgRotas.length) hallazgos.push(h('calidad', 'media', dom.imgRotas.length + ' imagen(es) rotas', dom.imgRotas.slice(0, 3).join(', '), null));
  if (!dom.titulo.trim()) hallazgos.push(h('calidad', 'baja', 'La página no tiene <title>', 'El título aparece en pestañas, historial y buscadores.', 'Añadir un <title> descriptivo.'));
  if (!dom.viewport) hallazgos.push(h('calidad', 'media', 'Falta <meta name="viewport">', 'La página no se adapta bien a móviles.', 'Añadir <meta name="viewport" content="width=device-width, initial-scale=1">.'));

  const orden = { alta: 0, media: 1, baja: 2 };
  hallazgos.sort((a, b) => orden[a.severidad] - orden[b.severidad]);
  const cuenta = (campo, valor) => hallazgos.filter(x => x[campo] === valor).length;
  const resumen = {
    total: hallazgos.length,
    alta: cuenta('severidad', 'alta'), media: cuenta('severidad', 'media'), baja: cuenta('severidad', 'baja'),
    porArea: { seguridad: cuenta('area', 'seguridad'), accesibilidad: cuenta('area', 'accesibilidad'), rendimiento: cuenta('area', 'rendimiento'), calidad: cuenta('area', 'calidad') },
  };
  log.push('Auditoría de ' + urlFinal + ': ' + resumen.total + ' hallazgo(s) (' + resumen.alta + ' altos, ' + resumen.media + ' medios, ' + resumen.baja + ' bajos)');

  return {
    urlFinal, titulo: dom.titulo, resumen, hallazgos,
    seguridad: { https: esHttps, cabeceras, cookies: cookies.map(c => ({ nombre: c.name, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite })) },
    accesibilidad: { violaciones },
    rendimiento: {
      navegacion: nav, recursos: recursos.length, bytes: pesoTotal, nodosDom: dom.nodos,
      masLentos: recursos.slice().sort((a, b) => b.ms - a.ms).slice(0, 5),
      masPesados: recursos.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 5),
    },
  };
}

module.exports = { auditar, revisarCabeceras, revisarCookies };
