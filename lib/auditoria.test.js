// Test de severidades de cabeceras/cookies (funciones puras, sin navegador).
// Ejecutar:  node lib/auditoria.test.js
const a = require('./auditoria');

let ok = 0, fail = 0;
function comprobar(nombre, cond) {
  if (cond) { ok++; console.log('  OK  ' + nombre); }
  else { fail++; console.log('  FAIL ' + nombre); }
}

const sevDe = (lista, re) => (lista.find(f => re.test(f.titulo)) || {}).severidad;

// --- Cabeceras: todas informativas (baja), no alarmistas ---
const cab = a.revisarCabeceras({}, true); // sin ninguna cabecera de seguridad, sobre HTTPS
comprobar('CSP ausente -> baja', sevDe(cab, /Content-Security-Policy/) === 'baja');
comprobar('clickjacking -> baja', sevDe(cab, /clickjacking/) === 'baja');
comprobar('HSTS -> baja', sevDe(cab, /Strict-Transport-Security/) === 'baja');
comprobar('ninguna cabecera sale como alta', !cab.some(f => f.severidad === 'alta'));

// --- Cookies: de sesión -> media (antes alta); normal -> baja ---
const ckSesion = a.revisarCookies([{ name: 'EPIC_FORM_SESSION_TOKEN', httpOnly: false, secure: false, sameSite: 'Lax' }], true);
comprobar('cookie de sesión sin HttpOnly -> media (no alta)', sevDe(ckSesion, /sin HttpOnly/) === 'media');
comprobar('cookie de sesión sin Secure -> media (no alta)', sevDe(ckSesion, /sin Secure/) === 'media');
comprobar('ninguna cookie sale como alta', !ckSesion.some(f => f.severidad === 'alta'));

const ckNormal = a.revisarCookies([{ name: 'tema_ui', httpOnly: false, secure: false, sameSite: 'Lax' }], true);
comprobar('cookie normal sin HttpOnly -> baja', sevDe(ckNormal, /sin HttpOnly/) === 'baja');
comprobar('cookie normal sin Secure -> baja', sevDe(ckNormal, /sin Secure/) === 'baja');

console.log('\nResultado: ' + ok + ' OK, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
