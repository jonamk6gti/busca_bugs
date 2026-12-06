// === seguridadExtra.js ===
// Reglas de seguridad ADICIONALES a las de auditoria.js (cabeceras/cookies/HTTPS).
// Reglas de "cazador de bugs" que miran la URL y el CUERPO de las respuestas:
//   - secretos con formato reconocible (claves AWS/Google/Stripe/GitHub, claves privadas)  -> SIEMPRE
//   - datos sensibles / PII (clave:valor real, tarjetas validadas con Luhn, muchos emails)  -> solo texto/JSON
//   - candidatos a IDOR (IDs numéricos en la query)
//   - token/credencial filtrado en la URL
//   - candidatos a Open Redirect (la CONFIRMACIÓN activa la hace agente.js)
//   - CORS mal configurado (origen abierto + credenciales)
//   - errores internos / stack traces filtrados  -> solo texto/JSON/HTML
//   - rutas sensibles accesibles (.git, .env, backups) y listados de directorio
//   - reflejo de un parámetro sin escapar (posible XSS reflejado)
//
// CLAVE anti-ruido: las heurísticas "débiles" (palabra sensible, tarjeta, email, error) NO se aplican
// a bundles estáticos (.js/.css/.map/fuentes/imágenes). Ahí solo corren los patrones de secreto, que
// son de alta señal (una clave AWS incrustada en main.js SÍ es una fuga real). Antes, escanear los
// bundles minificados por la palabra "password" o por "16 dígitos seguidos" generaba decenas de
// falsos positivos. Además el llamador filtra por host, así que nunca se auditan dominios externos.
//
// Todo son funciones PURAS sobre datos ya recogidos (sin navegador), para poder probarlas solas.
// Devuelven hallazgos en el MISMO formato que auditoria.js: { area, severidad, titulo, detalle, sugerencia }.
// El proyecto maneja 3 severidades (alta/media/baja); lo "crítico" se marca como 'alta' y se nota en el título.

// Secretos de verdad (siempre privados): su aparición en una respuesta es una fuga crítica.
// Las claves/tokens de CLIENTE (JWT, Google AIza) se marcan con `publica:true`: suelen ir en el
// navegador a propósito, así que se reportan con menos severidad y pidiendo confirmación manual.
const SECRET_PATTERNS = [
  { re: /AKIA[0-9A-Z]{16}/, nombre: 'clave de acceso de AWS (AKIA…)', sev: 'alta' },
  { re: /xox[baprs]-[0-9A-Za-z\-]{10,}/, nombre: 'token de Slack (xox…)', sev: 'alta' },
  { re: /sk_live_[0-9A-Za-z]{16,}/, nombre: 'clave en vivo de Stripe (sk_live_…)', sev: 'alta' },
  { re: /ghp_[0-9A-Za-z]{36}/, nombre: 'token de GitHub (ghp_…)', sev: 'alta' },
  { re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, nombre: 'clave privada', sev: 'alta' },
  { re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, nombre: 'token JWT (eyJ…)', sev: 'media', publica: true },
  { re: /AIza[0-9A-Za-z_\-]{35}/, nombre: 'clave de API de Google de cliente (AIza…)', sev: 'baja', publica: true },
];
// Identificadores PÚBLICOS por diseño (analítica, claves publicables): nunca son un secreto.
// Se usan para NO marcar como "dato sensible" un phc_ de PostHog, un G-/UA- de Analytics, etc.
const PUBLIC_CLIENT_IDS = /^(phc_[A-Za-z0-9]{20,}|G-[A-Z0-9]{6,}|UA-\d{4,}-\d+|GTM-[A-Z0-9]{4,}|pk_(?:live|test)_[0-9A-Za-z]{10,})$/;

