// === sondaApi.js ===
// Módulo ACTIVO de API: ejercita los endpoints que la app llama de verdad para buscar los bugs
// que un escáner pasivo NUNCA ve y que SÍ suelen pagar los programas de recompensas:
//   - IDOR / BOLA: pedir recursos por un ID que no es tuyo y ver si el servidor te los entrega.
//   - Inyección (error-based): meter payloads inofensivos y detectar errores de SQL/stack traces.
//
// Solo se usa contra el host objetivo (autorizado: tu lab, tu app o un programa donde estés inscrito
// y que permita automatización). No hay payloads destructivos ni time-based (nada de SLEEP/benchmark):
// solo se leen recursos y se observan errores. La CONFIRMACIÓN final siempre la hace una persona.
//
// Las funciones de decisión son PURAS (sin red) para poder testearlas solas.

const se = require('./seguridadExtra');

// recursos que típicamente pertenecen a un usuario concreto -> un ID ajeno que responde = IDOR
const RECURSO_PERSONAL = /(basket|cart|order|user|users|account|profile|card|cards|address|addresss|payment|wallet|invoice|message|feedback|review|ticket|document|file)/i;
// payloads de inyección NO destructivos, pensados para provocar un error visible (error-based)
const PAYLOADS_INYECCION = ["'", '"', "')", "' OR '1'='1", "1 OR 1=1", "'--", "<svg/onload=alert(1)>"];
// payloads para el ID dentro de la RUTA (/rest/basket/1')
const PAYLOADS_RUTA = ["1'", "1)", "1 OR 1=1", "1'--"];
// claves que identifican al DUEÑO de un recurso: si cambian entre dos IDs, el IDOR está confirmado
const CLAVES_DUENO = ['UserId', 'userId', 'userid', 'user_id', 'ownerId', 'OwnerId', 'owner', 'user', 'email', 'username', 'userName', 'accountId', 'customerId'];
// origen falso para probar CORS: si el servidor lo refleja, confía en cualquier web
const CORS_ORIGEN_CANARIO = 'https://canario-cors.example';
// rutas que delatan una FUNCIÓN de administración/gestión (para BFLA): si responden con datos a un
// usuario normal (o sin token), puede faltar el control de autorización POR FUNCIÓN, no solo la sesión.
const FUNCION_ADMIN = /\/(admin|administrator|manage|management|internal|moderat\w*|api\/users?|all-?users|accounts?|api\/orders?|api\/customers?)(\/|\?|$)/i;
// endpoints administrativos bien conocidos que se prueban a mano (relativos al origin)
const RUTAS_ADMIN = ['/api/admin', '/admin/api', '/api/users', '/api/Users', '/api/accounts', '/api/customers', '/api/orders', '/admin/users'];
// campos privilegiados que NO deberían poder fijarse desde el cliente (mass assignment / overposting)
const CAMPOS_MASS = ['role', 'isAdmin', 'admin', 'verified', 'isVerified', 'premium', 'accountType'];
// --- Path traversal / LFI: parámetros que suelen apuntar a un fichero del servidor ---
const PARAM_ARCHIVO = /(file|path|filename|filepath|template|include|doc|download|dir|folder)$/i;
const PAYLOADS_LFI = ['../../../../../../../etc/passwd', '..%2f..%2f..%2f..%2f..%2f..%2fetc%2fpasswd', '....//....//....//....//etc/passwd', '..\\..\\..\\..\\..\\windows\\win.ini'];
// firma inequívoca de un fichero del sistema leído (muy baja probabilidad de falso positivo)
const FIRMA_LFI = /root:.*?:0:0:|daemon:.*?:\/usr\/sbin|\[extensions\]|\[fonts\]|for 16-bit app support/i;
// --- GraphQL: endpoints típicos y consulta de introspección ---
const RUTAS_GRAPHQL = ['/graphql', '/api/graphql', '/v1/graphql', '/query'];
const CONSULTA_INTROSPECCION = { query: '{__schema{queryType{name} types{name}}}' };
// --- Registro (mass assignment en el alta): endpoints típicos de creación de cuenta ---
const RUTAS_REGISTRO = ['/api/Users', '/api/users', '/api/register', '/api/auth/register', '/api/v1/users', '/register', '/signup', '/api/signup'];

function aJson(texto) {
  try { return JSON.parse(texto); } catch (e) { return null; }
}

