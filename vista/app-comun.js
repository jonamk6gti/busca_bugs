let lastResult = null;
let proyectoActualId = null; // proyecto elegido en el selector de arriba; lo fija index.html
let sesionUsuario = null;    // { id, usuario, nombre, rol }; lo fija verificarSesion() en index.html

// fetch() para la API: si el servidor responde 401 (sesión vencida o cerrada en otra pestaña), manda a
// /login.html en vez de dejar que cada pantalla se rompa a su manera. La propia llamada a /api/login
// queda afuera (esa SÍ puede devolver 401 con "contraseña incorrecta" sin que signifique cerrar sesión).
async function apiFetch(ruta, opts) {
  const r = await fetch(ruta, opts);
  if (r.status === 401 && ruta !== '/api/login') { location.href = '/login.html'; throw new Error('sesión no válida'); }
  return r;
}

// id random que genera el cliente antes de lanzar un análisis/flujo, para poder cancelarlo mientras corre
function nuevoRunId() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2)); }
async function cancelarEjecucion(runId) { try { await apiFetch('/api/ejecuciones/' + runId + '/cancelar', { method: 'POST' }); } catch (e) { /* noop */ } }

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v);
  }
  for (const c of children) {
    if (c == null) continue;
    n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return n;
}

function despacharRender(data) {
  if (data.tipo === 'auditoria') renderResultadoAuditoria(data);
  else if (data.tipo === 'profundo') renderResultadoProfundo(data);
  else if (data.tipo === 'flujo') renderResultadoFlujo(data);
  else renderResultado(data);
}

