// Test de los helpers puros de sondaApi.js (sin red).
// Ejecutar:  node lib/sondaApi.test.js
const s = require('./sondaApi');

let ok = 0, fail = 0;
function comprobar(nombre, cond) {
  if (cond) { ok++; console.log('  OK  ' + nombre); }
  else { fail++; console.log('  FAIL ' + nombre); }
}

// --- extraerEndpointsConId ---
const eps = s.extraerEndpointsConId([
  'https://x/api/Users/42',
  'https://x/rest/basket/3',
  'https://x/p?user_id=7',
  'https://x/assets/main.js',      // segmento no numérico -> fuera
  'https://x/rest/products/search?q=abc', // sin id numérico -> fuera de esta función
]);
comprobar('detecta id en segmento (Users/42)', eps.some(e => e.tipo === 'segmento' && e.valor === '42'));
comprobar('detecta id en segmento (basket/3)', eps.some(e => e.tipo === 'segmento' && e.valor === '3'));
comprobar('detecta id en parámetro (user_id=7)', eps.some(e => e.tipo === 'param' && e.param === 'user_id'));
comprobar('no mete main.js', !eps.some(e => /main\.js/.test(e.url)));

// hueco de id fallido (la app pidió /rest/basket/NaN) -> se prueba igualmente con id=1
const epsNan = s.extraerEndpointsConId(['https://x/rest/basket/NaN']);
comprobar('detecta hueco de id fallido (NaN)', epsNan.some(e => e.tipo === 'segmento' && /\/basket\/\{id\}/.test(e.plantilla) && e.valor === '1'));

// --- extraerEndpointsConParam ---
const epp = s.extraerEndpointsConParam(['https://x/rest/products/search?q=abc', 'https://x/api/Users/1']);
comprobar('detecta endpoint con query', epp.some(e => e.params.includes('q')));
comprobar('ignora endpoint sin query', !epp.some(e => /Users\/1/.test(e.url)));

// --- variantesId ---
const v = s.variantesId('5');
comprobar('variantes excluyen el original', !v.includes(5));
comprobar('variantes incluyen vecinos', v.includes(4) && v.includes(6));
comprobar('variantes acotadas (<=4)', v.length <= 4);

// --- urlConId ---
comprobar('urlConId en segmento', s.urlConId({ tipo: 'segmento', plantilla: 'https://x/api/Users/{id}', valor: '42' }, 7) === 'https://x/api/Users/7');
comprobar('urlConId en parámetro', /user_id=9/.test(s.urlConId({ tipo: 'param', url: 'https://x/p?user_id=7', param: 'user_id', valor: '7' }, 9)));

// --- pareceIdor ---
const base = s.resumirResp(200, '{"a":1,"nombre":"ana"}');
const otro = s.resumirResp(200, '{"a":2,"nombre":"beto"}');   // misma forma, otro contenido
const mismo = s.resumirResp(200, '{"a":1,"nombre":"ana"}');   // idéntico
const noForma = s.resumirResp(200, '{"z":9}');                // otra forma
const err404 = s.resumirResp(404, 'Not found');
comprobar('IDOR: otro recurso del mismo tipo -> sí', s.pareceIdor(base, otro) === true);
comprobar('IDOR: respuesta idéntica -> no', s.pareceIdor(base, mismo) === false);
comprobar('IDOR: otra forma -> no', s.pareceIdor(base, noForma) === false);
comprobar('IDOR: 404 -> no', s.pareceIdor(base, err404) === false);

// --- detectaErrorInyeccion ---
const b = s.resumirResp(200, '{"ok":true}');
const err500 = s.resumirResp(500, 'Internal Server Error');
const errSql = s.resumirResp(200, 'You have an error in your SQL syntax near ...');
comprobar('inyección: 500 nuevo -> sí', s.detectaErrorInyeccion(b, err500) === true);
comprobar('inyección: error SQL nuevo -> sí', s.detectaErrorInyeccion(b, errSql) === true);
comprobar('inyección: SQLITE_ERROR (status 200) -> sí', s.detectaErrorInyeccion(b, s.resumirResp(200, 'Error: SQLITE_ERROR: near ")": syntax error')) === true);
comprobar('inyección: sin cambios -> no', s.detectaErrorInyeccion(b, s.resumirResp(200, '{"ok":true}')) === false);