// --- de una lista de URLs, saca las que tienen un ID numérico (en el último segmento o en un parámetro) ---
function extraerEndpointsConId(urls) {
  const out = [];
  const vistos = new Set();
  for (const url of urls || []) {
    let u; try { u = new URL(url); } catch (e) { continue; }
    // ID en el último segmento de la ruta: /api/Users/42
    const segs = u.pathname.split('/').filter(Boolean);
    const ultimo = segs[segs.length - 1];
    const recursoPadre = segs[segs.length - 2] || '';
    if (ultimo && /^\d+$/.test(ultimo) && Number(ultimo) >= 1) {
      const plantilla = u.origin + '/' + segs.slice(0, -1).join('/') + '/{id}' + u.search;
      const clave = 'seg|' + plantilla;
      if (!vistos.has(clave)) { vistos.add(clave); out.push({ url, tipo: 'segmento', valor: ultimo, plantilla, recurso: recursoPadre }); }
    } else if (ultimo && /^(nan|null|undefined|none)$/i.test(ultimo)) {
      // la app intentó cargar un recurso por un ID que le salió mal (p.ej. /rest/basket/NaN):
      // sigue siendo un hueco de ID en un recurso -> probamos IDs reales empezando por 1.
      const plantilla = u.origin + '/' + segs.slice(0, -1).join('/') + '/{id}' + u.search;
      const clave = 'seg|' + plantilla;
      if (!vistos.has(clave)) { vistos.add(clave); out.push({ url: plantilla.replace('{id}', '1'), tipo: 'segmento', valor: '1', plantilla, recurso: recursoPadre }); }
    }
    // ID en un parámetro: ?id=42 / ?userId=42
    for (const [k, v] of u.searchParams) {
      if (/^\d+$/.test(v) && Number(v) >= 1 && se._patrones.ID_PARAM.test(k)) {
        const clave = 'par|' + u.origin + u.pathname + '|' + k;
        if (!vistos.has(clave)) { vistos.add(clave); out.push({ url, tipo: 'param', param: k, valor: v, recurso: k }); }
      }
    }
  }
  return out;
}

// --- de una lista de URLs, saca las que tienen parámetros de query (candidatas a inyección) ---
function extraerEndpointsConParam(urls) {
  const out = [];
  const vistos = new Set();
  for (const url of urls || []) {
    let u; try { u = new URL(url); } catch (e) { continue; }
    const params = [...u.searchParams.keys()];
    if (!params.length) continue;
    const clave = u.origin + u.pathname + '|' + params.join(',');
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    out.push({ url, params });
  }
  return out;
}

// vecinos de ID que vamos a probar (pocos y acotados): 1, 2, 3 y los de al lado del original
function variantesId(valor) {
  const n = Number(valor);
  // vecinos primero (lo más revelador para un IDOR), luego IDs bajos típicos
  const set = new Set([n - 1, n + 1, 1, 2, 3]);
  set.delete(n);
  return [...set].filter(x => Number.isInteger(x) && x >= 1).slice(0, 4);
}

// construye la URL para un ID concreto a partir del endpoint
function urlConId(endpoint, nuevoId) {
  if (endpoint.tipo === 'segmento') return endpoint.plantilla.replace('{id}', String(nuevoId));
  const u = new URL(endpoint.url);
  u.searchParams.set(endpoint.param, String(nuevoId));
  return u.toString();
}

// resumen comparable de una respuesta
function resumirResp(status, texto) {
  const json = aJson(texto);
  return {
    status,
    ok: status >= 200 && status < 300,
    json,
    esObjeto: json && typeof json === 'object',
    claves: json && typeof json === 'object' && !Array.isArray(json) ? Object.keys(json).sort().join(',') : '',
    len: (texto || '').length,
    texto: texto || '',
  };
}

// ¿el acceso a un ID ajeno parece un IDOR? (ambos 2xx, mismo tipo de objeto, contenido distinto)
function pareceIdor(base, vecino) {
  if (!base || !vecino) return false;
  if (!base.ok || !vecino.ok) return false;
  if (!base.esObjeto || !vecino.esObjeto) return false;
  // misma "forma" (mismas claves) pero contenido distinto -> otro recurso del mismo tipo
  if (base.claves && base.claves === vecino.claves && JSON.stringify(base.json) !== JSON.stringify(vecino.json)) return true;
  return false;
}

// saca el identificador del DUEÑO de un recurso (mira dentro de .data si la API envuelve ahí)
function duenoDe(json) {
  if (!json || typeof json !== 'object') return '';
  const src = (json.data && typeof json.data === 'object' && !Array.isArray(json.data)) ? json.data : json;
  for (const k of CLAVES_DUENO) {
    if (src[k] != null && (typeof src[k] === 'string' || typeof src[k] === 'number') && String(src[k]) !== '') {
      return k + '=' + src[k];
    }
  }
  return '';
}

