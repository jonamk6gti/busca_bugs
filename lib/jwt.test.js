// Test de jwt.js (funciones puras, sin red). Ejecutar:  node lib/jwt.test.js
const crypto = require('crypto');
const jwt = require('./jwt');

let ok = 0, fail = 0;
function comprobar(nombre, cond) {
  if (cond) { ok++; console.log('  OK  ' + nombre); }
  else { fail++; console.log('  FAIL ' + nombre); }
}

// --- helpers de construcción de tokens (usan el mismo b64url que el módulo) ---
function b64url(obj) {
  return Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj))
    .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function firmarHs(header, payload, secret, hash) {
  const cuerpo = b64url(header) + '.' + b64url(payload);
  const firma = crypto.createHmac(hash, secret).update(cuerpo).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return cuerpo + '.' + firma;
}
const futuro = Math.floor(Date.now() / 1000) + 3600;

// --- extraerToken ---
comprobar('extraerToken saca el token de "Bearer …"',
  jwt.extraerToken('Bearer ' + firmarHs({ alg: 'HS256', typ: 'JWT' }, { u: 1, exp: futuro }, 'x', 'sha256')).startsWith('eyJ'));
comprobar('extraerToken vacío si no hay token', jwt.extraerToken('Bearer abc.def') === '');

// --- decodeJwt ---
const tok = firmarHs({ alg: 'HS256', typ: 'JWT' }, { user: 'ana', exp: futuro }, 'secret', 'sha256');
const dec = jwt.decodeJwt('Bearer ' + tok);
comprobar('decodeJwt lee el header', dec && dec.header.alg === 'HS256');
comprobar('decodeJwt lee el payload', dec && dec.payload.user === 'ana');
comprobar('decodeJwt null con basura', jwt.decodeJwt('no.es.jwt') === null);

// --- crackHs ---
comprobar('crackHs encuentra el secreto débil', jwt.crackHs(tok) === 'secret');
const fuerte = firmarHs({ alg: 'HS256', typ: 'JWT' }, { user: 'x', exp: futuro }, crypto.randomBytes(32).toString('hex'), 'sha256');
comprobar('crackHs no rompe un secreto fuerte', jwt.crackHs(fuerte) === null);
const rs = b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url({ user: 'x', exp: futuro }) + '.firmafalsa';
comprobar('crackHs ignora RS256 (no es HMAC)', jwt.crackHs(rs) === null);
comprobar('crackHs HS512 también', jwt.crackHs(firmarHs({ alg: 'HS512', typ: 'JWT' }, { exp: futuro }, 'password', 'sha512')) === 'password');

// --- analizarJwt: alg:none ---
const none = b64url({ alg: 'none', typ: 'JWT' }) + '.' + b64url({ user: 'admin', exp: futuro }) + '.';
const hNone = jwt.analizarJwt(none, 'https://x/');
comprobar('alg:none se marca como alta', hNone.some(f => /alg:none/i.test(f.titulo) && f.severidad === 'alta'));

// --- analizarJwt: secreto débil ---
const hDebil = jwt.analizarJwt('Bearer ' + tok, 'https://x/');
comprobar('secreto débil se marca como alta', hDebil.some(f => /secreto débil/i.test(f.titulo) && f.severidad === 'alta'));

// --- analizarJwt: token sólido no genera hallazgos graves ---
const hFuerte = jwt.analizarJwt(fuerte, 'https://x/');
comprobar('token fuerte con exp y sin PII no da hallazgos', hFuerte.length === 0);

// --- analizarJwt: sin exp -> baja informativa ---
const sinExp = firmarHs({ alg: 'HS256', typ: 'JWT' }, { user: 'x' }, crypto.randomBytes(32).toString('hex'), 'sha256');
comprobar('sin exp se marca como baja', jwt.analizarJwt(sinExp).some(f => /caducidad/i.test(f.titulo) && f.severidad === 'baja'));

// --- analizarJwt: dato sensible en el payload -> media ---
const conPass = firmarHs({ alg: 'HS256', typ: 'JWT' }, { user: 'x', password: 'hunter2', exp: futuro }, crypto.randomBytes(32).toString('hex'), 'sha256');
comprobar('dato sensible en payload se marca como media', jwt.analizarJwt(conPass).some(f => /Datos sensibles/i.test(f.titulo) && f.severidad === 'media'));

// --- no truena con entrada vacía ---
comprobar('analizarJwt vacío con token nulo', jwt.analizarJwt('') .length === 0);

console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