// abre en el panel de resultado una ejecución guardada (con sus capturas) y lleva la vista hasta ahí
async function abrirEjecucion(id) {
  const r = await fetch('/api/historial/' + id);
  if (!r.ok) throw new Error('ejecución no encontrada');
  despacharRender(await r.json());
  const panel = document.getElementById('resultPanel');
  if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// chips para filtrar filas (por defecto .estado-fila, pero sirve para cualquier selector) por su clase,
// con el número de cada una. Las que no tienen ninguna fila no se muestran. "inicial" es la opción elegida
// al montar (si existe). "opciones" y "claseFila" permiten reusar esto en otras listas (p.ej. el historial).
function barraFiltros(lista, inicial, alCambiar, opciones, claseFila) {
  claseFila = claseFila || 'estado-fila';
  opciones = opciones || [['todos', 'todos'], ['fail', '✘ fallan'], ['esperada', '⚠ falla esperada'], ['nunca', '– sin correr'], ['ok', '✔ pasan']];
  const barra = el('div', { class: 'estado-filtros' });
  const aplicar = (clave) => {
    barra.querySelectorAll('button').forEach(b => b.classList.toggle('activo', b.dataset.f === clave));
    lista.querySelectorAll('.' + claseFila).forEach(f => f.classList.toggle('oculto', clave !== 'todos' && !f.classList.contains(clave)));
    if (alCambiar) alCambiar(clave);
  };
  for (const [clave, texto] of opciones) {
    const n = lista.querySelectorAll(clave === 'todos' ? '.' + claseFila : '.' + claseFila + '.' + clave).length;
    if (!n && clave !== 'todos') continue;
    const b = el('button', { type: 'button', class: 'chip', 'data-f': clave }, texto + ' (' + n + ')');
    b.addEventListener('click', () => aplicar(clave));
    barra.appendChild(b);
  }
  aplicar(barra.querySelector('[data-f="' + inicial + '"]') ? inicial : 'todos');
  return barra;
}

// fallos primero: es lo que hay que mirar
const ORDEN_ESTADO = { fail: 0, esperada: 1, nunca: 2, ok: 3 };
let filtroEstado = 'todos'; // se conserva entre refrescos del tablero (se refresca tras cada flujo de una serie)
let filtroGrupo = '';       // '' = todos los grupos
let modoEstado = 'uno';     // 'uno' = solo la última ejecutada (con lo que arranca siempre la página); 'todos' = la lista completa

// arma una fila .estado-fila para un flujo (con su clase ok/fail/esperada/nunca, su click para abrir el informe
// y la pista "ver informe →" / "ver y corregir con IA →"). La usan tanto el modo "uno" como "todos".
function filaDeEstado(f, mostrarGrupo) {
  const u = f.ultima;
  let clase, icono, texto;
  if (!u) { clase = 'nunca'; icono = '–'; texto = 'sin correr'; }
  else if (u.abortadoEnLogin) { clase = 'fail'; icono = '✘'; texto = 'el login falló'; }
  else if (u.completo) { clase = 'ok'; icono = '✔'; texto = u.pasosOk + '/' + u.totalPasos + ' pasos'; }
  else if (f.fallaEsperada) { clase = 'esperada'; icono = '⚠'; texto = u.pasosOk + '/' + u.totalPasos + ' pasos · falla esperada'; }
  else { clase = 'fail'; icono = '✘'; texto = u.pasosOk + '/' + u.totalPasos + ' pasos'; }

  const fila = el('div', { class: 'estado-fila ' + clase, title: u ? 'Abrir el informe de la última ejecución (#' + u.id + ')' : 'Todavía no se ejecutó' },
    el('span', { class: 'ico' }, icono),
    el('span', { class: 'n' }, f.nombre,
      f.grupo && mostrarGrupo ? el('em', { class: 'grupo-tag' }, f.grupo) : null,
      f.limpieza ? el('em', { class: 'grupo-tag limpieza' }, 'limpieza') : null),
    el('span', { class: 'meta' }, texto + (u ? ' · ' + new Date(u.timestamp).toLocaleString() : ''))
  );
  if (f.hallazgo && u && !u.completo) fila.appendChild(el('span', { class: 'nota' }, 'hallazgo: ' + f.hallazgo));
  if (u) {
    fila.addEventListener('click', () => { abrirEjecucion(u.id).catch(() => {}); });
    fila.appendChild(el('span', { class: 'fila-ir' }, (clase === 'fail' || clase === 'esperada') ? 'ver y corregir con IA →' : 'ver informe →'));
  }
  fila.dataset.clase = clase;
  return fila;
}

// tablero: los flujos del catálogo con el resultado de su última ejecución guardada en disco.
// Por defecto ("uno") solo se ve la fila de la última ejecución del proyecto entero, para no abrumar con una
// lista larga; el desplegable deja elegir "ver todos" para el comportamiento completo de antes (con filtros).
async function cargarEstado() {
  const box = document.getElementById('estadoPruebas');
  if (!box) return;
  if (!proyectoActualId) { box.innerHTML = ''; return; }
  let flujos;
  try {
    const r = await apiFetch('/api/proyectos/' + proyectoActualId + '/estado');
    if (!r.ok) return;
    flujos = await r.json();
  } catch (e) { return; }

  box.innerHTML = '';
  if (!flujos.length) { box.appendChild(el('div', { class: 'hist-empty' }, 'Este proyecto todavía no tiene flujos.')); return; }

  const selModo = el('select', { class: 'grupo-select', 'aria-label': 'Cuántos mostrar' },
    el('option', { value: 'uno' }, 'solo la última ejecutada'),
    el('option', { value: 'todos' }, 'ver todos (' + flujos.length + ')'));
  selModo.value = modoEstado;
  selModo.addEventListener('change', () => { modoEstado = selModo.value; cargarEstado(); });
  box.appendChild(selModo);

  if (modoEstado === 'uno') {
    const conUltima = flujos.filter(f => f.ultima);
    if (!conUltima.length) { box.appendChild(el('div', { class: 'hist-empty' }, 'Ningún flujo se ejecutó todavía.')); return; }
    const masReciente = conUltima.reduce((a, b) => (new Date(b.ultima.timestamp) > new Date(a.ultima.timestamp) ? b : a));
    const lista = el('div', { class: 'estado-lista' }, filaDeEstado(masReciente, true));
    box.appendChild(lista);
    return;
  }

  // modo "todos": el tablero completo, con filtro de grupo y chips, como antes
  const grupos = [...new Set(flujos.map(f => f.grupo || 'Sin grupo'))].sort();
  if (filtroGrupo && !grupos.includes(filtroGrupo)) filtroGrupo = '';
  const flujosFiltrados = filtroGrupo ? flujos.filter(f => (f.grupo || 'Sin grupo') === filtroGrupo) : flujos;

  const cuenta = { ok: 0, fail: 0, esperada: 0, nunca: 0 };
  const filas = flujosFiltrados.map(f => {
    const fila = filaDeEstado(f, !filtroGrupo);
    cuenta[fila.dataset.clase]++;
    fila.dataset.orden = ORDEN_ESTADO[fila.dataset.clase];
    return fila;
  });
  filas.sort((a, b) => a.dataset.orden - b.dataset.orden);

  box.appendChild(el('div', { class: 'estado-resumen' },
    cuenta.ok + ' pasan · ' + cuenta.fail + ' fallan · ' + cuenta.esperada + ' fallan como se esperaba · ' + cuenta.nunca + ' sin correr' +
    ' — pulsa una fila para ver su último informe'));
  if (grupos.length > 1) {
    const sel = el('select', { class: 'grupo-select', 'aria-label': 'Filtrar por grupo' }, el('option', { value: '' }, 'todos los grupos'),
      ...grupos.map(g => el('option', { value: g }, g)));
    sel.value = filtroGrupo;
    sel.addEventListener('change', () => { filtroGrupo = sel.value; cargarEstado(); });
    box.appendChild(sel);
  }
  const lista = el('div', { class: 'estado-lista' });
  filas.forEach(f => lista.appendChild(f));
  if (filas.length) box.appendChild(barraFiltros(lista, filtroEstado, c => { filtroEstado = c; }));
  box.appendChild(lista);
}

let filtroHistorial = 'todos'; // se conserva entre refrescos, igual que filtroEstado

function fechaCorta(ts) {
  return new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function cargarHistorial() {
  const box = document.getElementById('historial');
  if (!box) return;
  cargarEstado();
  if (!proyectoActualId) { box.innerHTML = ''; return; }
  const res = await apiFetch('/api/historial?proyecto=' + proyectoActualId);
  const items = await res.json();
  pintarKpis(items);
  box.innerHTML = '';
  if (!items.length) { box.appendChild(el('div', { class: 'hist-empty' }, 'Sin análisis todavía.')); return; }
  const filas = items.map(it => {
    let tipo = 'Análisis simple', resultado = 'otros';
    if (it.tipo === 'auditoria') { tipo = 'Auditoría'; resultado = it.altos ? 'fail' : 'ok'; }
    else if (it.tipo === 'profundo') tipo = 'Rastreo';
    else if (it.tipo === 'flujo') { tipo = 'Flujo QA'; resultado = it.completo ? 'ok' : 'fail'; }
    const pasos = it.pasosOk != null ? it.pasosOk + '/' + it.totalPasos : '—';
    const estado = resultado === 'ok' ? el('span', { class: 'pill ok' }, '✔ Pasa')
      : resultado === 'fail' ? el('span', { class: 'pill err' }, '✘ Falla') : el('span', { class: 'pill mut' }, 'Informe');
    const tr = el('tr', { class: 'hist-item ' + resultado },
      el('td', {}, el('div', { class: 'celda-main' }, it.urlSolicitada || it.flujoNombre || '(sin URL)'), el('div', { class: 'celda-sub' }, tipo + ' · ' + fechaCorta(it.timestamp))),
      el('td', {}, pasos), el('td', {}, estado));
    tr.addEventListener('click', () => { abrirEjecucion(it.id).catch(() => {}); });
    return tr;
  });
  const tabla = el('table', { class: 'tabla' },
    el('thead', {}, el('tr', {}, ...['Ejecución', 'Pasos', 'Resultado'].map(t => el('th', {}, t)))),
    el('tbody', {}, ...filas));
  const lista = el('div', { class: 'tabla-wrap historial-lista' }, tabla);
  box.appendChild(barraFiltros(lista, filtroHistorial, c => { filtroHistorial = c; },
    [['todos', 'todos'], ['fail', '✘ fallan'], ['ok', '✔ pasan'], ['otros', 'rastreos / análisis']], 'hist-item'));
  box.appendChild(lista);
}

async function cargarFlujos() {
  const sel = document.getElementById('flujoSelect');
  if (!sel || !proyectoActualId) return;
  const res = await apiFetch('/api/proyectos/' + proyectoActualId + '/flujos');
  const items = await res.json();
  sel.innerHTML = '';
  items.forEach(f => {
    sel.appendChild(el('option', { value: f.id }, f.nombre + ' (' + f.pasos.length + ' pasos)'));
  });
}

function tabla(headers, rows) {
  const t = el('table');
  const thead = el('tr');
  headers.forEach(h => thead.appendChild(el('th', {}, h)));
  t.appendChild(el('thead', {}, thead));
  const tbody = el('tbody');
  rows.forEach(r => {
    const tr = el('tr');
    r.forEach((v, i) => tr.appendChild(el('td', i === 0 ? { class: 'mono-strong' } : {}, (v === 0 ? '0' : v) || '—')));
    tbody.appendChild(tr);
  });
  t.appendChild(tbody);
  return t;
}

function crearTabsYPaneles(defs) {
  const tabs = el('div', { class: 'tabs' });
  const panels = el('div');
  defs.forEach(([id, label], i) => {
    const t = el('div', { class: 'tab' + (i === 0 ? ' active' : ''), 'data-tab': id }, label);
    t.addEventListener('click', () => {
      tabs.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
      panels.querySelectorAll('.tabpanel').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      panels.querySelector('[data-panel="' + id + '"]').classList.add('active');
    });
    tabs.appendChild(t);
  });
  return { tabs, panels };
}

// --- generador de informe HTML autocontenido para descargar (mismo look & feel que la app,
//     sin dependencias externas: capturas embebidas en base64, todo en un solo archivo) ---
function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function statCard(n, l) {
  return "<div class='stat'><div class='n'>" + (n == null ? '—' : n) + "</div><div class='l'>" + escapeHtml(l) + "</div></div>";
}

function estiloInformeDescargable() {
  return [
    "*{box-sizing:border-box}",
    "html,body{margin:0;background:#f2f5f4;color:#0f2422;font-family:ui-monospace,'SF Mono','Cascadia Code',monospace}",
    "body{padding:28px 20px 60px;background-image:radial-gradient(circle at 15% -10%, rgba(0,168,154,.08), transparent 40%)}",
    ".wrap{max-width:980px;margin:0 auto}",
    ".hero{background:#fff;border:1px solid #dae3e1;border-radius:10px;padding:22px 24px;box-shadow:0 1px 2px rgba(15,36,34,.04),0 8px 24px rgba(15,36,34,.05)}",
    ".hero h1{margin:0;font-size:24px;color:#0f2422} .hero h1 span{color:#00a89a}",
    ".hero .meta{color:#4c6664;font-size:13px;margin-top:6px}",
    ".resultado-global{display:inline-block;margin-top:14px;padding:6px 14px;border-radius:999px;font-size:13px;font-weight:700;letter-spacing:.03em}",
    ".resultado-global.ok{background:rgba(15,138,79,.12);color:#0f8a4f;border:1px solid rgba(15,138,79,.3)}",
    ".resultado-global.fail{background:rgba(214,71,62,.12);color:#d6473e;border:1px solid rgba(214,71,62,.3)}",
    ".stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-top:18px}",
    ".stat{background:#eef2f1;border:1px solid #dae3e1;border-radius:8px;padding:10px 12px}",
    ".stat .n{font-size:22px;font-weight:700;color:#0f2422} .stat .l{font-size:11px;color:#4c6664;text-transform:uppercase;letter-spacing:.04em}",
    "h2.seccion{font-size:15px;text-transform:uppercase;letter-spacing:.05em;color:#00877c;margin:32px 0 12px;border-bottom:1px solid #dae3e1;padding-bottom:6px}",
    ".paso{background:#fff;border:1px solid #dae3e1;border-radius:10px;margin-bottom:12px;overflow:hidden}",
    ".paso.fail{border-color:rgba(214,71,62,.4)}",
    ".paso-head{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#eef2f1}",
    ".paso .num{font-weight:700;color:#8aa19e;min-width:22px}",
    ".paso .desc{flex:1;font-size:14px}",
    ".badge{font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px;white-space:nowrap}",
    ".badge.ok{background:rgba(15,138,79,.12);color:#0f8a4f}",
    ".badge.fail{background:rgba(214,71,62,.12);color:#d6473e}",
    ".paso-body{padding:12px 16px;font-size:13px;color:#4c6664}",
    ".paso-body .error{color:#d6473e;margin-bottom:6px}",
    ".paso-body .diag{color:#c07800;margin-bottom:10px}",
    ".paso-body img{max-width:100%;border:1px solid #dae3e1;border-radius:6px;margin-top:8px;display:block}",
    "table{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}",
    "th{text-align:left;color:#8aa19e;font-weight:600;font-size:11px;text-transform:uppercase;padding:6px 8px;border-bottom:1px solid #dae3e1}",
    "td{padding:6px 8px;border-bottom:1px solid #eef2f1;word-break:break-all}",
    "tr.rota td{color:#d6473e}",
    ".log-box{background:#fff;border:1px solid #dae3e1;border-radius:10px;padding:12px 16px;font-size:12px;color:#4c6664}",
    ".pie{text-align:center;color:#8aa19e;font-size:12px;margin-top:30px}",
  ].join('');
}

function cabeceraInformeFlujo(data) {
  const r = data.resumen || {};
  const global = r.completo ? 'ok' : 'fail';
  return [
    "<div class='hero'>",
    "<h1><span>&gt;_</span> Informe QA &middot; " + escapeHtml(data.flujoNombre || '') + "</h1>",
    "<div class='meta'>" + new Date(data.timestamp).toLocaleString() + "</div>",
    "<span class='resultado-global " + global + "'>" + (r.completo ? '✔ FLUJO COMPLETADO' : '✘ FLUJO CON FALLAS') + "</span>",
    "<div class='stats'>",
    statCard(r.totalPasos, 'Pasos totales'),
    statCard(r.pasosOk, 'Pasos OK'),
    statCard(r.pasosFallidos, 'Pasos fallidos'),
    statCard(data.autenticacion && data.autenticacion.ok ? 'sí' : 'no', 'Login verificado'),
    "</div></div>",
  ].join('');
}

function cuerpoInformeFlujo(data) {
  const partes = ["<h2 class='seccion'>Pasos ejecutados</h2>"];
  (data.pasos || []).forEach(p => {
    const cls = p.ok ? 'ok' : 'fail';
    partes.push("<div class='paso " + cls + "'>");
    partes.push("<div class='paso-head'><span class='num'>" + p.numero + "</span><span class='desc'>" + escapeHtml(p.descripcion) + "</span><span class='badge " + cls + "'>" + (p.ok ? '✔ OK' : '✘ FALLÓ') + "</span></div>");
    partes.push("<div class='paso-body'>");
    partes.push("<div>Acción: <strong>" + escapeHtml(p.accion) + "</strong></div>");
    if (p.error) partes.push("<div class='error'>Error: " + escapeHtml(p.error) + "</div>");
    if (p.diagnostico) partes.push("<div class='diag'>Diagnóstico: " + escapeHtml(p.diagnostico) + "</div>");
    if (p.nota) partes.push("<div class='diag'>Nota: " + escapeHtml(p.nota) + "</div>");
    if (p.dialogos && p.dialogos.length) partes.push("<div class='diag'>Alert de la app: " + escapeHtml(p.dialogos.join(' | ')) + "</div>");
    if (p.screenshot) partes.push("<img src='data:image/png;base64," + p.screenshot + "' alt='captura paso " + p.numero + "'>");
    partes.push("</div></div>");
  });
  if (data.log && data.log.length) {
    partes.push("<h2 class='seccion'>Log</h2><div class='log-box'>" + data.log.map(escapeHtml).join('<br>') + "</div>");
  }
  return partes.join('');
}

function cabeceraInformeProfundo(data) {
  const r = data.resumen || {};
  return [
    "<div class='hero'>",
    "<h1><span>&gt;_</span> Informe de rastreo profundo</h1>",
    "<div class='meta'>" + escapeHtml(data.urlSolicitada) + " &middot; " + new Date(data.timestamp).toLocaleString() + "</div>",
    "<div class='stats'>",
    statCard(r.paginasVisitadas, 'Páginas visitadas'),
    statCard(r.totalErroresConsola, 'Errores consola'),
    statCard(r.totalErroresJs, 'Excepciones JS'),
    statCard(r.totalRequestsFallidos, 'Requests fallidos'),
    statCard(r.totalResponsesError, 'Respuestas error'),
    statCard(r.totalModales, 'Modales'),
    statCard(r.linksChequeados, 'Links chequeados'),
    statCard(r.linksRotos, 'Links rotos'),
    "</div></div>",
  ].join('');
}

function cuerpoInformeProfundo(data) {
  const partes = ["<h2 class='seccion'>Páginas visitadas</h2>"];
  (data.paginas || []).forEach(p => {
    const nErrores = (p.erroresConsola ? p.erroresConsola.length : 0) + (p.erroresJs ? p.erroresJs.length : 0) +
      (p.requestsFallidos ? p.requestsFallidos.length : 0) + (p.responsesError ? p.responsesError.length : 0);
    const cls = (p.ok && !nErrores) ? 'ok' : 'fail';
    partes.push("<div class='paso " + cls + "'>");
    partes.push("<div class='paso-head'><span class='desc'>" + escapeHtml(p.titulo || p.url) + "</span><span class='badge " + cls + "'>" + nErrores + " error(es)</span></div>");
    partes.push("<div class='paso-body'>");
    partes.push("<div>" + escapeHtml(p.url) + " &middot; profundidad " + p.profundidad + "</div>");
    if (p.error) partes.push("<div class='error'>" + escapeHtml(p.error) + "</div>");
    if (p.screenshot) partes.push("<img src='data:image/png;base64," + p.screenshot + "' alt='captura'>");
    partes.push("</div></div>");
  });
  if (data.linksChequeados && data.linksChequeados.some(l => !l.ok)) {
    partes.push("<h2 class='seccion'>Links rotos</h2><table><thead><tr><th>URL</th><th>Estado</th></tr></thead><tbody>");
    data.linksChequeados.filter(l => !l.ok).forEach(l => {
      partes.push("<tr class='rota'><td>" + escapeHtml(l.href) + "</td><td>" + escapeHtml(l.estado) + "</td></tr>");
    });
    partes.push("</tbody></table>");
  }
  return partes.join('');
}

function cabeceraInformeSimple(data) {
  return [
    "<div class='hero'>",
    "<h1><span>&gt;_</span> Informe de análisis</h1>",
    "<div class='meta'>" + escapeHtml(data.titulo || '') + " &middot; " + escapeHtml(data.urlFinal || data.urlSolicitada || '') + " &middot; " + new Date(data.timestamp).toLocaleString() + "</div>",
    "</div>",
  ].join('');
}

function cuerpoInformeSimple(data) {
  const partes = [];
  if (data.screenshot) partes.push("<h2 class='seccion'>Screenshot</h2><img src='data:image/png;base64," + data.screenshot + "' alt='captura' style='max-width:100%;border:1px solid #dae3e1;border-radius:8px'>");
  if (data.buttons && data.buttons.length) {
    partes.push("<h2 class='seccion'>Botones</h2><table><tbody>");
    data.buttons.forEach(b => partes.push("<tr><td>" + escapeHtml(b) + "</td></tr>"));
    partes.push("</tbody></table>");
  }
  if (data.links && data.links.length) {
    partes.push("<h2 class='seccion'>Links</h2><table><thead><tr><th>Texto</th><th>URL</th></tr></thead><tbody>");
    data.links.forEach(l => partes.push("<tr><td>" + escapeHtml(l.text) + "</td><td>" + escapeHtml(l.href) + "</td></tr>"));
    partes.push("</tbody></table>");
  }
  return partes.join('');
}

function cabeceraInformeAuditoria(data) {
  const r = data.resumen || {};
  const pa = r.porArea || {};
  return [
    "<div class='hero'>",
    "<h1><span>&gt;_</span> Informe de auditoría</h1>",
    "<div class='meta'>" + escapeHtml(data.urlFinal || data.urlSolicitada) + " &middot; " + new Date(data.timestamp).toLocaleString() + "</div>",
    "<div class='stats'>",
    statCard(r.total, 'Hallazgos'), statCard(r.alta, 'Altos'), statCard(r.media, 'Medios'), statCard(r.baja, 'Bajos'),
    statCard(pa.seguridad, 'Seguridad'), statCard(pa.accesibilidad, 'Accesibilidad'), statCard(pa.rendimiento, 'Rendimiento'), statCard(pa.calidad, 'Calidad'),
    "</div></div>",
  ].join('');
}

function cuerpoInformeAuditoria(data) {
  const partes = ["<h2 class='seccion'>Hallazgos</h2>"];
  if (!(data.hallazgos || []).length) partes.push("<div class='log-box'>Sin hallazgos.</div>");
  (data.hallazgos || []).forEach(x => {
    const cls = x.severidad === 'alta' ? 'fail' : '';
    partes.push("<div class='paso " + cls + "'><div class='paso-head'><span class='badge " + (x.severidad === 'alta' ? 'fail' : 'ok') + "'>" + escapeHtml(x.severidad) + "</span><span class='desc'>" + escapeHtml(x.titulo) + "</span><span class='num'>" + escapeHtml(x.area) + "</span></div>");
    partes.push("<div class='paso-body'><div>" + escapeHtml(x.detalle) + "</div>" + (x.sugerencia ? "<div class='diag'>Sugerencia: " + escapeHtml(x.sugerencia) + "</div>" : '') + "</div></div>");
  });
  if (data.screenshot) partes.push("<h2 class='seccion'>Captura</h2><img src='data:image/png;base64," + data.screenshot + "' alt='captura' style='max-width:100%;border:1px solid #dae3e1;border-radius:8px'>");
  return partes.join('');
}

function construirInformeHTML(data) {
  const titulo = data.flujoNombre || data.titulo || data.urlSolicitada || 'Informe QA';
  const partes = [
    "<!doctype html><html lang='es'><head><meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width, initial-scale=1'>",
    "<title>Informe QA - " + escapeHtml(titulo) + "</title>",
    "<style>" + estiloInformeDescargable() + "</style></head><body><div class='wrap'>",
  ];
  if (data.tipo === 'flujo') {
    partes.push(cabeceraInformeFlujo(data));
    partes.push(cuerpoInformeFlujo(data));
  } else if (data.tipo === 'auditoria') {
    partes.push(cabeceraInformeAuditoria(data));
    partes.push(cuerpoInformeAuditoria(data));
  } else if (data.tipo === 'profundo') {
    partes.push(cabeceraInformeProfundo(data));
    partes.push(cuerpoInformeProfundo(data));
  } else {
    partes.push(cabeceraInformeSimple(data));
    partes.push(cuerpoInformeSimple(data));
  }
  partes.push("<div class='pie'>Generado por ALC Inspector el " + new Date().toLocaleString() + "</div>");
  partes.push("</div></body></html>");
  return partes.join('');
}

function crearToolbar() {
  return el('div', { class: 'toolbar' },
    el('button', { class: 'btn ghost', id: 'btnCopy' }, '⧉ copiar JSON'),
    el('button', { class: 'btn ghost', id: 'btnDownload' }, '⬇ descargar informe (HTML)'),
    el('button', { class: 'btn ghost', id: 'btnCompartir' }, '🔗 copiar link público')
  );
}

// copia al portapapeles con fallback: navigator.clipboard requiere contexto seguro (HTTPS/localhost)
// y esta app corre en http:// plano, así que sin este fallback el botón no hace nada.
function copiarConFallback(texto) {
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) resolve(); else reject(new Error('execCommand copy falló'));
    } catch (e) {
      reject(e);
    }
  });
}

