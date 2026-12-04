// === generadorFlujos.js ===
// Genera un flujo QA a partir de una descripción en lenguaje natural ("dar de alta un cliente y comprobar que
// aparece en el listado"). No inventa selectores a ciegas: primero abre la pantalla con Playwright (ya logueado),
// lee sus campos/botones/enlaces reales — también los de los modales que se abren con "Nuevo", "Añadir"… — y le
// pasa ese "mapa" a la IA junto con el lenguaje de pasos de motor.js. La IA devuelve el JSON del flujo, que se
// valida acá y vuelve al panel para REVISARLO antes de guardarlo (no se guarda solo).
//
// La IA es cualquier servidor compatible con la API de OpenAI (/v1/chat/completions): en el servidor, el llama.cpp
// "ia-llama-qwen38" de la red red_servidor (Qwen3.8-27B, 163k de contexto; el mismo que usa Auditorias.IA).
// Variables de entorno:
//   IA_URL        URL completa de chat/completions (sin ella, generar responde con un error claro)
//   IA_MODELO     nombre del modelo tal como aparece en GET /v1/models ("id")
//   IA_API_KEY    bearer token, si el servidor lo pide
//   IA_TIMEOUT_MS tiempo máximo de la respuesta de la IA (por defecto 300000: un 27B local no es rápido)

const motor = require('./motor');

// se acepta tanto la URL completa (…/v1/chat/completions) como la base (…/v1), que es como suele darse la de llama.cpp/vLLM
const IA_URL = (() => {
  const u = (process.env.IA_URL || '').trim().replace(/\/+$/, '');
  return u && !/\/chat\/completions$/.test(u) ? u + '/chat/completions' : u;
})();
const IA_MODELO = process.env.IA_MODELO || '';
const IA_API_KEY = process.env.IA_API_KEY || '';
const IA_TIMEOUT_MS = Number(process.env.IA_TIMEOUT_MS) || 300000;

const MAX_ELEMENTOS_FRAME = 120;
const MAX_MODALES = 4;
const MAX_CARACTERES_MAPA = 40000; // ~10k tokens: holgado para el contexto de 163k del modelo del servidor

// botones que suelen abrir un formulario/modal sin modificar nada (se abren para leer sus campos)
const TEXTO_ABRE_MODAL = /nuev[oa]|a[ñn]adir|agregar|crear|alta\b|registrar|editar|^ver$|ver detalle|detalle|filtr/i;
const PALABRAS_PELIGROSAS = /eliminar|borrar|delete|desactivar|anular|cancelar|guardar|confirmar|enviar|pagar|cerrar sesi|salir|logout/i;

// acciones que entiende motor.ejecutarFlujo y los parámetros que exige cada una (para validar lo que devuelve la IA)
const ACCIONES = {
  goto: ['ruta'], click: ['selector'], fillFrame: ['selector|campo', 'valor'], clickFrame: ['selector|campo'],
  selectFrame: ['selector|campo', 'valor|etiqueta|indice'], esperar: [], esperarFrame: ['patron'],
  assert: ['selector|campo'], assertFrame: ['contiene'], assertValorFrame: ['selector'], dobleClickFrame: ['selector|campo'],
  recargar: [], cerrarSesion: [], login: [], assertLoginVisible: [], contar: ['selector', 'variable'],
  assertContar: ['selector', 'cantidad|minimo'], guardarTexto: ['selector', 'variable'], assertTexto: ['selector', 'variable'],
  assertDialogo: [], assertSinFrame: ['patron'], exportar: ['selector|campo'], clickTodos: ['selector'],
};

// ------------------------------------------------------------------------------------------------------------
// 1. Mapa de la pantalla
// ------------------------------------------------------------------------------------------------------------

