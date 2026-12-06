// === jwt.js ===
// Análisis PASIVO de los tokens JWT que la app usa de verdad (capturados de la cabecera
// Authorization: Bearer … durante el barrido). Busca fallos que SÍ pagan los programas y que un
// escáner de cabeceras NUNCA ve:
//   - alg:none          -> el token va SIN firma; si el servidor lo acepta, cualquiera se fabrica
//                          un token (p.ej. rol=admin) sin conocer ningún secreto.            (alta)
//   - secreto HMAC débil -> si la firma HS* se reproduce con un secreto de diccionario, está roto:
//                          con el secreto, un atacante firma tokens arbitrarios y suplanta.   (alta)
//   - sin caducidad (exp) -> un token filtrado vale para siempre.                   (baja, informativo)
//   - datos sensibles en el payload -> el payload va en claro (solo base64), cualquiera lo lee. (media)
//
// Cero falsos positivos en lo grave: alg:none se LEE del header; el secreto débil solo se marca si
// la firma se REPRODUCE de verdad (crypto local, sin red). Todas las funciones son PURAS y testeables.

const crypto = require('crypto');

// Secretos HMAC típicos de tutoriales/plantillas: si uno firma el token, el secreto es adivinable.
const SECRETOS_DEBILES = [
  'secret', 'password', '123456', 'changeme', 'jwt', 'secretkey', 'secret123',
  'admin', 'test', 'your-256-bit-secret', 'your_jwt_secret', 'mysecret',
  'supersecret', 'qwerty', 'key', 'privatekey', 'token', 'jwtsecret',
  's3cr3t', 'secretKey', 'jwt_secret', 'default', 'passw0rd', 'shhhhh',
];
// Claves de payload que no deberían viajar dentro de un JWT (el payload NO va cifrado, solo base64).
const CLAVES_SENSIBLES = /^(password|passwd|pwd|secret|api[_-]?key|private[_-]?key|credit[_-]?card|card[_-]?number|cvv|ssn)$/i;

function h(severidad, titulo, detalle, sugerencia, pagina) {
  return { area: 'seguridad', severidad, titulo, detalle, sugerencia: sugerencia || null, pagina: pagina || undefined };
}

function b64urlDecode(s) {
  try {
    return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  } catch (e) { return ''; }
}

function b64urlFirma(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// saca el token "eyJ…" de una cabecera Authorization ("Bearer eyJ…") o de un texto suelto
function extraerToken(s) {
  if (!s) return '';
  const m = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/.exec(String(s));
  return m ? m[0] : '';
}

// decodifica un JWT en { header, payload, firma, partes } (sin verificar la firma)
function decodeJwt(token) {
  const t = extraerToken(token);
  if (!t) return null;
  const partes = t.split('.');
  if (partes.length !== 3) return null;
  let header;
  try { header = JSON.parse(b64urlDecode(partes[0])); } catch (e) { return null; }
  if (!header || typeof header !== 'object') return null;
  let payload;
  try { payload = JSON.parse(b64urlDecode(partes[1]) || '{}'); } catch (e) { payload = {}; }
  if (!payload || typeof payload !== 'object') payload = {};
  return { header, payload, firma: partes[2], partes };
}

// ¿la firma HS* del token se reproduce con alguno de los secretos de diccionario? -> secreto débil.
// Solo aplica a HMAC (HS256/384/512); RS*/ES* usan clave privada, no un diccionario.
function crackHs(token, secretos) {
  const t = extraerToken(token);
  if (!t) return null;
  const partes = t.split('.');
  if (partes.length !== 3 || !partes[2]) return null;
  let alg = '';
  try { alg = (JSON.parse(b64urlDecode(partes[0])) || {}).alg || ''; } catch (e) { return null; }
  const mapa = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512' };
  const hash = mapa[String(alg).toUpperCase()];
  if (!hash) return null;
  const firmado = partes[0] + '.' + partes[1];
  for (const sec of (secretos || SECRETOS_DEBILES)) {
    const firma = b64urlFirma(crypto.createHmac(hash, sec).update(firmado).digest());
    if (firma === partes[2]) return sec;
  }
  return null;
}

// analiza un token y devuelve hallazgos (mismo formato que el resto del agente)
function analizarJwt(token, pagina) {
  const out = [];
  const jwt = decodeJwt(token);
  if (!jwt) return out;
  const alg = String(jwt.header.alg || '').toLowerCase();
  const p = pagina || '';

  // 1) alg:none -> el servidor podría aceptar tokens SIN firma
  if (alg === 'none' || alg === '') {
    out.push(h('alta', 'JWT con alg:none (token sin firma)',
      'El JWT de sesión declara "alg":"' + (jwt.header.alg || '∅') + '". Si el servidor acepta ese algoritmo, cualquiera puede fabricarse un token (p.ej. cambiando el rol a admin) sin conocer ningún secreto. Confírmalo reenviando un token alg:none manipulado.',
      'Rechazar explícitamente alg:none en el servidor y fijar/validar el algoritmo esperado (allowlist).', p));
  }

  // 2) secreto HMAC débil -> la firma se reproduce con un secreto de diccionario
  const sec = crackHs(token, SECRETOS_DEBILES);
  if (sec) {
    out.push(h('alta', 'JWT firmado con un secreto débil',
      'La firma del JWT se reproduce con el secreto "' + sec + '" (diccionario). Con ese secreto, un atacante firma tokens arbitrarios y suplanta a cualquier usuario.',
      'Usar un secreto HMAC largo y aleatorio (>= 32 bytes) desde una variable de entorno; rotarlo de inmediato.', p));
  }

  // 3) sin caducidad -> un token robado vale para siempre (informativo)
  if (jwt.payload.exp == null) {
    out.push(h('baja', 'JWT sin caducidad (exp)',
      'El JWT no incluye el campo "exp": no expira, así que un token filtrado sigue siendo válido indefinidamente.',
      'Incluir "exp" con una vida corta y apoyarse en refresh tokens.', p));
  }

  // 4) datos sensibles dentro del payload (va en claro, solo codificado en base64)
  const sens = Object.keys(jwt.payload).filter(k => CLAVES_SENSIBLES.test(k));
  if (sens.length) {
    out.push(h('media', 'Datos sensibles dentro del JWT',
      'El payload del JWT incluye el/los campo(s) "' + sens.join(', ') + '". El payload NO va cifrado (solo base64): cualquiera que vea el token lo lee.',
      'No meter secretos ni PII sensible en el payload de un JWT.', p));
  }

  return out;
}

module.exports = { decodeJwt, crackHs, analizarJwt, extraerToken, b64urlFirma, SECRETOS_DEBILES, CLAVES_SENSIBLES };