function copiarAlPortapapeles(texto) {
  if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(texto).catch(() => copiarConFallback(texto));
  }
  return copiarConFallback(texto);
}

function feedbackBoton(btn, mensajeOk) {
  const original = btn.textContent;
  return (ok) => {
    btn.textContent = ok ? mensajeOk : '✘ no se pudo copiar';
    setTimeout(() => { btn.textContent = original; }, 1800);
  };
}

function activarToolbar(nombreArchivo) {
  document.getElementById('btnCopy').addEventListener('click', () => {
    const btn = document.getElementById('btnCopy');
    const avisar = feedbackBoton(btn, '✓ copiado');
    copiarAlPortapapeles(JSON.stringify(lastResult, null, 2)).then(() => avisar(true)).catch(() => avisar(false));
  });
  document.getElementById('btnDownload').addEventListener('click', () => {
    const html = construirInformeHTML(lastResult);
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombreArchivo + '-' + Date.now() + '.html';
    a.click();
  });
  const btnCompartir = document.getElementById('btnCompartir');
  if (btnCompartir) {
    btnCompartir.addEventListener('click', () => {
      const link = location.origin + '/informe/' + lastResult.id;
      const avisar = feedbackBoton(btnCompartir, '✓ link copiado');
      copiarAlPortapapeles(link).then(() => avisar(true)).catch(() => avisar(false));
    });
  }
}