// ¿el endpoint devuelve el mismo recurso CON y SIN token? -> no exige autenticación
function pareceSinAuth(conAuth, sinAuth) {
  if (!conAuth || !sinAuth) return false;
  if (!conAuth.ok || !conAuth.esObjeto) return false;
  if (!sinAuth.ok || !sinAuth.esObjeto) return false;
  return !!conAuth.claves && conAuth.claves === sinAuth.claves;
}

// ¿el payload provocó un error que no estaba en la respuesta base? (indicio de inyección)
function detectaErrorInyeccion(base, conPayload) {
  if (!base || !conPayload) return false;
  // 500 nuevo donde antes había 2xx
  if (base.ok && conPayload.status >= 500) return true;
  // firma de error de SQL / stack trace que aparece solo con el payload
  const reErr = se._patrones.ERROR_SIGNATURES;
  if (reErr && reErr.test(conPayload.texto) && !reErr.test(base.texto)) return true;
  return false;
}

// ¿la cabecera CORS deja que un origen arbitrario lea la respuesta? (null = no hay fallo)
function evaluarCors(acao, acac, origenEnviado) {
  if (!acao) return null;
  const permiteCreds = String(acac).toLowerCase() === 'true';
  if (acao === origenEnviado) {
    return permiteCreds
      ? { severidad: 'alta', motivo: 'refleja un Origin arbitrario y además envía Access-Control-Allow-Credentials: true' }
      : { severidad: 'media', motivo: 'refleja cualquier Origin recibido en Access-Control-Allow-Origin' };
  }
  if (acao.toLowerCase() === 'null') {
    return permiteCreds
      ? { severidad: 'alta', motivo: 'acepta el Origin "null" con credenciales (explotable desde un iframe sandbox)' }
      : { severidad: 'media', motivo: 'acepta el Origin "null"' };
  }
  return null;
}

// ¿el endpoint con CORS reflejado es de BAJO impacto? (analítica de terceros o sin datos autenticados)
// Un reflejo de origen solo es grave si deja leer datos privados de la víctima. Si es un endpoint de
// analítica (PostHog/GA/Segment…) o la respuesta dice que NO hay sesión / viene vacía, el impacto baja.
function corsBajoImpacto(url, headers, cuerpo) {
  const h = headers || {};
  const esAnalitica = /\/(ingest|collect|track|telemetry|analytics|metrics|beacon|pixel)(\/|\?|$)/i.test(url)
    || Object.keys(h).some(k => /posthog|segment|amplitude|mixpanel|snowplow/i.test(k + ' ' + h[k]));
  const c = (cuerpo || '').trim();
  const sinDatos = c === '' || c === '{}' || c === '[]'
    || /"isAuthenticated"\s*:\s*false/i.test(c)
    || /"flags"\s*:\s*\{\s*\}/i.test(c);
  return !!(esAnalitica || sinDatos);
}

// --- Mass assignment / overposting: ¿el servidor acepta campos privilegiados que no debería? ---
// Lee un valor de un objeto, mirando dentro de .data si la API envuelve ahí la entidad.
function valorDe(json, k) {
  if (!json || typeof json !== 'object') return undefined;
  const src = (json.data && typeof json.data === 'object' && !Array.isArray(json.data)) ? json.data : json;
  return src ? src[k] : undefined;
}

// Construye el cuerpo a inyectar con valores-canario únicos (para detectar el reflejo sin ambigüedad).
function cuerpoMass() {
  const canario = 'qa' + Math.random().toString(36).slice(2, 10);
  return { role: 'qa-' + canario, accountType: 'qa-' + canario, isAdmin: true, admin: true, verified: true, isVerified: true, premium: true, _qaCanario: canario };
}

// Compara el objeto ANTES y DESPUÉS de inyectar: devuelve los campos que el servidor fijó a NUESTRO
// valor y que no lo tenían ya. Exigir el valor exacto inyectado hace la detección de muy bajo ruido.
function detectaMassAssignment(baseJson, despuesJson, inyectados) {
  const out = [];
  if (!despuesJson || typeof despuesJson !== 'object') return out;
  for (const k of Object.keys(inyectados || {})) {
    const vNuevo = valorDe(despuesJson, k);
    if (vNuevo === undefined) continue;
    if (String(vNuevo) !== String(inyectados[k])) continue;      // debe reflejar NUESTRO valor
    if (String(valorDe(baseJson, k)) === String(inyectados[k])) continue; // ya lo tenía: no cuenta
    out.push(k);
  }
  return out;
}

// ¿el texto contiene la firma de un fichero del sistema? (confirma path traversal / LFI)
function detectaLfi(texto) {
  return FIRMA_LFI.test(String(texto || ''));
}