// --- duenoDe: identificar al propietario del recurso (para confirmar IDOR) ---
comprobar('duenoDe lee UserId dentro de data', s.duenoDe({ status: 'success', data: { id: 7, UserId: 27 } }) === 'UserId=27');
comprobar('duenoDe cae a email si no hay UserId', s.duenoDe({ id: 1, email: 'a@b.c' }) === 'email=a@b.c');
comprobar('duenoDe vacío si no hay campo de dueño', s.duenoDe({ id: 1, nombre: 'x' }) === '');

// --- pareceSinAuth: mismo recurso con y sin token -> falta de autenticación ---
const cA = s.resumirResp(200, '{"id":7,"UserId":27}');
const sA = s.resumirResp(200, '{"id":7,"UserId":27}');
const s401 = s.resumirResp(401, '{"error":"no autorizado"}');
comprobar('sin auth: misma forma con y sin token -> sí', s.pareceSinAuth(cA, sA) === true);
comprobar('sin auth: 401 sin token -> no', s.pareceSinAuth(cA, s401) === false);

// --- evaluarCors: ¿la configuración CORS deja leer la respuesta a un origen arbitrario? ---
const CAN = 'https://canario-cors.example';
comprobar('CORS: refleja origin + credenciales -> alta', s.evaluarCors(CAN, 'true', CAN)?.severidad === 'alta');
comprobar('CORS: refleja origin sin credenciales -> media', s.evaluarCors(CAN, '', CAN)?.severidad === 'media');
comprobar('CORS: Origin null con credenciales -> alta', s.evaluarCors('null', 'true', CAN)?.severidad === 'alta');
comprobar('CORS: Origin null sin credenciales -> media', s.evaluarCors('null', 'false', CAN)?.severidad === 'media');
comprobar('CORS: comodín * (sin credenciales) -> no es fallo', s.evaluarCors('*', '', CAN) === null);
comprobar('CORS: origin propio fijo -> no es fallo', s.evaluarCors('https://app.midominio.com', 'true', CAN) === null);
comprobar('CORS: sin cabecera ACAO -> no es fallo', s.evaluarCors('', 'true', CAN) === null);

// --- corsBajoImpacto: un reflejo de origen solo es grave si expone datos privados ---
comprobar('CORS bajo impacto: endpoint de analítica (/ingest)', s.corsBajoImpacto('https://x/ingest/flags/?v=2', {}, '{"flags":{}}') === true);
comprobar('CORS bajo impacto: cabecera de PostHog', s.corsBajoImpacto('https://x/api/d', { 'x-posthog-rate-limit-warning': '1' }, '{"a":1}') === true);
comprobar('CORS bajo impacto: respuesta no autenticada', s.corsBajoImpacto('https://x/api/me', {}, '{"isAuthenticated":false}') === true);
comprobar('CORS bajo impacto: cuerpo vacío', s.corsBajoImpacto('https://x/api/x', {}, '{}') === true);
comprobar('CORS ALTO impacto: datos de usuario reales', s.corsBajoImpacto('https://x/api/account', {}, '{"email":"a@b.c","saldo":1000}') === false);

// --- esFuncionAdmin: ¿la ruta es una función de administración? (candidata a BFLA) ---
comprobar('admin: /api/admin es función admin', s.esFuncionAdmin('https://x/api/admin') === true);
comprobar('admin: /admin/users es función admin', s.esFuncionAdmin('https://x/admin/users') === true);
comprobar('admin: /api/users es función admin', s.esFuncionAdmin('https://x/api/users?page=1') === true);
comprobar('admin: /rest/products no es admin', s.esFuncionAdmin('https://x/rest/products/search?q=a') === false);
comprobar('admin: /rest/basket/1 no es admin', s.esFuncionAdmin('https://x/rest/basket/1') === false);

