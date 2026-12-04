// === seguridadExtra.js ===
// Reglas de seguridad ADICIONALES a las de auditoria.js (cabeceras/cookies/HTTPS).
// Aquí van las de "cazador de bugs" que miran la URL y el CUERPO de las respuestas:
//   - secretos con formato reconocible (claves AWS/Google/Stripe/GitHub, claves privadas)
//   - datos sensibles / PII (tokens, muchos emails, posibles tarjetas)
//   - candidatos a IDOR (IDs numéricos en la query)
//   - token/credencial filtrado en la URL
//   - candidatos a Open Redirect
//   - CORS mal configurado (origen abierto + credenciales)
//   - errores internos / stack traces filtrados
//   - rutas sensibles accesibles (.git, .env, backups)
//   - reflejo de un parámetro sin escapar (posible XSS reflejado)
//
// Todo son funciones PURAS sobre datos ya recogidos (sin navegador), para poder probarlas solas.
// Devuelven hallazgos en el MISMO formato que auditoria.js: { area, severidad, titulo, detalle, sugerencia }.
// El proyecto maneja 3 severidades (alta/media/baja); lo "crítico" se marca como 'alta' y se nota en el título.

const SECRET_PATTERNS = [
  [/AKIA[0-9A-Z]{16}/, 'clave de acceso de AWS (AKIA…)'],
  [/AIza[0-9A-Za-z_\-]{35}/, 'clave de API de Google (AIza…)'],
  [/xox[baprs]-[0-9A-Za-z\-]{10,}/, 'token de Slack (xox…)'],
  [/sk_live_[0-9A-Za-z]{16,}/, 'clave en vivo de Stripe (sk_live_…)'],
  [/ghp_[0-9A-Za-z]{36}/, 'token de GitHub (ghp_…)'],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, 'clave privada'],
];

const SENSITIVE_KEYS = /(password|passwd|secret|api[_-]?key|private[_-]?key|credit[_-]?card|card[_-]?number|cvv|ssn|access[_-]?token|refresh[_-]?token)/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CC_RE = /\b(?:\d[ -]*?){13,16}\b/;
const ID_PARAM = /(id|uid|user|account|order|profile|session)[a-z_]*$/i;
const TOKEN_IN_URL = /(token|auth|key|password|secret|session)=([A-Za-z0-9._-]{8,})/i;
const REDIRECT_PARAM = /^(redirect|redirect_uri|url|next|return|returnurl|return_to|dest|destination|continue|goto|target|r|u)$/i;
const ERROR_SIGNATURES = /(SQL syntax|you have an error in your sql|ORA-\d{5}|Traceback \(most recent call last\)|Exception in thread|java\.lang\.[A-Za-z.]+Exception|System\.[A-Za-z.]+Exception|Warning: \w+\(\)|Fatal error:|Microsoft OLE DB Provider|Index of \/|Stack trace:)/i;
const SENSITIVE_PATH = /\/(\.git\/|\.env|\.htpasswd|\.aws\/|id_rsa|\.ssh\/|config\.(?:php|json|ya?ml)|backup|dump\.sql|\.bak|\.old)(?:[?#]|$)/i;

function h(severidad, titulo, detalle, sugerencia) {
  return { area: 'seguridad', severidad, titulo, detalle, sugerencia: sugerencia || null };
}

function parseQuery(url) {
  try { return new URL(url).searchParams; } catch (e) { return new URLSearchParams(); }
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
    if (ID_PARAM.test(key) && /^\d+$/.test(value)) {
      out.push(h('alta', 'Candidato a IDOR en "' + key + '"',
        'El parámetro "' + key + '=' + value + '" es un ID numérico en ' + url + '. Probá a cambiarlo por otro valor y mirá si accedés a datos que no son tuyos.',
        'Validar en el servidor que el recurso pertenece al usuario autenticado; usar IDs no predecibles.'));
    }
    if (REDIRECT_PARAM.test(key) && (/^https?:\/\//i.test(value) || value.startsWith('//') || value.includes('.'))) {
      out.push(h('baja', 'Candidato a Open Redirect en "' + key + '"',
        'El parámetro "' + key + '=' + value + '" controla un destino. Probá a apuntarlo a un dominio externo y mirá si redirige.',
        'Permitir solo destinos de una lista blanca o rutas relativas internas.'));
    }
  }
  return out;
}

// --- Reglas que miran una respuesta (status + cabeceras + cuerpo + origen) ---
function revisarRespuesta({ url, status = 200, headers = {}, cuerpo = '', origenPagina = '' }) {
  const out = [];
  const cab = {};
  for (const k of Object.keys(headers || {})) cab[k.toLowerCase()] = headers[k];
  const path = (() => { try { return new URL(url).pathname + (new URL(url).search || ''); } catch (e) { return url; } })();

  // Ruta sensible accesible
  if (status === 200 && SENSITIVE_PATH.test('/' + path.replace(/^\//, ''))) {
    out.push(h('alta', 'Ruta sensible accesible',
      'Un archivo/directorio sensible responde 200 OK: ' + url,
      'Bloquear el acceso a .git, .env, backups y ficheros de configuración desde el servidor web.'));
  }

  // CORS mal configurado (origen abierto + credenciales)
  const acao = cab['access-control-allow-origin'] || '';
  const acac = (cab['access-control-allow-credentials'] || '').toLowerCase();
  if (acac === 'true' && (acao === '*' || (origenPagina && acao === origenPagina))) {
    out.push(h('alta', 'CORS mal configurado',
      'Access-Control-Allow-Origin="' + acao + '" junto a Allow-Credentials=true en ' + url + '.',
      'No reflejar el Origin con credenciales; usar una lista blanca estricta de orígenes.'));
  }

  if (!cuerpo) return out;

  // Secretos con formato reconocible
  for (const [pat, nombre] of SECRET_PATTERNS) {
    if (pat.test(cuerpo)) {
      out.push(h('alta', '⚠ Secreto expuesto en la respuesta',
        'La respuesta de ' + url + ' contiene lo que parece una ' + nombre + '.',
        'Quitar el secreto de la respuesta y rotarlo de inmediato.'));
      break;
    }
  }

  // Claves sensibles por nombre
  const ms = SENSITIVE_KEYS.exec(cuerpo);
  if (ms) out.push(h('alta', 'Posible dato sensible en la respuesta',
    'Aparece la clave "' + ms[0] + '" en el cuerpo de ' + url + '.',
    'No devolver secretos al cliente; aplicar mínima exposición en las respuestas.'));

  // Posible número de tarjeta
  if (CC_RE.test(cuerpo)) out.push(h('alta', '⚠ Posible número de tarjeta en la respuesta',
    'El cuerpo de ' + url + ' contiene una secuencia con formato de tarjeta de crédito.',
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

// --- Orquestador: recibe lo recogido durante la navegación y devuelve hallazgos deduplicados ---
//   urls:     array de URLs visitadas/pedidas (para revisarUrl)
//   respuestas: array de { url, status, headers, cuerpo, esHtml } (para revisarRespuesta/revisarReflejo)
//   origenPagina: origin de la página analizada (para la regla de CORS)
function analizarTrafico({ urls = [], respuestas = [], origenPagina = '' } = {}) {
  const todos = [];
  for (const u of urls) todos.push(...revisarUrl(u));
  for (const r of respuestas) {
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
  // se exportan los patrones por si se quieren reutilizar/testear
  _patrones: { SECRET_PATTERNS, SENSITIVE_KEYS, ID_PARAM, TOKEN_IN_URL, SENSITIVE_PATH },
};