function crearGaleria(items) {
  const validos = (items || []).filter(function (it) { return it && it.screenshot; });
  if (!validos.length) return null;

  const cont = el('div', { class: 'galeria' });
  const main = el('div', { class: 'galeria-main' });
  const img = el('img', { src: 'data:image/png;base64,' + validos[0].screenshot, alt: 'captura' });
  const btnPrev = el('div', { class: 'galeria-nav prev', title: 'Anterior' }, '‹');
  const btnNext = el('div', { class: 'galeria-nav next', title: 'Siguiente' }, '›');
  main.appendChild(img);
  if (validos.length > 1) { main.appendChild(btnPrev); main.appendChild(btnNext); }
  const caption = el('div', { class: 'galeria-caption' });
  const thumbs = el('div', { class: 'galeria-thumbs' });

  const thumbEls = validos.map(function (it) {
    const t = el('img', { class: 'galeria-thumb', src: 'data:image/png;base64,' + it.screenshot, alt: 'miniatura' });
    thumbs.appendChild(t);
    return t;
  });

  let idx = 0;
  function mostrar(i) {
    idx = ((i % validos.length) + validos.length) % validos.length;
    const it = validos[idx];
    img.src = 'data:image/png;base64,' + it.screenshot;
    caption.innerHTML = '';
    const etiqueta = (idx + 1) + ' / ' + validos.length + (it.numero != null ? (' — Paso ' + it.numero + ': ' + (it.descripcion || '')) : (it.descripcion ? ' — ' + it.descripcion : ''));
    caption.appendChild(el('span', {}, etiqueta));
    if (it.ok !== undefined && it.ok !== null) {
      caption.appendChild(el('span', { class: 'estado ' + (it.ok ? 'ok' : 'fail') }, it.ok ? '✓ OK' : '✗ FALLÓ'));
    }
    thumbEls.forEach(function (t, j) { t.classList.toggle('activo', j === idx); });
    if (thumbEls[idx].scrollIntoView) thumbEls[idx].scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  btnPrev.addEventListener('click', function () { mostrar(idx - 1); });
  btnNext.addEventListener('click', function () { mostrar(idx + 1); });
  thumbEls.forEach(function (t, j) { t.addEventListener('click', function () { mostrar(j); }); });
  img.addEventListener('click', function () { window.open(img.src, '_blank'); });

  cont.appendChild(main);
  cont.appendChild(caption);
  if (validos.length > 1) cont.appendChild(thumbs);
  mostrar(0);
  return cont;
}

function renderResultado(data) {
  lastResult = data;
  const body = document.getElementById('resultBody');
  body.innerHTML = '';

  if (!data.ok) {
    body.appendChild(el('div', { class: 'err-box' }, 'Error: ' + data.error));
    if (data.log && data.log.length) {
      const logbox = el('div', { style: 'margin-top:10px' });
      data.log.forEach(l => logbox.appendChild(el('div', { class: 'log-line' }, l)));
      body.appendChild(logbox);
    }
    return;
  }

  body.appendChild(crearToolbar());

  const { tabs, panels } = crearTabsYPaneles([
    ['overview', 'Resumen'],
    ['screenshot', 'Screenshot'],
    ['inputs', 'Inputs (' + data.inputs.length + ')'],
    ['forms', 'Forms (' + data.forms.length + ')'],
    ['buttons', 'Botones (' + data.buttons.length + ')'],
    ['links', 'Links (' + data.links.length + ')'],
    ['json', 'JSON crudo'],
  ]);
  body.appendChild(tabs);

  const overview = el('div', { class: 'tabpanel active', 'data-panel': 'overview' },
    el('div', { class: 'kv' },
      el('div', {}, 'Título'), el('div', {}, data.titulo || '—'),
      el('div', {}, 'URL final'), el('div', {}, data.urlFinal),
      el('div', {}, 'Analizado'), el('div', {}, new Date(data.timestamp).toLocaleString()),
    ),
    (data.log && data.log.length) ? el('div', {}, ...data.log.map(l => el('div', { class: 'log-line' }, l))) : el('span')
  );
  panels.appendChild(overview);

  const shot = el('div', { class: 'tabpanel', 'data-panel': 'screenshot' },
    el('div', { class: 'shot' }, el('img', { src: 'data:image/png;base64,' + data.screenshot }))
  );
  panels.appendChild(shot);

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'inputs' },
    tabla(['id', 'name', 'tag', 'type'], data.inputs.map(i => [i.id, i.name, i.tag, i.type]))
  ));
  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'forms' },
    data.forms.length ? tabla(['id', 'action', 'method'], data.forms.map(f => [f.id, f.action, f.method]))
                       : el('div', { class: 'hist-empty' }, 'Sin <form> detectados (probablemente todo vía AJAX/modal).')
  ));
  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'buttons' },
    el('div', { class: 'chips' }, ...data.buttons.map(b => el('span', { class: 'chip' }, b)))
  ));
  const linkBox = el('div', { class: 'tabpanel linklist', 'data-panel': 'links' });
  data.links.slice(0, 80).forEach(l => {
    linkBox.appendChild(el('div', { class: 'linkrow' },
      el('a', { href: l.href, target: '_blank', rel: 'noopener' }, l.text),
      el('span', {}, l.href)
    ));
  });
  panels.appendChild(linkBox);

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'json' },
    el('pre', {}, JSON.stringify(data, null, 2))
  ));

  body.appendChild(panels);
  activarToolbar('informe');
}