// --- pareceBfla: ¿la respuesta entrega datos privilegiados reales? ---
comprobar('BFLA: array con elementos -> sí', s.pareceBfla(s.resumirResp(200, '[{"id":1},{"id":2}]')) === true);
comprobar('BFLA: array vacío -> no', s.pareceBfla(s.resumirResp(200, '[]')) === false);
comprobar('BFLA: objeto con claves -> sí', s.pareceBfla(s.resumirResp(200, '{"users":3}')) === true);
comprobar('BFLA: 404 -> no', s.pareceBfla(s.resumirResp(404, '{"error":"x"}')) === false);
comprobar('BFLA: html de SPA (no JSON) -> no', s.pareceBfla(s.resumirResp(200, '<!doctype html><html></html>')) === false);

// --- detectaMassAssignment: el servidor fija a NUESTRO valor un campo privilegiado ---
const iny = { role: 'qa-abc', isAdmin: true };
comprobar('mass: refleja role nuevo -> lo detecta',
  s.detectaMassAssignment({ role: 'user' }, { role: 'qa-abc', isAdmin: true }, iny).includes('role'));
comprobar('mass: isAdmin pasa de false a true -> lo detecta',
  s.detectaMassAssignment({ isAdmin: false }, { isAdmin: true }, iny).includes('isAdmin'));
comprobar('mass: campo que ya tenía nuestro valor -> no cuenta',
  !s.detectaMassAssignment({ role: 'qa-abc' }, { role: 'qa-abc' }, iny).includes('role'));
comprobar('mass: servidor ignora el campo -> no cuenta',
  s.detectaMassAssignment({ role: 'user' }, { role: 'user' }, iny).length === 0);
comprobar('mass: lee dentro de .data (API envuelve)',
  s.detectaMassAssignment({ data: { role: 'user' } }, { data: { role: 'qa-abc', isAdmin: true } }, iny).includes('role'));
comprobar('mass: respuesta sin objeto -> nada', s.detectaMassAssignment({}, null, iny).length === 0);
comprobar('cuerpoMass incluye campos privilegiados y canario',
  (() => { const c = s.cuerpoMass(); return c.isAdmin === true && /^qa-/.test(c.role) && !!c._qaCanario; })());

// --- detectaLfi: firma de /etc/passwd o win.ini en la respuesta ---
comprobar('LFI: /etc/passwd -> detectado', s.detectaLfi('root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin') === true);
comprobar('LFI: win.ini -> detectado', s.detectaLfi('; for 16-bit app support\n[extensions]\n[fonts]') === true);
comprobar('LFI: respuesta normal -> no', s.detectaLfi('{"ok":true,"items":[1,2,3]}') === false);
comprobar('LFI: HTML normal -> no', s.detectaLfi('<html><body>root user profile</body></html>') === false);

// --- introspeccionActiva: ¿GraphQL expone el esquema? ---
comprobar('GraphQL: __schema con tipos -> sí', s.introspeccionActiva({ data: { __schema: { types: [{ name: 'Query' }] } } }) === true);
comprobar('GraphQL: __schema sin tipos -> no', s.introspeccionActiva({ data: { __schema: { types: [] } } }) === false);
comprobar('GraphQL: errores (introspección off) -> no', s.introspeccionActiva({ errors: [{ message: 'introspection disabled' }] }) === false);
comprobar('GraphQL: respuesta vacía -> no', s.introspeccionActiva(null) === false);

// --- cuerpoRegistro: email válido + campos privilegiados canario ---
const reg = s.cuerpoRegistro();
comprobar('registro: email con formato', /@qa-canario\.local$/.test(reg.cuerpo.email));
comprobar('registro: inyecta role e isAdmin', /^qa-/.test(reg.iny.role) && reg.iny.isAdmin === true);
comprobar('registro: role del cuerpo coincide con el inyectado', reg.cuerpo.role === reg.iny.role);
comprobar('registro: detectaMassAssignment pilla el reflejo del alta',
  s.detectaMassAssignment({}, { data: { id: 9, email: reg.cuerpo.email, role: reg.iny.role } }, reg.iny).includes('role'));

// --- campoEnError: el error del servidor nombra un campo privilegiado (caso real Juice Shop) ---
const inyR = { role: 'qa-x', isAdmin: true };
comprobar('campoEnError: errors[{field:role}] -> role',
  s.campoEnError({ message: 'Validation error', errors: [{ field: 'role', message: 'Validation isIn on role failed' }] }, inyR).includes('role'));
comprobar('campoEnError: message nombra role en validación -> role',
  s.campoEnError({ message: 'Validation isIn on role failed' }, inyR).includes('role'));