// ¿la respuesta de GraphQL trae un esquema por introspección? (superficie expuesta)
function introspeccionActiva(json) {
  if (!json || typeof json !== 'object') return false;
  const d = json.data || json;
  return !!(d && d.__schema && Array.isArray(d.__schema.types) && d.__schema.types.length > 0);
}

// ¿el error del servidor NOMBRA uno de nuestros campos privilegiados? -> el campo se enlaza al modelo
// (superficie de mass assignment), aunque el servidor valide su VALOR. Señal segura, sin escalar nada.
function campoEnError(json, inyectados) {
  if (!json || typeof json !== 'object') return [];
  const campos = Object.keys(inyectados || {});
  const hits = new Set();
  const errs = Array.isArray(json.errors) ? json.errors : [];
  for (const e of errs) {
    const f = e && (e.field || e.path || e.param);
    if (f && campos.includes(String(f))) hits.add(String(f));
  }
  const msg = String(json.message || '').toLowerCase();
  if (/valid|failed|allowed|invalid|isin/.test(msg)) {
    for (const k of campos) if (msg.includes(k.toLowerCase())) hits.add(k);
  }
  return [...hits];
}

// cuerpo de registro con email/clave válidos + campos privilegiados canario (para el mass assignment de alta)
function cuerpoRegistro() {
  const c = 'qa' + Math.random().toString(36).slice(2, 10);
  const iny = { role: 'qa-' + c, isAdmin: true, admin: true, isAdministrator: true };
  const cuerpo = Object.assign({
    email: 'qa_' + c + '@qa-canario.local', username: 'qa_' + c,
    password: 'QaTest1!' + c, passwordRepeat: 'QaTest1!' + c, repeatPassword: 'QaTest1!' + c,
  }, iny);
  return { cuerpo, iny };
}

// clave normalizada host+ruta en minúsculas (para no reportar /api/users y /api/Users por separado)
function clavePorHostRuta(url) {
  try { const u = new URL(url); return (u.host + u.pathname).toLowerCase().replace(/\/+$/, ''); }
  catch (e) { return String(url || '').toLowerCase(); }
}

// ¿la URL apunta a una función de administración/gestión? (candidata a BFLA)
function esFuncionAdmin(url) {
  try { const u = new URL(url); return FUNCION_ADMIN.test(u.pathname); }
  catch (e) { return FUNCION_ADMIN.test(String(url || '')); }
}

// ¿la respuesta entrega datos privilegiados reales? (2xx + JSON con contenido; no html de SPA ni vacío)
function pareceBfla(resp) {
  if (!resp || !resp.ok || !resp.json) return false;
  if (Array.isArray(resp.json)) return resp.json.length > 0;
  if (resp.esObjeto) return Object.keys(resp.json).length > 0;
  return false;
}

// ---------------- parte de RED (usa el context de Playwright ya logueado) ----------------

async function get(context, url, authHeader) {
  try {
    const opciones = { maxRedirects: 0, timeout: 12000 };
    if (authHeader) opciones.headers = { Authorization: authHeader };
    const r = await context.request.get(url, opciones);
    let texto = '';
    try { texto = (await r.body()).slice(0, 256 * 1024).toString('utf8'); } catch (e) { /* noop */ }
    return resumirResp(r.status(), texto);
  } catch (e) { return null; }
}