function renderResultadoAuditoria(data) {
  lastResult = data;
  const body = document.getElementById('resultBody');
  body.innerHTML = '';

  if (!data.ok) {
    body.appendChild(el('div', { class: 'err-box' }, 'Error: ' + data.error));
    if (data.log && data.log.length) {
      const logbox = el('div', { style: 'margin-top:10px' });
      data.log.forEach(l => logbox.appendChild(el('div', { class: 'log-line' }, l)));
      body.appendChild(logbox);
    }
    return;
  }

  const r = data.resumen || {};
  const pa = r.porArea || {};
  const seg = data.seguridad || {};
  const acc = data.accesibilidad || {};
  const rend = data.rendimiento || {};
  const nav = rend.navegacion || {};

  body.appendChild(crearToolbar());
  const { tabs, panels } = crearTabsYPaneles([
    ['resumen', 'Resumen'],
    ['hallazgos', 'Hallazgos (' + (r.total || 0) + ')'],
    ['seguridad', 'Seguridad'],
    ['accesibilidad', 'Accesibilidad (' + (acc.violaciones || []).length + ')'],
    ['rendimiento', 'Rendimiento'],
    ['screenshot', 'Screenshot'],
    ['json', 'JSON crudo'],
  ]);
  body.appendChild(tabs);

  panels.appendChild(el('div', { class: 'tabpanel active', 'data-panel': 'resumen' },
    el('div', { class: 'kv' },
      el('div', {}, 'URL auditada'), el('div', {}, data.urlFinal || data.urlSolicitada),
      el('div', {}, 'Título'), el('div', {}, data.titulo || '—'),
      el('div', {}, 'Auditado'), el('div', {}, new Date(data.timestamp).toLocaleString()),
      el('div', {}, 'Hallazgos'), el('div', {}, (r.total || 0) + ' — ' + (r.alta || 0) + ' altos · ' + (r.media || 0) + ' medios · ' + (r.baja || 0) + ' bajos'),
      el('div', {}, 'Seguridad'), el('div', {}, String(pa.seguridad || 0)),
      el('div', {}, 'Accesibilidad'), el('div', {}, String(pa.accesibilidad || 0)),
      el('div', {}, 'Rendimiento'), el('div', {}, String(pa.rendimiento || 0)),
      el('div', {}, 'Calidad'), el('div', {}, String(pa.calidad || 0)),
    ),
    (data.log && data.log.length) ? el('div', {}, ...data.log.map(l => el('div', { class: 'log-line' }, l))) : el('span')
  ));

  const hall = el('div', { class: 'tabpanel', 'data-panel': 'hallazgos' });
  (data.hallazgos || []).forEach(x => {
    const b = el('div', { class: 'pagina-bloque hall-' + x.severidad },
      el('div', { class: 'hall-cab' }, el('span', { class: 'hall-sev' }, x.severidad), el('span', { class: 'hall-area' }, x.area), el('span', { class: 'hall-tit' }, x.titulo)),
      el('div', { class: 'log-line' }, x.detalle)
    );
    if (x.sugerencia) b.appendChild(el('div', { class: 'log-line', style: 'color:var(--teal-dim)' }, 'sugerencia: ' + x.sugerencia));
    hall.appendChild(b);
  });
  if (!(data.hallazgos || []).length) hall.appendChild(el('div', { class: 'hist-empty' }, 'Sin hallazgos.'));
  panels.appendChild(hall);

  const cab = Object.entries(seg.cabeceras || {}).map(([k, v]) => [k, String(v).slice(0, 160)]);
  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'seguridad' },
    el('div', { class: 'kv' }, el('div', {}, 'HTTPS'), el('div', {}, seg.https ? 'sí' : 'NO')),
    el('h3', { class: 'sub' }, 'Cookies (' + (seg.cookies || []).length + ')'),
    (seg.cookies || []).length ? tabla(['nombre', 'secure', 'httpOnly', 'sameSite'], seg.cookies.map(c => [c.nombre, c.secure ? 'sí' : 'NO', c.httpOnly ? 'sí' : 'NO', c.sameSite])) : el('div', { class: 'hist-empty' }, 'Sin cookies.'),
    el('h3', { class: 'sub' }, 'Cabeceras de la respuesta'),
    tabla(['cabecera', 'valor'], cab)
  ));

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'accesibilidad' },
    (acc.violaciones || []).length
      ? tabla(['impacto', 'regla', 'elementos', 'dónde', 'ejemplo'], acc.violaciones.map(v => [v.impacto, v.ayuda + ' (' + v.id + ')', String(v.nodos), v.frame, v.ejemplo]))
      : el('div', { class: 'hist-empty' }, 'axe-core no encontró violaciones.')
  ));

  const kb = n => (n / 1024).toFixed(0) + ' KB';
  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'rendimiento' },
    el('div', { class: 'kv' },
      el('div', {}, 'Primer byte (TTFB)'), el('div', {}, nav.ttfb != null ? nav.ttfb + ' ms' : '—'),
      el('div', {}, 'DOM listo'), el('div', {}, nav.dcl != null ? nav.dcl + ' ms' : '—'),
      el('div', {}, 'Carga completa'), el('div', {}, nav.carga != null ? nav.carga + ' ms' : '—'),
      el('div', {}, 'Recursos'), el('div', {}, String(rend.recursos || 0)),
      el('div', {}, 'Peso transferido'), el('div', {}, kb(rend.bytes || 0)),
      el('div', {}, 'Elementos del DOM'), el('div', {}, String(rend.nodosDom || 0)),
    ),
    el('h3', { class: 'sub' }, 'Recursos más lentos'),
    tabla(['ms', 'tipo', 'url'], (rend.masLentos || []).map(x => [String(x.ms), x.tipo, x.url.slice(0, 110)])),
    el('h3', { class: 'sub' }, 'Recursos más pesados'),
    tabla(['bytes', 'tipo', 'url'], (rend.masPesados || []).map(x => [kb(x.bytes), x.tipo, x.url.slice(0, 110)]))
  ));

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'screenshot' },
    el('div', { class: 'shot' }, el('img', { src: 'data:image/png;base64,' + data.screenshot }))
  ));
  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'json' }, el('pre', {}, JSON.stringify(data, null, 2))));

  body.appendChild(panels);
  activarToolbar('informe-auditoria');
}