// se ejecuta DENTRO del navegador (frame por frame): elementos visibles con un selector estable para cada uno
function leerElementosEnNavegador(max) {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const limpio = (t) => (t || '').replace(/\s+/g, ' ').trim();
  // texto del elemento aunque esté oculto (menús laterales plegados: solo se ve el icono) y sin el duplicado de
  // los tooltips ("Clientes Clientes" -> "Clientes")
  const textoDe = (e) => {
    const t = limpio(e.innerText) || limpio(e.textContent);
    const m = t.match(/^(.+?) \1$/);
    return m ? m[1] : t;
  };
  const unico = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; } };
  const idDinamico = (id) => /\d{3,}/.test(id); // ej. "search-bar_710": cambia entre cargas

  function selectorDe(e) {
    const tag = e.tagName.toLowerCase();
    if (e.id && !idDinamico(e.id) && unico('#' + CSS.escape(e.id))) return '#' + CSS.escape(e.id);
    const name = e.getAttribute('name');
    if (name && unico(tag + '[name="' + name + '"]')) return tag + '[name="' + name + '"]';
    if (e.id && idDinamico(e.id)) {
      const base = e.id.replace(/\d{3,}.*$/, '');
      if (base.length > 2) return '[id^="' + base + '"]';
    }
    const texto = (textoDe(e) || limpio(e.value)).slice(0, 40);
    if ((tag === 'button' || tag === 'a') && texto) return tag + ':has-text("' + texto.replace(/"/g, '') + '")';
    if (texto && e.getAttribute('onclick')) return tag + ':has-text("' + texto.replace(/"/g, '') + '")';
    // botones de solo icono (ej. "+" con title="Añadir cliente")
    if (e.getAttribute('title')) return tag + '[title="' + e.getAttribute('title').replace(/"/g, '') + '"]';
    if (e.getAttribute('placeholder')) return tag + '[placeholder="' + e.getAttribute('placeholder') + '"]';
    if (e.getAttribute('aria-label')) return tag + '[aria-label="' + e.getAttribute('aria-label') + '"]';
    if (name) return tag + '[name="' + name + '"]';
    return null;
  }

  function etiquetaDe(e) {
    if (e.id) {
      const l = document.querySelector('label[for="' + CSS.escape(e.id) + '"]');
      if (l) return limpio(l.innerText);
    }
    const padre = e.closest('label');
    if (padre) return limpio(padre.innerText);
    return limpio(e.getAttribute('aria-label') || e.getAttribute('placeholder') || '');
  }

  const vistos = new Set();
  const elementos = [];
  const candidatos = document.querySelectorAll('input:not([type=hidden]), select, textarea, button, a[href], [onclick], [role=button], input[type=submit]');
  for (const e of candidatos) {
    if (elementos.length >= max) break;
    const esSelect = e.tagName === 'SELECT';
    // los <select> nativos suelen estar ocultos detrás de un widget: se incluyen igual (selectFrame los fuerza)
    if (!esSelect && !visible(e)) continue;
    const sel = selectorDe(e);
    if (!sel || vistos.has(sel)) continue;
    vistos.add(sel);
    const tag = e.tagName.toLowerCase();
    const item = { sel, tag };
    const tipo = e.getAttribute('type');
    if (tipo) item.tipo = tipo;
    const etq = etiquetaDe(e);
    if (etq && ['input', 'select', 'textarea'].includes(tag)) item.etiqueta = etq.slice(0, 60);
    const texto = (textoDe(e) || (tag === 'input' ? '' : limpio(e.value)) || limpio(e.getAttribute('title')) || limpio(e.getAttribute('aria-label'))).slice(0, 50);
    if (texto && !['select', 'textarea'].includes(tag)) item.texto = texto;
    // a dónde lleva un botón por JS: location.href=('…') navega; alc__web_openModalIframe('…') abre un iframe
    const oc = e.getAttribute('onclick') || '';
    const nav = oc.match(/location\.href\s*=\s*\(?\s*['"]([^'"]+)['"]/);
    const modal = oc.match(/openModalIframe\s*\(\s*['"]([^'"]+)['"]/);
    if (nav) item.navegaA = nav[1];
    if (modal) item.abreIframe = modal[1];
    if (e.required || e.getAttribute('data-validator') === 'required') item.obligatorio = true;
    if (esSelect) item.opciones = Array.from(e.options).slice(0, 8).map(o => limpio(o.textContent).slice(0, 30) + (o.value !== o.textContent ? '=' + o.value : ''));
    if (tag === 'a') {
      const href = e.getAttribute('href') || '';
      if (href && !href.startsWith('javascript:') && href !== '#') item.href = href.slice(0, 120);
    }
    elementos.push(item);
  }

  const tablas = Array.from(document.querySelectorAll('table')).filter(visible).slice(0, 3).map(t => ({
    sel: t.id ? '#' + CSS.escape(t.id) : 'table',
    filas: t.querySelectorAll('tbody tr').length,
    cabeceras: Array.from(t.querySelectorAll('thead th')).map(th => limpio(th.innerText)).filter(Boolean).slice(0, 12),
  }));
  const titulos = Array.from(document.querySelectorAll('h1, h2, h3, .title, .titulo')).filter(visible).map(h => limpio(h.innerText)).filter(Boolean).slice(0, 6);

  // pantallas del menú de la app, con la URL a la que llevan: sirven para los "goto". En las apps ALCWARE el
  // enlace es href="#" y la URL real va en data-pageslug; en el resto, un href normal del mismo sitio.
  const menu = [];
  const rutasVistas = new Set();
  for (const a of document.querySelectorAll('nav a, aside a, .sidebar a, [class*="menu"] a, [data-pageslug]')) {
    const destino = a.getAttribute('data-pageslug') || a.href;
    const texto = textoDe(a);
    if (!destino || !texto || destino.endsWith('#') || /^(javascript|mailto|tel):/.test(destino) || /logout|cerrar/i.test(destino + texto)) continue;
    let url;
    try { url = new URL(destino, location.href); } catch (e) { continue; }
    if (url.origin !== location.origin || rutasVistas.has(url.href)) continue;
    rutasVistas.add(url.href);
    menu.push({ texto: texto.slice(0, 40), url: url.href });
    if (menu.length >= 40) break;
  }
  return { elementos, tablas, titulos, menu };
}

async function mapearFrame(frame) {
  try {
    return await frame.evaluate(leerElementosEnNavegador, MAX_ELEMENTOS_FRAME);
  } catch (e) {
    return { elementos: [], tablas: [], titulos: [], error: e.message };
  }
}

async function mapearTodosLosFrames(page, iframeContenido) {
  const frames = [];
  for (const f of page.frames()) {
    if (f !== page.mainFrame() && (!f.url() || f.url() === 'about:blank')) continue;
    const datos = await mapearFrame(f);
    frames.push({
      donde: f === page.mainFrame() ? 'pagina' : 'iframe',
      nombre: f.name() || null,
      url: f.url(),
      contenidoProyecto: !!(iframeContenido && f.name() === iframeContenido),
      ...datos,
    });
  }
  return frames;
}

// abre (sin enviar nada) los botones que parecen abrir un formulario, y apunta qué aparece: un iframe nuevo con
// sus campos, o elementos nuevos en la misma página. Después de cada uno recarga la pantalla para empezar limpio.
async function explorarModales(page, url, iframeContenido, log) {
  const modales = [];
  const selectoresBase = new Set();
  const mapaBase = await mapearTodosLosFrames(page, iframeContenido);
  mapaBase.forEach(fr => fr.elementos.forEach(e => selectoresBase.add(fr.url + '|' + e.sel)));

  const candidatos = [];
  for (const fr of mapaBase) {
    for (const e of fr.elementos) {
      const texto = e.texto || '';
      if (!['button', 'a'].includes(e.tag) && !e.sel.includes(':has-text')) continue;
      if (!TEXTO_ABRE_MODAL.test(texto) || PALABRAS_PELIGROSAS.test(texto)) continue;
      // los enlaces reales también: "Agregar cliente" suele ser un <a href> a la pantalla del formulario (Remesas), y
      // sin seguirlo la IA no ve sus campos. Seguir un enlace es solo navegar (GET): no guarda ni borra nada.
      if (e.href && /^(mailto|tel|javascript):/i.test(e.href)) continue;
      candidatos.push({ frameUrl: fr.url, sel: e.sel, texto });
    }
  }

  for (const c of candidatos.slice(0, MAX_MODALES)) {
    try {
      const frame = page.frames().find(f => f.url() === c.frameUrl) || page.mainFrame();
      const framesAntes = new Set(page.frames());
      await frame.locator(c.sel).first().click({ timeout: 5000 });
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const nuevos = page.frames().filter(f => !framesAntes.has(f) && f.url() && f.url() !== 'about:blank');
      if (page.url().replace(/#.*$/, '') !== url.replace(/#.*$/, '')) {
        // el botón navegó a otra pantalla (ej. el formulario de alta): se mapea esa pantalla entera
        const destino = await mapearTodosLosFrames(page, iframeContenido);
        modales.push({
          boton: c.sel, textoBoton: c.texto, abre: 'pantalla', urlPantalla: page.url(),
          elementos: destino.flatMap(fr => fr.elementos).slice(0, MAX_ELEMENTOS_FRAME),
          tablas: destino.flatMap(fr => fr.tablas || []),
        });
      } else if (nuevos.length) {
        const f = nuevos[nuevos.length - 1];
        await f.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(800);
        modales.push({ boton: c.sel, textoBoton: c.texto, abre: 'iframe', urlIframe: f.url(), ...(await mapearFrame(f)) });
      } else {
        const ahora = await mapearTodosLosFrames(page, iframeContenido);
        const aparecidos = [];
        ahora.forEach(fr => fr.elementos.forEach(e => { if (!selectoresBase.has(fr.url + '|' + e.sel)) aparecidos.push(e); }));
        if (aparecidos.length) modales.push({ boton: c.sel, textoBoton: c.texto, abre: 'misma pagina', elementos: aparecidos.slice(0, MAX_ELEMENTOS_FRAME) });
      }
    } catch (e) {
      log.push('[generador] no se pudo abrir "' + c.texto + '": ' + e.message.split('\n')[0]);
    }
    // vuelve a la pantalla original para que el próximo botón parta del mismo estado
    try { await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 }); } catch (e) { /* noop */ }
  }
  return modales;
}