comprobar('campoEnError: error de email (no privilegiado) -> nada',
  s.campoEnError({ message: 'Validation error', errors: [{ field: 'email', message: 'email must be unique' }] }, inyR).length === 0);
comprobar('campoEnError: éxito sin error -> nada', s.campoEnError({ data: { id: 1 } }, inyR).length === 0);

// --- clavePorHostRuta: /api/users y /api/Users son el MISMO endpoint (dedup BFLA) ---
comprobar('clave: ignora mayúsculas', s.clavePorHostRuta('https://x/api/Users') === s.clavePorHostRuta('https://x/api/users'));
comprobar('clave: ignora barra final', s.clavePorHostRuta('https://x/api/users/') === s.clavePorHostRuta('https://x/api/users'));
comprobar('clave: distingue rutas distintas', s.clavePorHostRuta('https://x/api/users') !== s.clavePorHostRuta('https://x/api/orders'));

// --- hallazgoDeTercero (en agente.js): descarta ruido de iframes de otros hosts ---
const ag = require('./agente');
comprobar('tercero: detalle apunta a Google -> se descarta', ag.hallazgoDeTercero({ detalle: '1 elemento en https://accounts.google.com/gsi/button?x=1' }, 'lamejoroferta.net') === true);
comprobar('tercero: detalle del propio host -> se mantiene', ag.hallazgoDeTercero({ detalle: 'El parámetro q de https://lamejoroferta.net/rest/x devolvió error' }, 'lamejoroferta.net') === false);
comprobar('tercero: detalle sin URL ("en página") -> se mantiene', ag.hallazgoDeTercero({ detalle: '3 elemento(s) en página — regla color-contrast' }, 'lamejoroferta.net') === false);

// --- colapsarPorSitio: junta los fallos de config del sitio repetidos por página ---
const entrada = [
  { area: 'seguridad', severidad: 'media', titulo: 'Sin Content-Security-Policy', detalle: 'No hay CSP.', pagina: 'https://x/', ambito: 'sitio' },
  { area: 'seguridad', severidad: 'media', titulo: 'Sin Content-Security-Policy', detalle: 'No hay CSP.', pagina: 'https://x/a', ambito: 'sitio' },
  { area: 'seguridad', severidad: 'media', titulo: 'Sin Content-Security-Policy', detalle: 'No hay CSP.', pagina: 'https://x/b', ambito: 'sitio' },
  { area: 'seguridad', severidad: 'baja', titulo: 'Cookie "_ga" sin Secure', detalle: 'viaja sin cifrar', pagina: 'https://x/', ambito: 'sitio' },
  { area: 'seguridad', severidad: 'baja', titulo: 'Cookie "_ga" sin Secure', detalle: 'viaja sin cifrar', pagina: 'https://x/a', ambito: 'sitio' },
  { area: 'seguridad', severidad: 'alta', titulo: 'IDOR candidato', detalle: 'ids [2]', pagina: 'https://x/api/Users/1' }, // NO es de sitio
];
const col = ag.colapsarPorSitio(entrada);
comprobar('colapso: 6 hallazgos -> 3 (CSP + cookie + IDOR)', col.length === 3);
comprobar('colapso: la CSP queda una sola vez', col.filter(f => f.titulo === 'Sin Content-Security-Policy').length === 1);
const csp = col.find(f => f.titulo === 'Sin Content-Security-Policy');
comprobar('colapso: la CSP dice "3 páginas"', /3 páginas/.test(csp.pagina));
comprobar('colapso: no se filtra el campo ambito', csp.ambito === undefined);
comprobar('colapso: el IDOR (no-sitio) pasa intacto', col.some(f => f.titulo === 'IDOR candidato' && f.pagina === 'https://x/api/Users/1'));
comprobar('colapso: cookie distinta se mantiene aparte', col.some(f => f.titulo === 'Cookie "_ga" sin Secure'));
const una = ag.colapsarPorSitio([{ titulo: 'Falta Permissions-Policy', detalle: 'd', pagina: 'https://x/', ambito: 'sitio' }]);
comprobar('colapso: una sola página no cambia la página', una[0].pagina === 'https://x/' && una[0].ambito === undefined);

console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
