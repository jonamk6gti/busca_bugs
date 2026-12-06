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

// IDOR: no confundir parámetros que CONTIENEN "id" pero no son IDs (regresión: width -> w-id-th)
const esIdor = (url, key) => se.revisarUrl(url).some(f => /IDOR/.test(f.titulo) && new RegExp('"' + key + '"').test(f.titulo));
comprobar('IDOR: width=640 NO es IDOR (contiene "id" pero es dimensión)', !esIdor('https://x/img?width=640&height=640', 'width'));
comprobar('IDOR: height=640 NO es IDOR', !esIdor('https://x/img?width=640&height=640', 'height'));
comprobar('IDOR: page=2 NO es IDOR', !esIdor('https://x/l?page=2', 'page'));
comprobar('IDOR: username=123 NO es IDOR', !esIdor('https://x/u?username=123', 'username'));
comprobar('IDOR: userId=5 SÍ es IDOR', esIdor('https://x/u?userId=5', 'userId'));
comprobar('IDOR: product_id=10 SÍ es IDOR', esIdor('https://x/p?product_id=10', 'product_id'));
comprobar('IDOR: id=7 SÍ es IDOR', esIdor('https://x/p?id=7', 'id'));

// Respuesta: secreto, tarjeta, error, ruta sensible, CORS
comprobar('detecta secreto AWS', se.revisarRespuesta({ url: 'https://x/c', cuerpo: '{"k":"AKIAIOSFODNN7EXAMPLE"}' }).some(f => /Secreto/.test(f.titulo)));
comprobar('detecta tarjeta (Luhn válido)', se.revisarRespuesta({ url: 'https://x/w', cuerpo: '4111 1111 1111 1111' }).some(f => /tarjeta/.test(f.titulo)));
comprobar('detecta error SQL', se.revisarRespuesta({ url: 'https://x/s', cuerpo: 'You have an error in your SQL syntax' }).some(f => /stack trace|Error interno/.test(f.titulo)));
comprobar('detecta ruta sensible', se.revisarRespuesta({ url: 'https://x/.env', status: 200, cuerpo: 'SECRET=1' }).some(f => /Ruta sensible/.test(f.titulo)));
comprobar('detecta CORS comodín + credenciales', se.revisarRespuesta({ url: 'https://x/api', headers: { 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' } }).some(f => /CORS/.test(f.titulo)));
// Reflejar tu PROPIO origen con credenciales es normal: NO debe marcarse (lo cazaba como FP antes).
comprobar('CORS del propio origen no es falso positivo', !se.revisarRespuesta({ url: 'https://x/api', headers: { 'access-control-allow-origin': 'https://x', 'access-control-allow-credentials': 'true' }, origenPagina: 'https://x' }).some(f => /CORS/.test(f.titulo)));

// XSS reflejado
comprobar('detecta XSS reflejado', se.revisarReflejo('https://x/b?q=<script>alert(1)</script>', '<h1><script>alert(1)</script></h1>').length === 1);

// Limpio: no falsos positivos
comprobar('respuesta limpia sin hallazgos', se.revisarRespuesta({ url: 'https://x/ok', status: 200, headers: { 'content-type': 'application/json' }, cuerpo: '{"status":"ok"}' }).length === 0);

// --- ANTI-RUIDO: bundles estáticos ---
// Un bundle JS con "password" y una secuencia de 16 dígitos NO debe disparar las heurísticas débiles.
const bundle = se.revisarRespuesta({ url: 'https://x/main.js', contentType: 'application/javascript', cuerpo: 'var password="abc";var n=4111111111111111;function ssn(){}' });
comprobar('bundle JS no genera falsos positivos', !bundle.some(f => /tarjeta|Dato sensible/.test(f.titulo)));
// ...pero un secreto REAL (AWS) con formato de clave SÍ se detecta aunque esté en un bundle.
comprobar('secreto real en bundle sí se detecta', se.revisarRespuesta({ url: 'https://x/app.js', contentType: 'application/javascript', cuerpo: 'const k="AKIAIOSFODNN7EXAMPLE";' }).some(f => /Secreto/.test(f.titulo)));
// --- claves de CLIENTE públicas: se marcan aparte (no como "secreto crítico") ---
const aiza = se.revisarRespuesta({ url: 'https://x/app.js', contentType: 'application/javascript', cuerpo: 'const k="AIzaSyA1234567890123456789012345678901234";' });
comprobar('clave Google de cliente no se marca como "Secreto"', !aiza.some(f => /⚠ Secreto/.test(f.titulo)));
comprobar('clave Google de cliente sí sale como clave de cliente (baja)', aiza.some(f => /cliente/i.test(f.titulo) && f.severidad === 'baja'));
// phc_ de PostHog como valor de api_key NO debe marcarse como dato sensible (es público por diseño).
comprobar('clave pública phc_ (PostHog) no es dato sensible', !se.revisarRespuesta({ url: 'https://x/c', contentType: 'application/json', cuerpo: '{"api_key":"phc_MpZgIEG9756ZQ4HC3QWokEz80FgeZyI5aOrWQ4jO2F7"}' }).some(f => /Dato sensible/.test(f.titulo)));
// Un .css con la palabra "credit-card" (nombre de clase) no debe marcar nada.
comprobar('CSS con palabra sensible no marca', se.revisarRespuesta({ url: 'https://x/estilos.css', contentType: 'text/css', cuerpo: '.credit-card{color:red}.ssn{}' }).length === 0);

// --- Clave sensible: valor REAL vs placeholder ---
comprobar('clave con valor real se marca', se.revisarRespuesta({ url: 'https://x/u', contentType: 'application/json', cuerpo: '{"password":"S3cr3t-Real-99!"}' }).some(f => /Dato sensible/.test(f.titulo)));
comprobar('placeholder no se marca', se.revisarRespuesta({ url: 'https://x/u', contentType: 'application/json', cuerpo: '{"password":"changeme"}' }).length === 0);

// --- Tarjeta: Luhn + prefijo IIN descartan secuencias falsas ---
comprobar('secuencia no-Luhn no es tarjeta', !se.revisarRespuesta({ url: 'https://x/n', contentType: 'application/json', cuerpo: '{"n":"1234567812345678"}' }).some(f => /tarjeta/.test(f.titulo)));
comprobar('timestamp Unix (Luhn pero sin prefijo IIN) no es tarjeta', !se.revisarRespuesta({ url: 'https://x/t', contentType: 'application/json', cuerpo: '{"creado":17211523072901}' }).some(f => /tarjeta/.test(f.titulo)));
comprobar('Mastercard de prueba sí es tarjeta', se.revisarRespuesta({ url: 'https://x/t', contentType: 'application/json', cuerpo: '{"pan":"5555555555554444"}' }).some(f => /tarjeta/.test(f.titulo)));

// --- SPA fallback: /.env que devuelve index.html NO es una ruta sensible real ---
comprobar('ruta sensible con fallback html no se marca', !se.revisarRespuesta({ url: 'https://x/.env', status: 200, contentType: 'text/html', cuerpo: '<!doctype html><html><body>app</body></html>' }).some(f => /Ruta sensible/.test(f.titulo)));
comprobar('ruta sensible con contenido real sí se marca', se.revisarRespuesta({ url: 'https://x/.env', status: 200, contentType: 'text/plain', cuerpo: 'DB_PASS=abc123' }).some(f => /Ruta sensible/.test(f.titulo)));

// --- Clave sensible con texto de UI (espacios) no se marca ---
comprobar('clave con texto i18n (espacios) no se marca', !se.revisarRespuesta({ url: 'https://x/en.json', contentType: 'application/json', cuerpo: '{"PASSWORD":"Introduce tu contraseña"}' }).some(f => /Dato sensible/.test(f.titulo)));

// --- Listado de directorio ---
comprobar('detecta listado de directorio', se.revisarRespuesta({ url: 'https://x/ftp/', status: 200, cuerpo: '<title>Index of /ftp</title>' }).some(f => /Listado de directorio/.test(f.titulo)));

// --- Filtro por host: lo externo se descarta ---
const trafico = se.analizarTrafico({
  urls: ['https://x/a?user_id=5', 'https://github.com/otro?user_id=9'],
  respuestas: [{ url: 'https://github.com/assets/app.js', contentType: 'application/javascript', cuerpo: 'password=1 4111111111111111' }],
  hostObjetivo: 'x',
});
comprobar('filtra URLs de otro host', !trafico.some(f => /github/.test(f.detalle)));
comprobar('filtra respuestas de otro host', trafico.length <= 1); // solo el IDOR de x

// Dedup
const dup = se.analizarTrafico({ urls: ['https://x/a?user_id=5', 'https://x/a?user_id=5'] });
comprobar('deduplica hallazgos repetidos', dup.filter(f => /IDOR/.test(f.titulo)).length === 1);

// --- esHostLocal: entornos locales/privados (para no marcar "no HTTPS" como alta en un lab) ---
comprobar('host local: localhost', se.esHostLocal('localhost') === true);
comprobar('host local: 192.168.1.100', se.esHostLocal('192.168.1.100') === true);
comprobar('host local: 10.0.0.5', se.esHostLocal('10.0.0.5') === true);
comprobar('host local: 172.16.0.1 (privado)', se.esHostLocal('172.16.0.1') === true);
comprobar('host local: con puerto 192.168.1.100:3001', se.esHostLocal('192.168.1.100:3001') === true);
comprobar('host local: app.local', se.esHostLocal('app.local') === true);
comprobar('host NO local: 172.32.0.1 (fuera del rango privado)', se.esHostLocal('172.32.0.1') === false);
comprobar('host NO local: 8.8.8.8', se.esHostLocal('8.8.8.8') === false);
comprobar('host NO local: example.com', se.esHostLocal('example.com') === false);

// Luhn directo
comprobar('luhnValido reconoce una Visa de prueba', se.luhnValido('4111111111111111') === true);
comprobar('luhnValido rechaza basura', se.luhnValido('1234567812345678') === false);

console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