// convierte el mapa a texto compacto (una línea por elemento): gasta muchos menos tokens que el JSON
function mapaATexto(frames, modales, base) {
  const linea = (e) => {
    const partes = [e.sel, e.tag + (e.tipo ? '[' + e.tipo + ']' : '')];
    if (e.etiqueta) partes.push('etiqueta="' + e.etiqueta + '"');
    if (e.texto) partes.push('texto="' + e.texto + '"');
    if (e.obligatorio) partes.push('obligatorio');
    if (e.opciones) partes.push('opciones=[' + e.opciones.join(', ') + ']');
    if (e.href) partes.push('href=' + e.href);
    if (e.navegaA) partes.push('al hacer clic navega a ' + e.navegaA);
    if (e.abreIframe) partes.push('al hacer clic abre un iframe ' + e.abreIframe);
    return '  - ' + partes.join(' | ');
  };
  const tablas = (t) => (t || []).map(x => '  tabla ' + x.sel + ': ' + x.filas + ' filas; columnas [' + x.cabeceras.join(', ') + ']');
  const out = [];
  // rutas del menú, ya relativas a la URL base (lo que espera "goto": new URL(ruta, base))
  const dir = base ? new URL('.', base).href : '';
  const menu = [];
  const vistas = new Set();
  frames.forEach(fr => (fr.menu || []).forEach(m => {
    const ruta = dir && m.url.startsWith(dir) ? m.url.slice(dir.length) : m.url;
    if (!vistas.has(ruta)) { vistas.add(ruta); menu.push('  - "' + m.texto + '" -> goto ruta "' + ruta + '"'); }
  }));
  if (menu.length) out.push('## PANTALLAS DEL MENÚ DE LA APP (para navegar usá goto con esta ruta, no clics en el menú)', ...menu);
  // los enlaces del menú ya están arriba con su ruta: no se repiten como elementos de cada pantalla
  const textosMenu = new Set(frames.flatMap(fr => (fr.menu || []).map(m => m.texto)));
  const sinMenu = (lista) => lista.filter(e => !(e.tag === 'a' && textosMenu.has(e.texto)));

  for (const fr of frames) {
    out.push('## ' + (fr.donde === 'pagina' ? 'PÁGINA PRINCIPAL' : 'IFRAME name="' + (fr.nombre || '') + '"') + ' url=' + fr.url +
      (fr.contenidoProyecto ? ' (iframe de contenido del proyecto: los pasos lo usan solo, sin esperarFrame)' : ''));
    if (fr.titulos && fr.titulos.length) out.push('  títulos: ' + fr.titulos.join(' / '));
    out.push(...tablas(fr.tablas));
    out.push(...sinMenu(fr.elementos).map(linea));
  }
  for (const m of modales) {
    const que = m.abre === 'iframe' ? 'un IFRAME con url=' + m.urlIframe + ' (usar "click" en el botón y después "esperarFrame")'
      : m.abre === 'pantalla' ? 'OTRA PANTALLA url=' + m.urlPantalla + ' (usar "click" en el botón y después sus campos con fillFrame/clickFrame, sin esperarFrame)'
        : 'esto en la misma página';
    out.push('## AL HACER CLIC EN ' + m.boton + ' ("' + m.textoBoton + '") aparece ' + que);
    out.push(...tablas(m.tablas));
    out.push(...sinMenu(m.elementos).map(linea));
  }
  let texto = out.join('\n');
  if (texto.length > MAX_CARACTERES_MAPA) texto = texto.slice(0, MAX_CARACTERES_MAPA) + '\n  … (recortado)';
  return texto;
}