function renderResultadoProfundo(data) {
  lastResult = data;
  const body = document.getElementById('resultBody');
  body.innerHTML = '';

  if (!data.ok) {
    body.appendChild(el('div', { class: 'err-box' }, 'Error: ' + data.error));
    if (data.log && data.log.length) {
      const logbox = el('div', { style: 'margin-top:10px' });
      data.log.forEach(l => logbox.appendChild(el('div', { class: 'log-line' }, l)));
      body.appendChild(logbox);
    }
    return;
  }

  const r = data.resumen || {};
  const totalErrores = (r.totalErroresConsola || 0) + (r.totalErroresJs || 0) + (r.totalRequestsFallidos || 0) + (r.totalResponsesError || 0);

  body.appendChild(crearToolbar());

  const { tabs, panels } = crearTabsYPaneles([
    ['resumen', 'Resumen'],
    ['paginas', 'Páginas (' + (r.paginasVisitadas || 0) + ')'],
    ['errores', 'Errores (' + totalErrores + ')'],
    ['linksrotos', 'Links rotos (' + (r.linksRotos || 0) + ')'],
    ['json', 'JSON crudo'],
  ]);
  body.appendChild(tabs);

  const resumenPanel = el('div', { class: 'tabpanel active', 'data-panel': 'resumen' },
    el('div', { class: 'kv' },
      el('div', {}, 'URL inicial'), el('div', {}, data.urlSolicitada),
      el('div', {}, 'Páginas rastreadas'), el('div', {}, String(r.paginasVisitadas || 0)),
      el('div', {}, 'Errores de consola'), el('div', {}, String(r.totalErroresConsola || 0)),
      el('div', {}, 'Excepciones JS'), el('div', {}, String(r.totalErroresJs || 0)),
      el('div', {}, 'Requests fallidos'), el('div', {}, String(r.totalRequestsFallidos || 0)),
      el('div', {}, 'Respuestas 4xx/5xx'), el('div', {}, String(r.totalResponsesError || 0)),
      el('div', {}, 'Modales inspeccionados'), el('div', {}, String(r.totalModales || 0)),
      el('div', {}, 'Links chequeados'), el('div', {}, String(r.linksChequeados || 0)),
      el('div', {}, 'Links rotos'), el('div', {}, String(r.linksRotos || 0)),
    ),
    (data.log && data.log.length) ? el('div', {}, ...data.log.map(l => el('div', { class: 'log-line' }, l))) : el('span')
  );
  panels.appendChild(resumenPanel);

  const paginasPanel = el('div', { class: 'tabpanel', 'data-panel': 'paginas' });
  const galeriaPaginas = crearGaleria((data.paginas || []).map(p => ({
    screenshot: p.screenshot,
    ok: p.ok,
    descripcion: (p.titulo || p.url || ''),
  })));
  if (galeriaPaginas) paginasPanel.appendChild(galeriaPaginas);
  (data.paginas || []).forEach(p => {
    const nErr = (p.erroresConsola ? p.erroresConsola.length : 0)
      + (p.erroresJs ? p.erroresJs.length : 0)
      + (p.requestsFallidos ? p.requestsFallidos.length : 0)
      + (p.responsesError ? p.responsesError.length : 0);

    const bloque = el('div', { class: 'pagina-bloque' },
      el('div', { class: 'kv' },
        el('div', {}, 'URL'), el('div', {}, p.url),
        el('div', {}, 'Título'), el('div', {}, p.titulo || (p.ok ? '—' : 'ERROR: ' + p.error)),
        el('div', {}, 'Profundidad'), el('div', {}, String(p.profundidad)),
        el('div', {}, 'Errores'), el('div', {}, String(nErr) + (nErr ? ' ⚠' : ' —')),
        el('div', {}, 'Modales'), el('div', {}, String((p.modales || []).length)),
      )
    );

    if (p.ok && p.buttons && p.buttons.length) {
      bloque.appendChild(el('div', { class: 'chips' }, ...p.buttons.slice(0, 15).map(b => el('span', { class: 'chip' }, b))));
    }

    if (nErr) {
      const errBox = el('div', { style: 'margin-top:10px' });
      (p.erroresConsola || []).forEach(m => errBox.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, 'consola: ' + m)));
      (p.erroresJs || []).forEach(m => errBox.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, 'js: ' + m)));
      (p.requestsFallidos || []).forEach(m => errBox.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, 'request fallido: ' + m.url + ' (' + m.error + ')')));
      (p.responsesError || []).forEach(m => errBox.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, m.status + ' — ' + m.url)));
      bloque.appendChild(errBox);
    }

    if ((p.modales || []).length) {
      const modBox = el('div', { style: 'margin-top:10px' });
      p.modales.forEach(m => {
        const detalle = m.campos ? (m.campos.length + ' campos detectados') : (m.omitido || m.nota || '');
        modBox.appendChild(el('div', { class: 'log-line' }, 'modal "' + m.trigger + '" — ' + detalle));
      });
      bloque.appendChild(modBox);
    }

    paginasPanel.appendChild(bloque);
  });
  if (!(data.paginas || []).length) paginasPanel.appendChild(el('div', { class: 'hist-empty' }, 'Sin páginas rastreadas.'));
  panels.appendChild(paginasPanel);

  const erroresPanel = el('div', { class: 'tabpanel', 'data-panel': 'errores' });
  let hayErrores = false;
  (data.paginas || []).forEach(p => {
    const items = [
      ...(p.erroresConsola || []).map(m => 'consola: ' + m),
      ...(p.erroresJs || []).map(m => 'js: ' + m),
      ...(p.requestsFallidos || []).map(m => 'request fallido: ' + m.url + ' (' + m.error + ')'),
      ...(p.responsesError || []).map(m => m.status + ' — ' + m.url),
    ];
    if (items.length) {
      hayErrores = true;
      erroresPanel.appendChild(el('div', { class: 'kv', style: 'margin-bottom:2px' },
        el('div', {}, 'en'), el('div', { class: 'mono-strong' }, p.url)
      ));
      items.forEach(t => erroresPanel.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, t)));
    }
  });
  if (!hayErrores) erroresPanel.appendChild(el('div', { class: 'hist-empty' }, 'Sin errores de consola/red detectados.'));
  panels.appendChild(erroresPanel);

  const rotosPanel = el('div', { class: 'tabpanel', 'data-panel': 'linksrotos' });
  const rotos = (data.linksChequeados || []).filter(l => !l.ok);
  if (rotos.length) {
    rotosPanel.appendChild(tabla(['estado', 'url'], rotos.map(l => [String(l.estado), l.href])));
  } else {
    rotosPanel.appendChild(el('div', { class: 'hist-empty' }, 'Ningún link roto entre los ' + (data.linksChequeados || []).length + ' chequeados.'));
  }
  panels.appendChild(rotosPanel);

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'json' },
    el('pre', {}, JSON.stringify(data, null, 2))
  ));

  body.appendChild(panels);
  activarToolbar('informe-profundo');
}