async function probarIdor(context, endpoints, log, authHeader, max = 8) {
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (hechos >= max) break;
    if (!RECURSO_PERSONAL.test(ep.recurso || ep.url)) continue; // solo recursos "de usuario"
    hechos++;
    const base = await get(context, ep.url, authHeader);
    if (!base || !base.ok || !base.esObjeto) continue;
    const baseDueno = duenoDe(base.json);
    const accesibles = [];
    let pruebaDueno = '';
    for (const id of variantesId(ep.valor)) {
      const vecino = await get(context, urlConId(ep, id), authHeader);
      if (pareceIdor(base, vecino)) {
        accesibles.push(id);
        const d = duenoDe(vecino.json);
        if (baseDueno && d && d !== baseDueno && !pruebaDueno) pruebaDueno = baseDueno + ' vs ' + d;
      }
    }
    if (accesibles.length) {
      const confirmado = !!pruebaDueno;
      out.push({
        area: 'seguridad', severidad: 'alta', pagina: ep.url,
        titulo: confirmado ? 'IDOR CONFIRMADO: lees recursos de otros usuarios' : 'IDOR candidato: acceso a recursos de otros IDs',
        detalle: 'En ' + (ep.plantilla || ep.url) + ' se obtuvieron recursos de los IDs [' + accesibles.join(', ')
          + '] además del original (' + ep.valor + '), con la misma estructura y contenido distinto. '
          + (confirmado
            ? 'CONFIRMADO: el campo de propietario cambia entre recursos (' + pruebaDueno + '), así que estás leyendo datos de OTRO usuario.'
            : 'Indicio de que el servidor no comprueba la propiedad del recurso. Confírmalo comparando con los datos de tu propia cuenta.'),
        sugerencia: 'Validar en el servidor que cada recurso pertenece al usuario autenticado (autorización por objeto); usar IDs no predecibles no basta.',
      });
    }
  }
  if (hechos) log.push('Agente: sonda IDOR → ' + hechos + ' endpoint(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

// --- Inyección en el ID dentro de la RUTA (/rest/basket/1') ---
async function probarInyeccionRuta(context, endpoints, log, authHeader, max = 6) {
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (ep.tipo !== 'segmento') continue;
    if (hechos >= max) break;
    hechos++;
    const base = await get(context, ep.url, authHeader);
    if (!base) continue;
    for (const payload of PAYLOADS_RUTA) {
      const r = await get(context, ep.plantilla.replace('{id}', encodeURIComponent(payload)), authHeader);
      if (detectaErrorInyeccion(base, r)) {
        out.push({
          area: 'seguridad', severidad: 'alta', pagina: ep.plantilla,
          titulo: 'Inyección candidata en el ID de ruta',
          detalle: 'El segmento de ID de ' + ep.plantilla + ' devolvió un error del servidor con el payload '
            + JSON.stringify(payload) + ' (HTTP ' + (r ? r.status : '?') + '). Posible inyección (SQL u otra) en el identificador. Confírmalo a mano.',
          sugerencia: 'Parametrizar la consulta y validar/tipar el ID antes de usarlo.',
        });
        break;
      }
    }
  }
  if (hechos) log.push('Agente: sonda de inyección en ruta → ' + hechos + ' endpoint(s), ' + out.length + ' candidato(s).');
  return out;
}