// ------------------------------------------------------------------------------------------------------------
// 2. IA
// ------------------------------------------------------------------------------------------------------------

const INSTRUCCIONES = `Sos un ingeniero de QA que escribe flujos de prueba automáticos para una app web, en un lenguaje de pasos JSON.
El flujo se ejecuta con Playwright, YA LOGUEADO (salvo que pongas "autenticacion": "propia"). Cada paso es un objeto con "accion", "descripcion" (en español, corta, dice qué hace el paso) y sus parámetros.

ACCIONES DISPONIBLES (no existen otras):
- goto {ruta}: navega a una ruta relativa a la URL base de la app (ej. "clientes" o "gestion-transacciones"). Olvida el iframe actual.
- click {selector}: clic en un elemento. Si el clic abre un iframe nuevo, ese iframe pasa a ser el "frame actual". Usalo para botones que abren modales.
- fillFrame {selector | campo, valor, escribir?}: escribe en un campo del frame actual (o de la página). "escribir": true teclea letra a letra (para buscadores que reaccionan a keyup).
- clickFrame {selector | campo}: clic dentro del frame actual (ej. "Guardar" de un modal).
- selectFrame {selector | campo, etiqueta | valor | indice}: elige una opción de un <select>.
- esperar {ms}: pausa fija (usala tras guardar, ~1500).
- esperarFrame {patron, timeout?}: espera un iframe cuya URL coincida con la regex "patron" y lo fija como frame actual. Poné después de un "click" que abre un modal-iframe. El patron es un trozo distintivo de la url del iframe (sin parámetros variables).
- assert {selector | campo, contiene?}: exige que el elemento exista visible (y que su texto contenga algo).
- assertFrame {contiene}: exige que el texto del frame actual contenga algo.
- assertValorFrame {selector, contiene}: exige que el value de un input contenga algo.
- dobleClickFrame {selector}: doble clic rápido (para probar doble envío).
- recargar: F5. cerrarSesion: borra cookies (sesión expirada).
- login {credenciales: "validas"|"invalidas", esperar: "sesion"|"rechazo"}: login como paso (solo con "autenticacion": "propia").
- assertLoginVisible {visible: true|false}: comprueba si se ve el formulario de login.
- contar {selector, variable} y assertContar {selector, cantidad: "{{variable}}", delta} o {selector, minimo}: contar filas antes/después.
- guardarTexto {selector, variable} y assertTexto {selector, variable, esperar: "igual"|"distinto"}: detectar si algo cambió.
- assertDialogo {contiene? | ninguno: true}: comprueba los alert()/confirm() aparecidos.
- assertSinFrame {patron}: exige que NO haya ningún iframe/página con esa URL.
- exportar {selector, extension?, filasTabla?}: pulsa exportar y verifica la descarga.
- clickTodos {selector, max?}: pulsa uno tras otro TODOS los elementos que coinciden (acepta solo los confirm). Para flujos de LIMPIEZA: ej. filtrar el listado por "QA_" y pulsar el botón borrar de cada fila con un selector como "#tabla tbody tr:has-text(\\"QA_\\") a.btn-borrar".
Cualquier paso admite "opcional": true (si falla, el flujo sigue).

VARIABLES para datos únicos de cada corrida: {{nombre}} (ej. QA_1790000000000), {{email}}, {{timestamp}}, {{prefijo}}. Usalas en los textos que crees, para poder encontrarlos después.

REGLAS:
1. USÁ SOLO selectores que aparezcan en el MAPA DE LA PANTALLA, copiados EXACTAMENTE. No inventes ids. Si algo no está en el mapa, usá "campo" con la etiqueta visible (ej. "campo": "Nombre") y marcá el paso "opcional": true.
2. El primer paso es un "goto" a la ruta de la pantalla indicada.
3. Si un botón abre un IFRAME (el mapa lo dice), hacé: click en el botón → esperarFrame con un trozo de su url → fillFrame/clickFrame/selectFrame en sus campos.
4. Terminá con verificaciones reales del resultado (assert, assertFrame, assertTexto, assertContar, assertDialogo), no solo con acciones.
5. Rellená todos los campos obligatorios con datos plausibles (emails válidos, teléfonos de 9 dígitos, fechas en el formato del campo).
6. "modificaDatos": true si el flujo crea, edita o borra algo real.
7. "grupo": el nombre corto de la pantalla o área que prueba, tal como aparece en el menú (ej. "Clientes", "Expedientes").
8. "limpieza": true SOLO si el flujo existe para borrar datos de prueba (registros cuyo nombre empieza por "QA_"). Un flujo de limpieza NUNCA debe borrar registros que no contengan "QA_": filtrá siempre por ese texto.
9. Respondé SOLO con un objeto JSON, sin texto antes ni después, con esta forma:
{"nombre": "...", "grupo": "...", "descripcion": "...", "modificaDatos": true, "limpieza": false, "pasos": [ ... ]}`;