function renderResultadoFlujo(data) {
  lastResult = data;
  const body = document.getElementById('resultBody');
  body.innerHTML = '';

  if (!data.ok) {
    body.appendChild(el('div', { class: 'err-box' }, 'Error: ' + data.error));
    if (data.log && data.log.length) {
      const logbox = el('div', { style: 'margin-top:10px' });
      data.log.forEach(l => logbox.appendChild(el('div', { class: 'log-line' }, l)));
      body.appendChild(logbox);
    }
    return;
  }

  const toolbar = crearToolbar();
  body.appendChild(toolbar);

  const auth = data.autenticacion || {};
  const r = data.resumen || {};
  // "corregir con IA" solo en el panel (index.html define corregirFlujoConIA; el informe público no) y si el flujo
  // falló sin que fuera por el login (eso no se arregla cambiando pasos)
  if (!r.completo && !r.abortadoEnLogin && data.flujoId && typeof corregirFlujoConIA === 'function' && Number(data.proyectoId) === proyectoActualId) {
    const b = el('button', { class: 'btn ghost', title: 'La IA revisa esta ejecución y propone el arreglo en el editor' }, '🔧 corregir con IA');
    b.addEventListener('click', () => corregirFlujoConIA(data.flujoId, data.id));
    toolbar.insertBefore(b, toolbar.firstChild);
  }

  if (!auth.ok) {
    body.appendChild(el('div', { class: 'err-box' },
      'El login no se pudo verificar — el flujo no llegó a ejecutarse. Motivo: ' + (auth.motivo || 'desconocido')
    ));
    if (data.log && data.log.length) {
      const logbox = el('div', { style: 'margin-top:10px' });
      data.log.forEach(l => logbox.appendChild(el('div', { class: 'log-line' }, l)));
      body.appendChild(logbox);
    }
    return;
  }

  const { tabs, panels } = crearTabsYPaneles([
    ['resumen', 'Resumen'],
    ['pasos', 'Pasos (' + (r.pasosOk || 0) + '/' + (r.totalPasos || 0) + ')'],
    ['json', 'JSON crudo'],
  ]);
  body.appendChild(tabs);

  const dp = data.datosDePrueba || {};
  const resumenPanel = el('div', { class: 'tabpanel active', 'data-panel': 'resumen' },
    el('div', { class: 'kv' },
      el('div', {}, 'Flujo'), el('div', {}, data.flujoNombre || data.flujoId),
      el('div', {}, 'Autenticación'), el('div', {}, auth.motivo || '—'),
      el('div', {}, 'Datos de prueba'), el('div', {}, dp.nombre ? (dp.nombre + ' / ' + dp.email) : '—'),
      el('div', {}, 'Pasos totales'), el('div', {}, String(r.totalPasos || 0)),
      el('div', {}, 'Pasos OK'), el('div', {}, String(r.pasosOk || 0)),
      el('div', {}, 'Pasos fallidos'), el('div', {}, String(r.pasosFallidos || 0)),
      el('div', {}, 'Flujo completo'), el('div', {}, r.completo ? 'sí ✓' : 'no — se detuvo antes de terminar'),
    ),
    (data.log && data.log.length) ? el('div', {}, ...data.log.map(l => el('div', { class: 'log-line' }, l))) : el('span')
  );
  panels.appendChild(resumenPanel);

  const pasosPanel = el('div', { class: 'tabpanel', 'data-panel': 'pasos' });
  const galeriaPasos = crearGaleria(data.pasos);
  if (galeriaPasos) pasosPanel.appendChild(galeriaPasos);
  (data.pasos || []).forEach(p => {
    const bloque = el('div', { class: 'pagina-bloque ' + (p.ok ? 'paso-ok' : 'paso-fail') },
      el('div', { class: 'kv' },
        el('div', {}, 'Paso'), el('div', {}, p.numero + '. ' + p.descripcion),
        el('div', {}, 'Acción'), el('div', {}, p.accion),
        el('div', {}, 'Resultado'), el('div', {}, p.ok ? '✓ OK' : '✗ FALLÓ'),
      )
    );
    if (!p.ok) {
      bloque.appendChild(el('div', { class: 'log-line', style: 'color:var(--red)' }, 'error: ' + p.error));
      if (p.diagnostico) {
        bloque.appendChild(el('div', { class: 'log-line', style: 'color:var(--amber)' }, 'diagnóstico: ' + p.diagnostico));
      }
    }
    if (p.nota) bloque.appendChild(el('div', { class: 'log-line', style: 'color:var(--amber)' }, 'nota: ' + p.nota));
    if (p.dialogos && p.dialogos.length) bloque.appendChild(el('div', { class: 'log-line', style: 'color:var(--amber)' }, 'alert de la app: ' + p.dialogos.join(' | ')));
    if (p.valorUsado != null && p.accion.indexOf('ontar') !== -1) {
      bloque.appendChild(el('div', { class: 'log-line' }, 'elementos contados: ' + p.valorUsado));
    }
    pasosPanel.appendChild(bloque);
  });
  if (!(data.pasos || []).length) pasosPanel.appendChild(el('div', { class: 'hist-empty' }, 'El flujo no llegó a ejecutar ningún paso.'));
  panels.appendChild(pasosPanel);

  panels.appendChild(el('div', { class: 'tabpanel', 'data-panel': 'json' },
    el('pre', {}, JSON.stringify(data, null, 2))
  ));

  body.appendChild(panels);
  activarToolbar('informe-flujo');
}