// --- Falta de autenticación: ¿el endpoint sirve datos de usuario SIN token? ---
async function probarFaltaAuth(context, endpoints, log, authHeader, max = 8) {
  if (!authHeader) return []; // sin sesión no hay con qué comparar
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (hechos >= max) break;
    if (!RECURSO_PERSONAL.test(ep.recurso || ep.url)) continue;
    hechos++;
    const conAuth = await get(context, ep.url, authHeader);
    if (!conAuth || !conAuth.ok || !conAuth.esObjeto) continue;
    const sinAuth = await get(context, ep.url, null);
    if (pareceSinAuth(conAuth, sinAuth)) {
      out.push({
        area: 'seguridad', severidad: 'alta', pagina: ep.url,
        titulo: 'Endpoint de datos de usuario sin autenticación',
        detalle: 'El endpoint ' + ep.url + ' devuelve el mismo recurso CON y SIN token de sesión (HTTP ' + sinAuth.status
          + '). No exige autenticación para datos que parecen privados.',
        sugerencia: 'Exigir autenticación y autorización en todos los endpoints que devuelven datos de usuario.',
      });
    }
  }
  if (hechos) log.push('Agente: sonda de falta de auth → ' + hechos + ' endpoint(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

async function probarInyeccion(context, endpoints, log, authHeader, max = 6) {
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (hechos >= max) break;
    hechos++;
    const base = await get(context, ep.url, authHeader);
    if (!base) continue;
    let marcado = false;
    for (const param of ep.params) {
      if (marcado) break;
      for (const payload of PAYLOADS_INYECCION.slice(0, 5)) {
        let u; try { u = new URL(ep.url); } catch (e) { continue; }
        u.searchParams.set(param, payload);
        const r = await get(context, u.toString(), authHeader);
        if (detectaErrorInyeccion(base, r)) {
          out.push({
            area: 'seguridad', severidad: 'alta', pagina: ep.url,
            titulo: 'Inyección candidata en "' + param + '"',
            detalle: 'El parámetro "' + param + '" de ' + ep.url + ' devolvió un error del servidor al enviar el payload '
              + JSON.stringify(payload) + ' (HTTP ' + (r ? r.status : '?') + '). Posible inyección (SQL u otra). Confírmalo a mano.',
            sugerencia: 'Usar consultas parametrizadas / ORM, validar y tipar la entrada, y no devolver errores internos al cliente.',
          });
          marcado = true;
          break;
        }
      }
    }
  }
  if (hechos) log.push('Agente: sonda de inyección → ' + hechos + ' endpoint(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

// --- CORS mal configurado: ¿el servidor confía en un Origin arbitrario? (solo lee cabeceras) ---
async function probarCors(context, urls, log, authHeader, max = 6) {
  const out = [];
  const vistos = new Set();
  let hechos = 0;
  for (const url of urls || []) {
    if (hechos >= max || out.length) break; // con un endpoint vulnerable basta para reportarlo
    let clave; try { const u = new URL(url); clave = u.origin + u.pathname; } catch (e) { continue; }
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    hechos++;
    try {
      const headers = { Origin: CORS_ORIGEN_CANARIO };
      if (authHeader) headers.Authorization = authHeader;
      const r = await context.request.get(url, { maxRedirects: 0, timeout: 12000, headers });
      const h = r.headers();
      const acao = h['access-control-allow-origin'] || '';
      const veredicto = evaluarCors(acao, h['access-control-allow-credentials'] || '', CORS_ORIGEN_CANARIO);
      if (veredicto) {
        // miramos el cuerpo: un reflejo de origen solo es grave si el endpoint sirve datos privados.
        let cuerpo = ''; try { cuerpo = (await r.body()).slice(0, 8192).toString('utf8'); } catch (e) { /* noop */ }
        const bajo = corsBajoImpacto(url, h, cuerpo);
        out.push({
          area: 'seguridad', severidad: bajo ? 'baja' : veredicto.severidad, pagina: url,
          titulo: 'CORS mal configurado',
          detalle: 'La respuesta de ' + url + ' ' + veredicto.motivo + ' (Access-Control-Allow-Origin: '
            + (acao || '∅') + ').' + (bajo
              ? ' PERO parece analítica de terceros o no devuelve datos autenticados: impacto bajo. Confirmá a mano que exponga datos privados antes de reportarlo.'
              : ' Otra web podría leer datos del usuario desde el navegador de la víctima.'),
          sugerencia: 'No reflejar el Origin recibido: usar una lista blanca de orígenes y nunca combinar un ACAO dinámico con Allow-Credentials.',
        });
      }
    } catch (e) { /* endpoint no accesible: normal */ }
  }
  if (hechos) log.push('Agente: sonda CORS → ' + hechos + ' endpoint(s) probados, ' + out.length + ' hallazgo(s).');
  return out;
}

// --- BFLA: ¿una función de administración responde a quien no debería? (solo GET, no escribe) ---
// Confirmación: si el endpoint admin entrega datos SIN token -> función privilegiada expuesta (alta).
// Si los entrega con un usuario NORMAL pero NO sin token -> posible BFLA a confirmar con un rol sin
// privilegios (media). No se prueban métodos de escritura: solo se leen funciones y se comparan.
async function probarBfla(context, origin, urls, log, authHeader, max = 8) {
  const out = [];
  let base = '';
  try { base = new URL(origin).origin; } catch (e) { base = ''; }
  const conocidas = base ? RUTAS_ADMIN.map(r => base + r) : [];
  const descubiertas = (urls || []).filter(esFuncionAdmin);
  const cands = [...new Set([...conocidas, ...descubiertas])];
  const reportados = new Set();
  const yaReportado = (u) => { const k = clavePorHostRuta(u); if (reportados.has(k)) return true; reportados.add(k); return false; };
  let hechos = 0;
  for (const url of cands) {
    if (hechos >= max) break;
    hechos++;
    const anon = await get(context, url, null);
    if (pareceBfla(anon)) {
      if (!yaReportado(url)) out.push({
        area: 'seguridad', severidad: 'alta', pagina: url,
        titulo: 'Función de administración accesible sin autenticación',
        detalle: 'El endpoint administrativo ' + url + ' devuelve datos (HTTP ' + anon.status + ') SIN enviar ningún token. '
          + 'Posible fallo de autorización por función (BFLA): una función privilegiada queda expuesta. Confírmalo a mano: ¿debería exigir rol de administrador?',
        sugerencia: 'Exigir autenticación Y comprobar el rol/privilegio requerido en cada endpoint administrativo (no basta con que haya sesión).',
      });
      continue;
    }
    if (authHeader) {
      const user = await get(context, url, authHeader);
      if (pareceBfla(user) && (!anon || !anon.ok) && !yaReportado(url)) {
        out.push({
          area: 'seguridad', severidad: 'media', pagina: url,
          titulo: 'Posible BFLA: función de administración accesible con un usuario normal',
          detalle: 'El endpoint administrativo ' + url + ' devuelve datos (HTTP ' + user.status + ') con el token de un usuario normal, pero NO sin token. '
            + 'Si tu cuenta no es administradora, es un fallo de autorización por función (BFLA). Confírmalo comparando con un rol sin privilegios.',
          sugerencia: 'Comprobar en el servidor el rol/privilegio requerido para la función, no solo que exista una sesión válida.',
        });
      }
    }
  }
  if (hechos) log.push('Agente: sonda BFLA → ' + hechos + ' endpoint(s) admin probados, ' + out.length + ' candidato(s).');
  return out;
}

// --- Mass assignment: inyecta campos privilegiados en un recurso PROPIO y mira si el servidor los fija.
// OJO: esta sonda ESCRIBE (PATCH/PUT). Por eso es opt-in y solo toca el recurso del propio usuario
// (nunca IDs ajenos) y solo si hay sesión. La confirmación exige que el servidor refleje NUESTRO valor.
async function escribir(context, metodo, url, authHeader, datos) {
  try {
    const opciones = { maxRedirects: 0, timeout: 12000, headers: { 'content-type': 'application/json' }, data: datos };
    if (authHeader) opciones.headers.Authorization = authHeader;
    const r = await context.request[metodo](url, opciones);
    let texto = '';
    try { texto = (await r.body()).slice(0, 256 * 1024).toString('utf8'); } catch (e) { /* noop */ }
    return resumirResp(r.status(), texto);
  } catch (e) { return null; }
}

async function probarMassAssignment(context, endpoints, log, authHeader, max = 4) {
  if (!authHeader) return []; // sin sesión no hay un recurso propio que modificar
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (hechos >= max) break;
    if (ep.tipo !== 'segmento') continue;                       // un recurso concreto /.../{id}
    if (!/(user|users|profile|account|customer)/i.test(ep.recurso || ep.url)) continue; // recurso de cuenta propia
    hechos++;
    const base = await get(context, ep.url, authHeader);
    if (!base || !base.ok || !base.esObjeto) continue;
    const iny = cuerpoMass();
    let resp = await escribir(context, 'patch', ep.url, authHeader, iny);
    if (!resp || !resp.ok) resp = await escribir(context, 'put', ep.url, authHeader, iny);
    let despues = (resp && resp.esObjeto) ? resp.json : null;
    if (!despues) { const re = await get(context, ep.url, authHeader); despues = re && re.json; } // releer
    const campos = detectaMassAssignment(base.json, despues, iny);
    if (campos.length) {
      out.push({
        area: 'seguridad', severidad: 'alta', pagina: ep.url,
        titulo: 'Mass assignment: el servidor acepta campos no previstos',
        detalle: 'Al actualizar ' + ep.url + ' con campos extra, el servidor fijó a nuestro valor: [' + campos.join(', ')
          + ']. Permite "overposting": un usuario podría asignarse campos privilegiados (p. ej. rol/admin). NOTA: esta sonda realizó una ESCRITURA de prueba; revisa/limpia el recurso.',
        sugerencia: 'Usar una lista blanca de campos editables (DTO/allowlist) y nunca enlazar el cuerpo de la petición directamente al modelo.',
      });
    }
  }
  if (hechos) log.push('Agente: sonda mass assignment → ' + hechos + ' recurso(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

// --- Path traversal / LFI: en parámetros de fichero, pide /etc/passwd y confirma por firma (solo GET) ---
async function probarLfi(context, endpoints, log, authHeader, max = 6) {
  const out = [];
  let hechos = 0;
  for (const ep of endpoints) {
    if (hechos >= max || out.length) break;
    const params = (ep.params || []).filter(p => PARAM_ARCHIVO.test(p));
    if (!params.length) continue;
    hechos++;
    let marcado = false;
    for (const param of params) {
      if (marcado) break;
      for (const payload of PAYLOADS_LFI) {
        let u; try { u = new URL(ep.url); } catch (e) { continue; }
        u.searchParams.set(param, payload);
        const r = await get(context, u.toString(), authHeader);
        if (r && detectaLfi(r.texto)) {
          out.push({
            area: 'seguridad', severidad: 'alta', pagina: ep.url,
            titulo: 'Path traversal / LFI confirmado en "' + param + '"',
            detalle: 'El parámetro "' + param + '" de ' + ep.url + ' devolvió el contenido de un fichero del sistema con el payload '
              + JSON.stringify(payload) + ' (firma de /etc/passwd o win.ini en la respuesta). Lectura de ficheros arbitrarios del servidor.',
            sugerencia: 'No construir rutas con la entrada del usuario; validar contra una lista blanca y resolver dentro de un directorio base.',
          });
          marcado = true;
          break;
        }
      }
    }
  }
  if (hechos) log.push('Agente: sonda LFI → ' + hechos + ' endpoint(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

// --- GraphQL: ¿la introspección está habilitada? (expone todo el esquema; solo lee) ---
async function probarGraphql(context, origin, urls, log, authHeader, max = 6) {
  const out = [];
  let base = ''; try { base = new URL(origin).origin; } catch (e) { base = ''; }
  const conocidas = base ? RUTAS_GRAPHQL.map(r => base + r) : [];
  const descubiertas = (urls || []).filter(u => /graphql/i.test(u));
  const cands = [...new Set([...conocidas, ...descubiertas])];
  let hechos = 0;
  for (const url of cands) {
    if (hechos >= max || out.length) break;
    hechos++;
    const r = await escribir(context, 'post', url, authHeader, CONSULTA_INTROSPECCION);
    if (r && r.ok && introspeccionActiva(r.json)) {
      out.push({
        area: 'seguridad', severidad: 'media', pagina: url,
        titulo: 'Introspección de GraphQL habilitada',
        detalle: 'El endpoint ' + url + ' responde a una consulta de introspección y expone todo el esquema (tipos, consultas y mutaciones). Facilita enumerar la superficie de ataque y encontrar operaciones sensibles.',
        sugerencia: 'Desactivar la introspección en producción y aplicar autorización por campo/operación.',
      });
    }
  }
  if (hechos) log.push('Agente: sonda GraphQL → ' + hechos + ' endpoint(s) probados, ' + out.length + ' hallazgo(s).');
  return out;
}

// --- Mass assignment en el REGISTRO: ¿puedo crearme con rol de admin? (ESCRIBE: crea un usuario de prueba) ---
async function probarRegistroMass(context, origin, log, max = 8) {
  const out = [];
  let base = ''; try { base = new URL(origin).origin; } catch (e) { return out; }
  let hechos = 0;
  for (const ruta of RUTAS_REGISTRO) {
    if (hechos >= max || out.length) break;
    hechos++;
    const { cuerpo, iny } = cuerpoRegistro();
    const r = await escribir(context, 'post', base + ruta, null, cuerpo);
    if (!r || !r.esObjeto) continue;
    // 1) el alta reflejó nuestro valor canario -> mass assignment CONFIRMADO (sin validación del valor)
    const reflejados = detectaMassAssignment({}, r.json, iny);
    if (reflejados.length) {
      out.push({
        area: 'seguridad', severidad: 'alta', pagina: base + ruta,
        titulo: 'Mass assignment en el registro: escalada de privilegios al crear la cuenta',
        detalle: 'El registro en ' + base + ruta + ' aceptó campos privilegiados y los fijó a nuestro valor: [' + reflejados.join(', ')
          + ']. Un atacante puede registrarse directamente como administrador. NOTA: esta sonda CREÓ un usuario de prueba.',
        sugerencia: 'No enlazar el cuerpo del registro al modelo: lista blanca (email/contraseña) y asignar el rol SOLO en el servidor.',
      });
      break;
    }
    // 2) el servidor validó el VALOR pero su error NOMBRA el campo -> el campo es asignable (candidato)
    const nombrados = campoEnError(r.json, iny);
    if (nombrados.length) {
      out.push({
        area: 'seguridad', severidad: 'media', pagina: base + ruta,
        titulo: 'Posible mass assignment en el registro (campo privilegiado asignable)',
        detalle: 'El registro en ' + base + ruta + ' procesa el/los campo(s) [' + nombrados.join(', ')
          + '] del cuerpo (el servidor los validó y rechazó nuestro valor de prueba). El campo se enlaza al modelo: prueba a mano un valor válido (p. ej. role="admin") para confirmar la escalada.',
        sugerencia: 'No enlazar el cuerpo del registro al modelo: lista blanca de campos y asignar el rol SOLO en el servidor.',
      });
      break;
    }
  }
  if (hechos) log.push('Agente: sonda registro/mass assignment → ' + hechos + ' endpoint(s) probados, ' + out.length + ' candidato(s).');
  return out;
}

module.exports = {
  extraerEndpointsConId, extraerEndpointsConParam, variantesId, urlConId,
  resumirResp, pareceIdor, detectaErrorInyeccion, duenoDe, pareceSinAuth, evaluarCors, corsBajoImpacto,
  esFuncionAdmin, pareceBfla, detectaMassAssignment, cuerpoMass, valorDe, detectaLfi, introspeccionActiva, cuerpoRegistro, campoEnError, clavePorHostRuta,
  probarIdor, probarInyeccion, probarInyeccionRuta, probarFaltaAuth, probarCors, probarBfla, probarMassAssignment,
  probarLfi, probarGraphql, probarRegistroMass,
  _const: { RECURSO_PERSONAL, PAYLOADS_INYECCION, PAYLOADS_RUTA, CLAVES_DUENO, CORS_ORIGEN_CANARIO, FUNCION_ADMIN, RUTAS_ADMIN, CAMPOS_MASS, PARAM_ARCHIVO, FIRMA_LFI, RUTAS_GRAPHQL, RUTAS_REGISTRO },
};