function construirMensajes({ descripcion, ruta, proyecto, mapaTexto, ejemplos }) {
  const partes = [
    'PROYECTO: ' + proyecto.nombre + ' (URL base: ' + (proyecto.login_url || proyecto.url_base) + ')',
    'RUTA DE LA PANTALLA: "' + (ruta || '') + '"',
    '',
    'LO QUE DEBE PROBAR EL FLUJO:',
    descripcion,
    '',
    'MAPA DE LA PANTALLA (elementos reales, "selector | tipo | ..."):',
    mapaTexto,
  ];
  if (ejemplos.length) {
    partes.push('', 'EJEMPLOS de flujos que ya funcionan en este mismo proyecto (seguí su estilo):');
    ejemplos.forEach(f => partes.push(JSON.stringify({ nombre: f.nombre, pasos: f.pasos })));
  }
  return [
    { role: 'system', content: INSTRUCCIONES },
    { role: 'user', content: partes.join('\n') },
  ];
}

async function llamarIA(mensajes) {
  if (!IA_URL) throw new Error('La IA no está configurada: definí IA_URL (y IA_MODELO / IA_API_KEY) en las variables de entorno del contenedor.');
  const cuerpo = {
    model: IA_MODELO || undefined,
    messages: mensajes,
    temperature: 0.2,
    max_tokens: 8192, // margen por si el modelo "piensa" antes de responder (Qwen3)
    response_format: { type: 'json_object' },
    chat_template_kwargs: { enable_thinking: false }, // Qwen3 en llama.cpp/vLLM: sin "pensar" en voz alta, directo al JSON
  };
  const enviar = async (body) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), IA_TIMEOUT_MS);
    try {
      return await fetch(IA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(IA_API_KEY ? { Authorization: 'Bearer ' + IA_API_KEY } : {}) },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('la IA no respondió en ' + Math.round(IA_TIMEOUT_MS / 1000) + ' s');
      throw new Error('no se pudo conectar con la IA en ' + IA_URL + ': ' + (e.cause ? e.cause.message : e.message));
    } finally {
      clearTimeout(t);
    }
  };

  let r = await enviar(cuerpo);
  if (r.status === 400) {
    // servidores que no aceptan response_format/chat_template_kwargs: se reintenta con la petición mínima
    const { response_format, chat_template_kwargs, ...minimo } = cuerpo;
    r = await enviar(minimo);
  }
  const texto = await r.text();
  if (!r.ok) throw new Error('la IA respondió ' + r.status + ': ' + texto.slice(0, 300));
  let datos;
  try { datos = JSON.parse(texto); } catch (e) { throw new Error('respuesta de la IA que no es JSON: ' + texto.slice(0, 200)); }
  const contenido = datos.choices && datos.choices[0] && datos.choices[0].message && datos.choices[0].message.content;
  if (!contenido) throw new Error('la IA devolvió una respuesta vacía');
  return contenido;
}