// indicadores del panel general: calculados con el historial que ya se carga (no hay endpoint extra)
function pintarKpis(items) {
  const box = document.getElementById('kpis');
  if (!box) return;
  const DIA = 86400000, ahora = Date.now(), hoy = new Date().toDateString();
  const ejecHoy = items.filter(it => new Date(it.timestamp).toDateString() === hoy).length;
  const semana = items.filter(it => ahora - new Date(it.timestamp).getTime() < 7 * DIA && (it.tipo === 'flujo' || it.tipo === 'auditoria'));
  const okSemana = semana.filter(it => it.tipo === 'flujo' ? it.completo : !it.altos).length;
  const tasa = semana.length ? Math.round(okSemana / semana.length * 100) + '%' : '—';
  const proyectos = [...document.querySelectorAll('#proyectoSelect option')].filter(o => o.value && !o.disabled).length;
  const ultima = items[0] ? new Date(items[0].timestamp).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ninguna';
  const kpi = (label, val, sub) => '<div class="kpi"><span class="kpi-label">' + label + '</span><span class="kpi-val">' + val + '</span>' + (sub ? '<span class="kpi-sub">' + sub + '</span>' : '') + '</div>';
  box.innerHTML = kpi('Proyectos', proyectos, '') + kpi('Ejecuciones hoy', ejecHoy, '') +
    kpi('Éxito (7 días)', tasa, okSemana + ' de ' + semana.length) + kpi('Última ejecución', ultima, '');
}
