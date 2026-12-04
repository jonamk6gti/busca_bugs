// Test rápido de seguridadExtra.js (funciones puras, sin navegador ni BD).
// Ejecutar:  node lib/seguridadExtra.test.js
const se = require('./seguridadExtra');

let ok = 0, fail = 0;
function comprobar(nombre, cond) {
  if (cond) { ok++; console.log('  OK  ' + nombre); }
  else { fail++; console.log('  FAIL ' + nombre); }
}

// URL: IDOR, token en URL, open redirect
const u = se.revisarUrl('https://app.ejemplo.com/api?user_id=1042&token=abcdef123456&next=https://evil.com');
comprobar('detecta IDOR', u.some(f => /IDOR/.test(f.titulo)));
comprobar('detecta token en URL', u.some(f => /Token\/credencial/.test(f.titulo)));
comprobar('detecta open redirect', u.some(f => /Open Redirect/.test(f.titulo)));

// Respuesta: secreto, tarjeta, error, ruta sensible, CORS
comprobar('detecta secreto AWS', se.revisarRespuesta({ url: 'https://x/c', cuerpo: '{"k":"AKIAIOSFODNN7EXAMPLE"}' }).some(f => /Secreto/.test(f.titulo)));
comprobar('detecta tarjeta', se.revisarRespuesta({ url: 'https://x/w', cuerpo: '4111 1111 1111 1111' }).some(f => /tarjeta/.test(f.titulo)));
comprobar('detecta error SQL', se.revisarRespuesta({ url: 'https://x/s', cuerpo: 'You have an error in your SQL syntax' }).some(f => /stack trace|Error interno/.test(f.titulo)));
comprobar('detecta ruta sensible', se.revisarRespuesta({ url: 'https://x/.env', status: 200, cuerpo: 'SECRET=1' }).some(f => /Ruta sensible/.test(f.titulo)));
comprobar('detecta CORS', se.revisarRespuesta({ url: 'https://x/api', headers: { 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' } }).some(f => /CORS/.test(f.titulo)));

// XSS reflejado
comprobar('detecta XSS reflejado', se.revisarReflejo('https://x/b?q=<script>alert(1)</script>', '<h1><script>alert(1)</script></h1>').length === 1);

// Limpio: no falsos positivos
comprobar('respuesta limpia sin hallazgos', se.revisarRespuesta({ url: 'https://x/ok', status: 200, headers: { 'content-type': 'application/json' }, cuerpo: '{"status":"ok"}' }).length === 0);

// Dedup
const dup = se.analizarTrafico({ urls: ['https://x/a?user_id=5', 'https://x/a?user_id=5'] });
comprobar('deduplica hallazgos repetidos', dup.filter(f => /IDOR/.test(f.titulo)).length === 1);

console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