// saca el objeto JSON de la respuesta aunque venga con <think>…</think>, ```json … ``` o texto alrededor
function extraerJson(texto) {
  const limpio = String(texto).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  try { return JSON.parse(limpio); } catch (e) { /* seguir */ }
  const ini = limpio.search(/[[{]/);
  const fin = Math.max(limpio.lastIndexOf('}'), limpio.lastIndexOf(']'));
  if (ini === -1 || fin <= ini) throw new Error('la IA no devolvió un JSON reconocible');
  try { return JSON.parse(limpio.slice(ini, fin + 1)); }
  catch (e) { throw new Error('la IA devolvió un JSON mal formado: ' + e.message); }
}

// ------------------------------------------------------------------------------------------------------------
// 3. Validación de lo que devolvió la IA
// ------------------------------------------------------------------------------------------------------------

function validarFlujo(bruto, { ruta, selectoresConocidos, descripcion, grupoPorDefecto }) {
  const avisos = [];
  const obj = Array.isArray(bruto) ? { pasos: bruto } : (bruto || {});
  let pasos = Array.isArray(obj.pasos) ? obj.pasos : [];
  if (!pasos.length) throw new Error('la IA no devolvió ningún paso');

  pasos = pasos.filter(p => {
    if (!p || typeof p !== 'object' || !p.accion) { avisos.push('Se descartó un paso sin "accion": ' + JSON.stringify(p).slice(0, 80)); return false; }
    if (!ACCIONES[p.accion]) { avisos.push('Se descartó el paso "' + (p.descripcion || p.accion) + '": la acción "' + p.accion + '" no existe.'); return false; }
    return true;
  });
  if (!pasos.length) throw new Error('la IA no devolvió ningún paso válido');

  // antes de numerar los avisos, para que "Paso N" coincida con lo que se ve en el editor
  if (pasos[0].accion !== 'goto' && obj.autenticacion !== 'propia') {
    pasos.unshift({ accion: 'goto', ruta: ruta || '', descripcion: 'Ir a la pantalla' });
  }

  pasos.forEach((p, i) => {
    if (!p.descripcion) p.descripcion = p.accion + (p.selector ? ' ' + p.selector : '');
    if (p.accion === 'goto' && p.ruta == null) p.ruta = ruta || '';
    for (const req of ACCIONES[p.accion]) {
      if (req === 'ruta') continue; // goto con ruta "" = la pantalla de inicio de la app
      if (!req.split('|').some(k => p[k] !== undefined && p[k] !== '')) {
        avisos.push('Paso ' + (i + 1) + ' (' + p.accion + '): le falta "' + req.replace('|', '" o "') + '".');
      }
    }
    if (p.selector && typeof p.selector === 'string' && !selectoresConocidos.has(p.selector) && !/^(body|table|tbody tr|table tbody tr)$/.test(p.selector)) {
      avisos.push('Paso ' + (i + 1) + ': el selector ' + p.selector + ' no apareció en la pantalla analizada — revisalo antes de guardar.');
    }
    if (p.accion === 'esperarFrame') {
      try { new RegExp(p.patron); } catch (e) { avisos.push('Paso ' + (i + 1) + ': el patrón "' + p.patron + '" no es una regex válida.'); }
    }
  });

  if (!pasos.some(p => /^assert/.test(p.accion))) avisos.push('El flujo no tiene ninguna verificación (assert…): solo ejecuta acciones, no comprueba el resultado.');
  const limpieza = obj.limpieza === true;
  if (limpieza && pasos.some(p => p.accion === 'clickTodos' && !/QA_/.test(p.selector || ''))) {
    avisos.push('Es un flujo de LIMPIEZA y algún "clickTodos" no filtra por "QA_": podría borrar datos reales. Revisalo con cuidado.');
  }

  return {
    flujo: {
      nombre: String(obj.nombre || descripcion).slice(0, 190),
      grupo: String(obj.grupo || grupoPorDefecto || '').trim().slice(0, 80) || null,
      descripcion: String(obj.descripcion || descripcion),
      modificaDatos: obj.modificaDatos !== false || limpieza,
      limpieza,
      autenticacion: obj.autenticacion === 'propia' ? 'propia' : null,
      pasos,
    },
    avisos,
  };
}

// ------------------------------------------------------------------------------------------------------------
// 4. Todo junto
// ------------------------------------------------------------------------------------------------------------

// proyecto = fila de "proyectos"; credenciales = { loginUrl, user, password } (opcionales si la app no pide login);
// ejemplos = flujos existentes del proyecto (se mandan 1-2 como referencia de estilo)
async function generar({ proyecto, descripcion, ruta, credenciales = {}, ejemplos = [] }) {
  const log = [];
  const base = credenciales.loginUrl || proyecto.login_url || proyecto.url_base;
  const url = new URL(ruta || '', base).toString();

  let browser;
  let mapaTexto, selectoresConocidos, pantalla;
  try {
    browser = await motor.lanzarNavegador();
    const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
    motor.adjuntarManejoDialogos(page, log);
    if (credenciales.user && credenciales.password) {
      const auth = await motor.intentarLogin(page, base, credenciales.user, credenciales.password, log, proyecto.selectores_login);
      if (!auth.ok) throw new Error('no se pudo iniciar sesión para analizar la pantalla: ' + auth.motivo);
    }
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1500); // pantallas que cargan su contenido por AJAX después del networkidle

    const frames = await mapearTodosLosFrames(page, proyecto.iframe_contenido);
    const modales = await explorarModales(page, url, proyecto.iframe_contenido, log);
    mapaTexto = mapaATexto(frames, modales, base);
    selectoresConocidos = new Set();
    frames.forEach(fr => fr.elementos.forEach(e => selectoresConocidos.add(e.sel)));
    modales.forEach(m => m.elementos.forEach(e => selectoresConocidos.add(e.sel)));
    frames.forEach(fr => (fr.tablas || []).forEach(t => selectoresConocidos.add(t.sel)));
    pantalla = {
      url: page.url(), titulo: await page.title(),
      elementos: frames.reduce((a, f) => a + f.elementos.length, 0),
      modales: modales.map(m => m.textoBoton),
    };
  } finally {
    if (browser) await browser.close();
  }

  const mensajes = construirMensajes({ descripcion, ruta, proyecto, mapaTexto, ejemplos: ejemplos.slice(0, 2) });
  const respuesta = await llamarIA(mensajes);
  const { flujo, avisos } = validarFlujo(extraerJson(respuesta), { ruta, selectoresConocidos, descripcion, grupoPorDefecto: pantalla.titulo });
  return { ok: true, flujo, avisos, pantalla, log };
}

// ------------------------------------------------------------------------------------------------------------
// 5. Corregir un flujo que falló
// ------------------------------------------------------------------------------------------------------------

const INSTRUCCIONES_CORRECCION = INSTRUCCIONES.replace(/\n9\. Respondé SOLO[\s\S]*$/, '') + `

AHORA TU TAREA ES OTRA: AJUSTAR un flujo que ya existe. Puede ser por dos motivos, que vas a ver más abajo en el mensaje:
- Un paso FALLÓ en su última ejecución: te paso el flujo, el resultado de cada paso (con el error y un diagnóstico
  automático) y el MAPA DE LA PANTALLA EN EL MOMENTO DEL FALLO. Decidí cuál de estos dos casos es:
  - "flujo": el flujo está mal escrito (selector que cambió o que no existe, falta un esperar/esperarFrame,
    verificación mal planteada, texto esperado distinto al real…). Devolvé el flujo CORREGIDO completo.
  - "app": el flujo está bien y es la APLICACIÓN la que no se comporta como debería (acepta datos inválidos, no
    guarda, muestra un error…). No inventes cambios para que pase: devolvé el flujo igual y explicá el bug en "hallazgo".
  Mantené los pasos que funcionaron salvo que haya un motivo claro.
- AJUSTE PREVENTIVO, sin ningún fallo (el mensaje te va a avisar explícitamente de este caso): el usuario solo quiere
  aplicarle un cambio al flujo de antemano (típicamente un tiempo de espera más largo, para que ni siquiera llegue a
  fallar). Acá no hay nada que diagnosticar: aplicá directamente sus instrucciones y devolvé SIEMPRE tipo:"flujo".

Si el usuario te dio INSTRUCCIONES (las vas a ver más abajo, en el mensaje), seguilas con PRIORIDAD sobre tu propio
criterio, incluso si eso cambia tu conclusión: por ejemplo, si vos hubieras dicho "app" (bug real) pero el usuario te
dice que es un problema de tiempos ("dale más tiempo de carga", "esperá a que cargue antes de comprobar X"), entonces
es "flujo": agregá o aumentá un paso {"accion":"esperar","ms":N} (2000-5000 según lo que pida) justo antes del paso
que falló (o donde el usuario indique, si es un ajuste preventivo), y devolvé tipo:"flujo". El usuario conoce el
comportamiento real de la app mejor que el diagnóstico
automático. Respondé SOLO con este JSON:
{"tipo": "flujo" | "app", "diagnostico": "explicación corta en español de qué pasó", "hallazgo": "solo si tipo=app: descripción del bug para el equipo", "flujo": {"nombre": "...", "grupo": "...", "descripcion": "...", "modificaDatos": true, "limpieza": false, "pasos": [ ... ]}}`;

// selectores que aparecen en un mapa ya convertido a texto ("  - SELECTOR | tipo | texto="…" …"). Además de cada
// selector tal cual, se da por válido "tag:has-text(texto)" para su texto visible: la IA suele escribir el enlace
// "Agregar cliente" como a:has-text("Agregar cliente") aunque en el mapa figure con su #id o su [title]
function selectoresDelMapa(texto) {
  const s = new Set();
  String(texto || '').split('\n').forEach(l => {
    const m = l.match(/^\s+- (.+?) \| (\w+)/);
    if (!m) return;
    s.add(m[1]);
    const t = l.match(/texto="([^"]+)"/);
    if (t) s.add(m[2] + ':has-text("' + t[1] + '")');
  });
  return s;
}

