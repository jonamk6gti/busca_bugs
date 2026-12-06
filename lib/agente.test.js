// Test de los helpers de "modo educado" de agente.js (User-Agent y throttle).
// Ejecutar:  node lib/agente.test.js
const agente = require('./agente');

let ok = 0, fail = 0;
function comprobar(nombre, cond) {
  if (cond) { ok++; console.log('  OK  ' + nombre); }
  else { fail++; console.log('  FAIL ' + nombre); }
}

// --- construirUserAgent ---
const uaVacio = agente.construirUserAgent();
comprobar('UA sin contacto: es identificable', /jonamk6gti-cazador/.test(uaVacio) && /investigacion-seguridad/.test(uaVacio));
comprobar('UA sin contacto: no añade "contacto:"', !/contacto:/.test(uaVacio));
const uaCon = agente.construirUserAgent('yo@wearehackerone.com');
comprobar('UA con contacto: lo incluye', /contacto: yo@wearehackerone\.com/.test(uaCon));
comprobar('UA con contacto: cierra el paréntesis', uaCon.trim().endsWith(')'));
const uaSalto = agente.construirUserAgent('linea1\nlinea2\r\nlinea3');
comprobar('UA: elimina saltos de línea (no rompe cabecera)', !/[\r\n]/.test(uaSalto));
const uaLargo = agente.construirUserAgent('x'.repeat(500));
comprobar('UA: recorta un contacto excesivamente largo', uaLargo.length < 250);

// --- construirCabeceras (X-Bug-Bounty) ---
comprobar('cabecera: desactivada no añade nada', Object.keys(agente.construirCabeceras({ hackerOneUser: 'jonamk6gti' })).length === 0);
comprobar('cabecera: activada sin usuario no añade nada', Object.keys(agente.construirCabeceras({ cabeceraBugBounty: true })).length === 0);
comprobar('cabecera: activada con usuario añade X-Bug-Bounty', agente.construirCabeceras({ cabeceraBugBounty: true, hackerOneUser: 'jonamk6gti' })['X-Bug-Bounty'] === 'Hackerone-jonamk6gti');
comprobar('cabecera: limpia saltos de línea del usuario', !/[\r\n]/.test(agente.construirCabeceras({ cabeceraBugBounty: true, hackerOneUser: 'ab\r\ncd' })['X-Bug-Bounty']));

// --- aplicarThrottle ---
function reqFalso() {
  const llamadas = [];
  const hacer = (m) => (...args) => { llamadas.push({ m, t: Date.now() }); return Promise.resolve({ ok: true }); };
  return { llamadas, get: hacer('get'), post: hacer('post'), put: hacer('put'), patch: hacer('patch'), delete: hacer('delete'), head: hacer('head'), fetch: hacer('fetch') };
}

(async () => {
  // ms = 0: no envuelve, devuelve 0
  const ctx0 = { request: reqFalso() };
  const getOriginal = ctx0.request.get;
  const r0 = agente.aplicarThrottle(ctx0, 0);
  comprobar('throttle 0: devuelve 0', r0 === 0);
  comprobar('throttle 0: no toca los métodos', ctx0.request.get === getOriginal);

  // ms > 0: espacia las peticiones en serie
  const MS = 80;
  const ctx = { request: reqFalso() };
  const r = agente.aplicarThrottle(ctx, MS);
  comprobar('throttle >0: devuelve el intervalo', r === MS);
  const t0 = Date.now();
  await ctx.request.get('a');
  await ctx.request.post('b');
  await ctx.request.get('c');
  const total = Date.now() - t0;
  // 3 peticiones en serie: al menos 2 intervalos de espera entre ellas.
  comprobar('throttle >0: 3 peticiones en serie tardan >= 2 intervalos', total >= MS * 2 - 15);
  comprobar('throttle >0: ejecuta todas las peticiones', ctx.request.llamadas.length === 3);

  console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