// Clave sensible CON un valor real al lado (JSON o config), no una palabra suelta dentro de código.
const SENSITIVE_KV = /["']?(password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|private[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|credit[_-]?card|card[_-]?number|cvv|ssn|social[_-]?security)["']?\s*[:=]\s*["']([^"']{3,160})["']/i;
// Valores que NO son un secreto de verdad (placeholders, nombres de tipo, etc.).
const VALOR_PLACEHOLDER = /^(\*+|x+|\.+|-+|_+|redacted|null|undefined|changeme|example|examples?|password|passwd|secret|token|string|boolean|number|none|empty|n\/a|true|false|your[_-]?\w+|<[^>]*>|\$\{[^}]*\}|%[a-z_]+%|\{\{[^}]*\}\}|[0-9]{1,3})$/i;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Nombre de parámetro que de verdad parece un identificador de recurso. Anclado al inicio para
// NO colar "width" (que contiene "id"). Acepta id, uid/guid/pid/fid/oid, user/account/order/
// profile/session, con prefijo opcional (product_id) y sufijo _id opcional (userId, user_id).
const ID_PARAM = /^([a-z]+_)?(id|uid|guid|pid|fid|oid|user|account|order|profile|session)(_?id)?$/i;
// Parámetros numéricos que NUNCA son un ID de recurso (dimensiones, paginación, etc.): se excluyen
// para no generar falsos positivos de IDOR (p. ej. width=640, page=2).
const NO_ES_ID = /^(w|h|width|height|size|page|per_page|perpage|limit|offset|count|start|end|quality|dpr|zoom|scale|x|y|v|version|ver|year|month|day|ts|time|timestamp|rev|step|index|idx|top|skip|take)$/i;
const TOKEN_IN_URL = /(token|auth|key|password|secret|session)=([A-Za-z0-9._-]{8,})/i;
const REDIRECT_PARAM = /^(redirect|redirect_uri|redirecturl|url|next|return|returnurl|return_to|dest|destination|continue|goto|target|to|r|u)$/i;
const ERROR_SIGNATURES = /(SQL syntax|you have an error in your sql|SQLITE_ERROR|SQLSTATE|PG::\w+Error|psql:|syntax error at or near|unterminated quoted string|ORA-\d{5}|Traceback \(most recent call last\)|Exception in thread|java\.lang\.[A-Za-z.]+Exception|System\.[A-Za-z.]+Exception|Warning: \w+\(\)|Fatal error:|Microsoft OLE DB Provider|Stack trace:)/i;
const DIR_LISTING = /(<title>\s*Index of \/|Directory listing for \/|\[To Parent Directory\])/i;
const SENSITIVE_PATH = /\/(\.git\/|\.env|\.htpasswd|\.aws\/|id_rsa|\.ssh\/|config\.(?:php|json|ya?ml)|backup|dump\.sql|\.bak|\.old)(?:[?#]|$)/i;

function h(severidad, titulo, detalle, sugerencia) {
  return { area: 'seguridad', severidad, titulo, detalle, sugerencia: sugerencia || null };
}

function parseQuery(url) {
  try { return new URL(url).searchParams; } catch (e) { return new URLSearchParams(); }
}

function rutaDe(url) {
  try { const u = new URL(url); return (u.pathname + (u.search || '')).toLowerCase(); } catch (e) { return String(url || '').toLowerCase(); }
}

// ¿la respuesta es un recurso estático donde las heurísticas débiles solo dan ruido?
function esBundleEstatico(url, contentType) {
  const ct = String(contentType || '').toLowerCase();
  const path = rutaDe(url).split('?')[0];
  if (/\.(c|m)?js($|#)/.test(path) || /\.css($|#)/.test(path) || /\.map($|#)/.test(path)) return true;
  if (/\.(woff2?|ttf|eot|otf|png|jpe?g|gif|ico|webp|avif|svg|mp4|webm|pdf|wasm)($|#)/.test(path)) return true;
  if (/(javascript|ecmascript|text\/css|font\/|image\/|video\/|application\/octet-stream|application\/wasm)/.test(ct)) return true;
  return false;
}

// --- Luhn: valida que una secuencia de dígitos sea un número de tarjeta plausible ---
function luhnValido(numero) {
  let suma = 0, alterna = false;
  for (let i = numero.length - 1; i >= 0; i--) {
    let d = numero.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (alterna) { d *= 2; if (d > 9) d -= 9; }
    suma += d; alterna = !alterna;
  }
  return suma % 10 === 0;
}

// Una tarjeta real empieza por un prefijo de emisor (IIN) conocido. Esto descarta los falsos
// positivos más comunes: timestamps Unix en ms (empiezan por 1), IDs numéricos, etc.
function prefijoTarjeta(d) {
  return /^4\d{12}(\d{3})?(\d{3})?$/.test(d)                              // Visa 13/16/19
    || /^3[47]\d{13}$/.test(d)                                            // Amex 15
    || /^(5[1-5]\d{14}|2(22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12})$/.test(d) // Mastercard 16
    || /^6(011\d{12}|5\d{14}|4[4-9]\d{13})$/.test(d)                      // Discover
    || /^3(0[0-5]\d{11}|[68]\d{12})$/.test(d)                            // Diners 14
    || /^35\d{14}$/.test(d);                                             // JCB 16
}

function contieneTarjeta(cuerpo) {
  const re = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
  let m;
  while ((m = re.exec(cuerpo))) {
    const digitos = m[0].replace(/[ -]/g, '');
    if (digitos.length >= 13 && digitos.length <= 19 && prefijoTarjeta(digitos) && luhnValido(digitos)) return digitos;
  }
  return null;
}

// --- Reglas que miran solo la URL (parámetros) ---
function revisarUrl(url) {
  const out = [];
  const q = parseQuery(url);

  const m = TOKEN_IN_URL.exec(url);
  if (m) out.push(h('media', 'Token/credencial en la URL',
    'El parámetro "' + m[1] + '" lleva un valor sensible en la query de ' + url + '.',
    'Enviar credenciales por cabecera o cuerpo POST, nunca en la URL; rotar lo expuesto.'));

  for (const [key, value] of q) {
    if (ID_PARAM.test(key) && !NO_ES_ID.test(key) && /^\d+$/.test(value)) {
      out.push(h('alta', 'Candidato a IDOR en "' + key + '"',
        'El parámetro "' + key + '=' + value + '" es un ID numérico en ' + url + '. Probá a cambiarlo por otro valor y mirá si accedés a datos que no son tuyos.',
        'Validar en el servidor que el recurso pertenece al usuario autenticado; usar IDs no predecibles.'));
    }
    if (REDIRECT_PARAM.test(key) && (/^https?:\/\//i.test(value) || value.startsWith('//') || value.includes('.'))) {
      out.push(h('baja', 'Candidato a Open Redirect en "' + key + '"',
        'El parámetro "' + key + '=' + value + '" controla un destino. El agente intenta confirmarlo con un dominio canario; si lo confirma lo sube a "alta".',
        'Permitir solo destinos de una lista blanca o rutas relativas internas.'));
    }
  }
  return out;
}

// --- Reglas que miran una respuesta (status + cabeceras + cuerpo + tipo + origen) ---
function revisarRespuesta({ url, status = 200, headers = {}, cuerpo = '', contentType = '', origenPagina = '' }) {
  const out = [];
  const cab = {};
  for (const k of Object.keys(headers || {})) cab[k.toLowerCase()] = headers[k];
  const ct = contentType || cab['content-type'] || '';
  const path = rutaDe(url);

  // Ruta sensible accesible. OJO: una SPA (Angular/React) devuelve su index.html (text/html) para
  // CUALQUIER ruta inexistente, así que un 200 text/html en /.env NO es el fichero: es el fallback.
  // Un .env/.git/config/backup de verdad se sirve como text/plain, octet-stream, etc. (no html).
  if (status === 200 && SENSITIVE_PATH.test('/' + path.replace(/^\//, '')) && !/text\/html/i.test(ct)) {
    out.push(h('alta', 'Ruta sensible accesible',
      'Un archivo/directorio sensible responde 200 OK con contenido real (' + (ct || 'sin content-type') + '): ' + url,
      'Bloquear el acceso a .git, .env, backups y ficheros de configuración desde el servidor web.'));
  }

  // CORS: reflejar tu PROPIO origen con credenciales es NORMAL (no es vuln). El fallo real es
  // reflejar un origen ARBITRARIO, y eso lo confirma la sonda activa (sondaApi.probarCors) con un
  // origen canario. Aquí solo señalamos el comodín "*" con credenciales: una combinación que los
  // navegadores rechazan, pero que delata una config CORS descuidada (baja, informativa).
  const acao = cab['access-control-allow-origin'] || '';
  const acac = (cab['access-control-allow-credentials'] || '').toLowerCase();
  if (acao === '*' && acac === 'true') {
    out.push(h('baja', 'CORS con comodín y credenciales',
      'Access-Control-Allow-Origin="*" junto a Allow-Credentials=true en ' + url + '. Los navegadores rechazan esa combinación, pero indica una configuración CORS descuidada.',
      'No combinar "*" con credenciales; definir una lista blanca estricta de orígenes.'));
  }

  if (!cuerpo) return out;

  // Secretos con formato reconocible: SIEMPRE, también en bundles (una clave incrustada es fuga real).
  // Las claves de CLIENTE (JWT/Google) se marcan aparte, con menor severidad, porque suelen ser públicas.
  for (const p of SECRET_PATTERNS) {
    if (!p.re.test(cuerpo)) continue;
    if (p.publica) {
      out.push(h(p.sev, 'Clave/token de cliente expuesto',
        'La respuesta de ' + url + ' contiene lo que parece una ' + p.nombre + '. OJO: puede ser PÚBLICA por diseño (se incrusta en el cliente). Confirmá a mano si es de sesión/privada antes de reportarla.',
        'Si es privada, quitala de la respuesta y rotala. Si es de cliente (Google Maps, analítica…), verificá que esté restringida por referer/API.'));
    } else {
      out.push(h(p.sev, '⚠ Secreto expuesto en la respuesta',
        'La respuesta de ' + url + ' contiene lo que parece una ' + p.nombre + '.',
        'Quitar el secreto de la respuesta y rotarlo de inmediato.'));
    }
    break;
  }

  // Listado de directorio (independiente, alta señal)
  if (DIR_LISTING.test(cuerpo)) {
    out.push(h('alta', 'Listado de directorio accesible',
      'La respuesta de ' + url + ' expone un listado de directorio (navegación de ficheros del servidor).',
      'Desactivar el autoindex del servidor web y servir solo los ficheros previstos.'));
  }

  // ----- Heurísticas "débiles": SOLO en texto/JSON/HTML, nunca en bundles estáticos -----
  if (esBundleEstatico(url, ct)) return out;

  // Clave sensible con un valor real al lado
  // El valor no debe ser un placeholder NI texto de interfaz (un secreto real no lleva espacios:
  // "PASSWORD": "Introduce tu contraseña" es una etiqueta i18n, no una credencial).
  const mkv = SENSITIVE_KV.exec(cuerpo);
  if (mkv && !VALOR_PLACEHOLDER.test(mkv[2].trim()) && !/\s/.test(mkv[2].trim()) && !PUBLIC_CLIENT_IDS.test(mkv[2].trim())) {
    out.push(h('alta', 'Dato sensible con valor en la respuesta',
      'La clave "' + mkv[1] + '" aparece con un valor en el cuerpo de ' + url + '.',
      'No devolver secretos ni credenciales al cliente; aplicar mínima exposición en las respuestas.'));
  }

  // Número de tarjeta validado con Luhn
  const tarjeta = contieneTarjeta(cuerpo);
  if (tarjeta) out.push(h('alta', '⚠ Número de tarjeta en la respuesta',
    'El cuerpo de ' + url + ' contiene una secuencia de ' + tarjeta.length + ' dígitos que pasa la validación de Luhn (formato de tarjeta válido).',
    'No enviar nunca el PAN completo al cliente; tokenizar o enmascarar.'));

  // Muchos emails (posible fuga de PII / enumeración)
  const emails = new Set((cuerpo.match(EMAIL_RE) || []));
  if (emails.size > 3) out.push(h('media', 'Varios correos en una sola respuesta',
    emails.size + ' direcciones de correo en la respuesta de ' + url + '.',
    'Devolver solo los datos del usuario autenticado; puede ser una fuga por IDOR.'));

  // Errores internos / stack traces
  const me = ERROR_SIGNATURES.exec(cuerpo);
  if (me) out.push(h('media', 'Error interno / stack trace filtrado',
    'La respuesta de ' + url + ' expone un error interno: "' + me[0] + '".',
    'Devolver errores genéricos al cliente y registrar el detalle solo en el servidor.'));

  return out;
}

// --- Reflejo de un parámetro de la URL sin escapar en el HTML (posible XSS reflejado) ---
function revisarReflejo(url, cuerpoHtml) {
  const out = [];
  if (!cuerpoHtml) return out;
  for (const [key, value] of parseQuery(url)) {
    if (value.length >= 5 && cuerpoHtml.includes(value) && /[<>"]/.test(value)) {
      out.push(h('alta', 'Posible XSS reflejado en "' + key + '"',
        'El valor del parámetro "' + key + '" se refleja sin escapar en el HTML de ' + url + '. Probá un payload como <script>alert(1)</script>.',
        'Escapar toda entrada que se inserte en el HTML; aplicar una CSP estricta.'));
      break;
    }
  }
  return out;
}

function mismoHost(url, host) {
  if (!host) return true;
  try { return new URL(url).host === host; } catch (e) { return false; }
}

// ¿el host es local/privado (lab, intranet)? Sirve para no marcar "no HTTPS" como alta en un lab.
function esHostLocal(host) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0') return true;
  if (/\.(local|test|localhost)$/.test(h)) return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  return false;
}

// --- Orquestador: recibe lo recogido durante la navegación y devuelve hallazgos deduplicados ---
//   urls:        array de URLs visitadas/pedidas (para revisarUrl)
//   respuestas:  array de { url, status, headers, cuerpo, contentType, esHtml } (para revisarRespuesta/revisarReflejo)
//   origenPagina: origin de la página analizada (para la regla de CORS)
//   hostObjetivo: si se da, descarta todo lo que no sea de ese host (anti fuga a dominios externos)
function analizarTrafico({ urls = [], respuestas = [], origenPagina = '', hostObjetivo = '' } = {}) {
  const todos = [];
  for (const u of urls) {
    if (!mismoHost(u, hostObjetivo)) continue;
    todos.push(...revisarUrl(u));
  }
  for (const r of respuestas) {
    if (!mismoHost(r.url, hostObjetivo)) continue;
    todos.push(...revisarRespuesta({ ...r, origenPagina }));
    if (r.esHtml) todos.push(...revisarReflejo(r.url, r.cuerpo));
  }
  // deduplicar por título + detalle
  const vistos = new Set();
  const unicos = [];
  for (const f of todos) {
    const clave = f.titulo + '|' + f.detalle;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    unicos.push(f);
  }
  return unicos;
}

module.exports = {
  revisarUrl, revisarRespuesta, revisarReflejo, analizarTrafico,
  esBundleEstatico, luhnValido, contieneTarjeta, mismoHost, esHostLocal,
  // se exportan los patrones por si se quieren reutilizar/testear
  _patrones: { SECRET_PATTERNS, PUBLIC_CLIENT_IDS, SENSITIVE_KV, ID_PARAM, TOKEN_IN_URL, SENSITIVE_PATH, REDIRECT_PARAM, ERROR_SIGNATURES },
};