// flujo = el guardado; ejecucion = el JSON completo de su última ejecución (almacen.obtener), o null si el
// flujo nunca corrió o la última vez pasó bien y lo que se pide es un AJUSTE PREVENTIVO (ver "instrucciones");
// instrucciones = texto libre opcional del usuario, para guiar el ajuste además del diagnóstico automático
// (ej.: "usá el campo teléfono en vez de celular", "esta pantalla tarda en cargar, esperá 3s más antes de X")
async function corregir({ proyecto, flujo, ejecucion, credenciales = {}, instrucciones = '' }) {
  const log = [];
  const pasos = (ejecucion && ejecucion.pasos) || [];
  const fallido = pasos.find(p => !p.ok && !(flujo.pasos[p.numero - 1] || {}).opcional) || pasos.find(p => !p.ok);
  if (ejecucion && ejecucion.resumen && ejecucion.resumen.abortadoEnLogin) throw new Error('la ejecución se cortó en el LOGIN (usuario/contraseña de la app): eso no se arregla cambiando el flujo');
  if (ejecucion && !fallido && !instrucciones) throw new Error('esa ejecución no tiene ningún paso fallido: no hay nada que corregir');
  if (!ejecucion && !instrucciones) throw new Error('este flujo no tiene ninguna ejecución: escribí instrucciones para ajustarlo de todas formas');

  // mapa: si hay un paso que falló, se usa la pantalla guardada en el momento del fallo (+ lo que se abre desde
  // ella: los formularios de "Agregar/Nuevo/Editar…" suelen ser el paso siguiente al que falló, y sin verlos la
  // IA inventaría sus campos). Si no hay fallo (ajuste preventivo sobre un flujo que nunca corrió o que pasó
  // bien), se abre la pantalla donde EMPIEZA el flujo, igual que al generarlo. Se abre de nuevo en modo solo
  // lectura (explorarModales no pulsa guardar/borrar). Las ejecuciones antiguas, sin mapa guardado, también caen
  // en el caso "pantalla donde empieza el flujo".
  const base = credenciales.loginUrl || proyecto.login_url || proyecto.url_base;
  const guardado = fallido && fallido.pantallaAlFallar;
  let mapa = guardado && guardado.mapa;
  let origenMapa = guardado ? 'la pantalla en el momento del fallo (' + guardado.url + ')' : '';
  const primerGoto = flujo.pasos.find(p => p.accion === 'goto');
  const url = guardado && guardado.url && /^https?:/.test(guardado.url) ? guardado.url : new URL(primerGoto ? primerGoto.ruta || '' : '', base).toString();
  const puedeEntrar = flujo.autenticacion === 'propia' || (credenciales.user && credenciales.password);
  if (!mapa || puedeEntrar) {
    let browser;
    try {
      browser = await motor.lanzarNavegador();
      const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
      motor.adjuntarManejoDialogos(page, log);
      if (credenciales.user && credenciales.password && flujo.autenticacion !== 'propia') {
        const auth = await motor.intentarLogin(page, base, credenciales.user, credenciales.password, log, proyecto.selectores_login);
        if (!auth.ok) throw new Error('no se pudo iniciar sesión para analizar la pantalla: ' + auth.motivo);
      }
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1500);
      const frames = mapa ? [] : await mapearTodosLosFrames(page, proyecto.iframe_contenido);
      const modales = await explorarModales(page, url, proyecto.iframe_contenido, log);
      if (!mapa) {
        mapa = mapaATexto(frames, modales, base);
        origenMapa = 'la pantalla donde EMPIEZA el flujo (' + url + ')' +
          (fallido ? '; la ejecución es antigua y no guardó la pantalla del fallo' : '; ajuste preventivo, sin ningún paso fallido');
      } else if (modales.length) {
        mapa += '\n' + mapaATexto([], modales, base);
        origenMapa += ' + los formularios que se abren desde ella (' + modales.map(m => m.textoBoton).join(', ') + ')';
      }
    } catch (e) {
      if (!mapa) throw e;
      log.push('[corregir] no se pudieron abrir los formularios de la pantalla: ' + e.message.split('\n')[0]); // sigue con el mapa guardado
    } finally {
      if (browser) await browser.close();
    }
  }

  const resumenPasos = pasos.map(p => {
    const r = { numero: p.numero, accion: p.accion, descripcion: p.descripcion, ok: p.ok };
    ['error', 'diagnostico', 'nota', 'dialogos', 'valorUsado', 'selectorUsado'].forEach(k => { if (p[k] != null) r[k] = p[k]; });
    return r;
  });
  const mensajes = [
    { role: 'system', content: INSTRUCCIONES_CORRECCION },
    { role: 'user', content: [
      'PROYECTO: ' + proyecto.nombre + ' (URL base: ' + (proyecto.login_url || proyecto.url_base) + ')',
      '', 'FLUJO ACTUAL:', JSON.stringify({ nombre: flujo.nombre, grupo: flujo.grupo, descripcion: flujo.descripcion, modificaDatos: flujo.modificaDatos, limpieza: flujo.limpieza, pasos: flujo.pasos }),
      resumenPasos.length ? '\nRESULTADO DE LA ÚLTIMA EJECUCIÓN (paso a paso):\n' + JSON.stringify(resumenPasos)
        : '\n(Este flujo no tiene ninguna ejecución fallida: no hay ningún paso marcado como fallido. Es un AJUSTE PREVENTIVO — aplicá directamente las instrucciones del usuario, no hay nada que diagnosticar.)',
      fallido ? '\nPASO QUE FALLÓ: ' + fallido.numero + ' (' + fallido.accion + ') — ' + (fallido.error || '') : '',
      instrucciones ? '\nINSTRUCCIONES DEL USUARIO PARA ESTE AJUSTE (seguilas con prioridad' + (fallido ? ', además de arreglar el fallo' : '') + '):\n' + instrucciones : '',
      '', 'MAPA DE ' + origenMapa + ':', mapa,
    ].join('\n') },
  ];
  const bruto = extraerJson(await llamarIA(mensajes));
  const tipo = bruto.tipo === 'app' ? 'app' : 'flujo';
  // los selectores válidos: los del mapa + los de los pasos que SÍ funcionaron
  const conocidos = selectoresDelMapa(mapa);
  flujo.pasos.forEach((p, i) => { if (p.selector && pasos[i] && pasos[i].ok) conocidos.add(p.selector); });
  // "autenticacion: propia" es del flujo, no algo que decida la IA (y validarFlujo la necesita para no anteponer un goto)
  const candidato = { ...(bruto.flujo || { pasos: flujo.pasos }), autenticacion: flujo.autenticacion || null };
  const { flujo: propuesto, avisos } = validarFlujo(candidato, {
    ruta: '', selectoresConocidos: conocidos, descripcion: flujo.descripcion, grupoPorDefecto: flujo.grupo,
  });
  propuesto.nombre = flujo.nombre; // el nombre del flujo no cambia al corregirlo
  if (flujo.autenticacion) propuesto.autenticacion = flujo.autenticacion;
  return {
    ok: true, tipo, diagnostico: String(bruto.diagnostico || ''), hallazgo: tipo === 'app' ? String(bruto.hallazgo || bruto.diagnostico || '') : null,
    flujo: propuesto, avisos, origenMapa, pasoFallido: fallido ? fallido.numero : null, log,
  };
}

module.exports = { generar, corregir, selectoresDelMapa, mapearTodosLosFrames, explorarModales, mapaATexto, extraerJson, validarFlujo, construirMensajes, iaConfigurada: () => !!IA_URL, IA_MODELO };
