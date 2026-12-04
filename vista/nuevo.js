/* ALCWARE QA — nueva interfaz: conectada a la API real. */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DIA = 86400000;

const IC = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  xCircle: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7C3.42 8.16 7.26 5 12 5s8.58 3.16 9.94 6.65a1 1 0 0 1 0 .7C20.58 15.84 16.74 19 12 19s-8.58-3.16-9.94-6.65Z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  settings: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  route2: '<path d="M3 12h18"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/>',
};
const ic = (n, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none">${IC[n] || ''}</svg>`;

function toast(msg, tipo = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + tipo;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}

async function api(ruta, opts = {}) {
  const r = await fetch(ruta, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (r.status === 401 && ruta !== '/api/login') { location.href = 'login.html'; throw new Error('sesión no válida'); }
  let body = null;
  try { body = await r.json(); } catch (e) { body = null; }
  if (!r.ok) { const err = new Error((body && body.error) || ('error ' + r.status)); err.body = body; throw err; }
  return body;
}

const nuevoRunId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2));
function fecha(ts) {
  if (!ts) return '—';
  return new Date(String(ts).replace(' ', 'T')).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
const esPlantilla = (p) => /^Plantillas ·/.test(p.nombre);
const TIPO = { flujo: 'Flujo QA', auditoria: 'Auditoría', profundo: 'Rastreo', simple: 'Análisis simple', agente: 'Agente de seguridad' };

function estadoDe(it) {
  if (it.tipo === 'flujo') return it.completo ? 'completada' : 'fallida';
  if (it.tipo === 'auditoria') return it.altos ? 'fallida' : 'completada';
  return it.ok === false ? 'fallida' : 'completada';
}
function pillDeEstado(e) {
  if (e === 'completada') return '<span class="pill pill-ok">✔ Completada</span>';
  if (e === 'fallida') return '<span class="pill pill-err">✘ Fallida</span>';
  return '<span class="pill pill-mut">Informe</span>';
}

// valor de "usuario de prueba" cuando se escriben usuario y contraseña a mano (ver selectUsuario)
const OTRO_USUARIO = 'otro';

const state = {
  usuario: null,
  proyectos: [],     // { p, flujos, prog, hist }
  ejecuciones: [],   // historial de todos los proyectos, más reciente primero
  usuarios: null,
  vista: 'dashboard',
  detalleId: null,
  detalleSeccion: 'flujos',
  histFiltro: 'todas',
  histBusca: '',
  estado: { pid: null, filas: null, filtro: 'todos' },
  copia: { origenId: null, sel: [] },
  wz: null,
  ia: { proyectoId: null, descripcion: '', ruta: '', cargando: false, error: '', borrador: null, avisos: [], pantalla: null },
  analisis: { tipo: 'simple', proyectoId: null, url: '', loginUrl: '', usuarioId: OTRO_USUARIO, user: '', password: '', profundidad: 1, maxPaginas: 8, usarIA: true, cargando: false, error: '', resultado: null, runId: null },
};

const VISTAS = [
  { id: 'dashboard', nombre: 'Panel general', icono: 'dashboard', titulo: 'Panel general', sub: 'Resumen del sistema QA' },
  { id: 'proyectos', nombre: 'Proyectos', icono: 'folder', titulo: 'Proyectos', sub: 'Sitios bajo prueba' },
  { id: 'plantillas', nombre: 'Plantillas', icono: 'layers', titulo: 'Plantillas de flujos', sub: 'Flujos genéricos listos para añadir a un proyecto' },
  { id: 'ia', nombre: 'Crear con IA', icono: 'zap', titulo: 'Crear flujos con IA', sub: 'Describe qué probar: la IA entra a la pantalla real y escribe los pasos' },
  { id: 'analizar', nombre: 'Analizar URL', icono: 'globe', titulo: 'Analizar una URL', sub: 'Análisis simple, rastreo a fondo o auditoría de seguridad, accesibilidad y rendimiento' },
  { id: 'historial', nombre: 'Historial', icono: 'history', titulo: 'Historial de ejecuciones', sub: 'Todas las ejecuciones registradas' },
  { id: 'programadas', nombre: 'Programadas', icono: 'calendar', titulo: 'Ejecuciones programadas', sub: 'Calendario de pruebas automáticas' },
  { id: 'usuarios', nombre: 'Usuarios', icono: 'users', titulo: 'Usuarios', sub: 'Gestión de accesos', admin: true },
];

async function cargarTodo() {
  const lista = await api('/api/proyectos');
  const datos = await Promise.all(lista.map(async (p) => ({
    p,
    usuarios: p.usuarios || [],
    flujos: await api('/api/proyectos/' + p.id + '/flujos').catch(() => []),
    prog: await api('/api/proyectos/' + p.id + '/programacion').catch(() => null),
    hist: await api('/api/historial?proyecto=' + p.id).catch(() => []),
  })));
  state.proyectos = datos;
  state.ejecuciones = datos
    .flatMap((d) => d.hist.map((h) => ({ ...h, proyectoNombre: d.p.nombre, proyectoId: d.p.id, estado: estadoDe(h) })))
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}
const proyectoPorId = (id) => state.proyectos.find((d) => d.p.id === id);

// ---------- shell ----------
function shell(inner) {
  const v = state.vista === 'wizard'
    ? { titulo: 'Nueva ejecución', sub: 'Asistente en 3 pasos' }
    : (VISTAS.find((x) => x.id === state.vista) || VISTAS[0]);
  const admin = state.usuario && state.usuario.rol === 'admin';
  const nav = VISTAS.filter((x) => !x.admin || admin).map((x) =>
    `<button class="nav-item" data-vista="${x.id}" ${x.id === state.vista ? 'aria-current="page"' : ''}>${ic(x.icono, 18)}<span>${x.nombre}</span></button>`).join('');
  const ini = esc(((state.usuario && state.usuario.nombre) || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase());
  return `
  <div class="app">
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">${ic('gauge', 18)}</span><span><span class="brand-name">ALCWARE</span><span class="brand-sub">QA Automático</span></span></div>
      <nav class="nav" aria-label="Principal">${nav}</nav>
      <div class="side-foot">
        <button class="nav-item" id="btnMiPassword">${ic('lock', 18)}<span>Mi contraseña</span></button>
        <div class="user-chip">
          <span class="avatar">${ini}</span>
          <span class="user-meta"><span class="user-name">${esc(state.usuario && state.usuario.nombre)}</span><span class="user-role">${admin ? 'Administrador' : 'Editor'}</span></span>
          <button class="icon-btn" id="btnSalir" aria-label="Cerrar sesión" title="Cerrar sesión" style="margin-left:auto">${ic('logout', 18)}</button>
        </div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div><h1 class="page-title">${esc(v.titulo)}</h1><div class="page-crumb">${esc(v.sub)}</div></div>
        <span class="grow"></span>
        <button class="btn btn-primary" data-vista="wizard">${ic('play', 16)} Nueva ejecución</button>
      </header>
      <main class="content"><div class="view">${inner}</div></main>
    </div>
  </div>`;
}

// ---------- panel general ----------
function vistaDashboard() {
  const hoy = new Date().toDateString();
  const ejecHoy = state.ejecuciones.filter((e) => new Date(e.timestamp).toDateString() === hoy).length;
  const semana = state.ejecuciones.filter((e) => Date.now() - new Date(e.timestamp) < 7 * DIA);
  const okSemana = semana.filter((e) => e.estado === 'completada').length;
  const tasa = semana.length ? Math.round((okSemana / semana.length) * 100) + '%' : '—';
  const flujosTotal = state.proyectos.reduce((a, d) => a + d.flujos.length, 0);
  const bars = [];
  for (let i = 6; i >= 0; i--) {
    const dia = new Date(Date.now() - i * DIA);
    const n = state.ejecuciones.filter((e) => new Date(e.timestamp).toDateString() === dia.toDateString()).length;
    bars.push(`<div class="bar-col" title="${n} ejecución(es)"><div class="bar" style="height:${Math.max(6, n * 18)}px"></div><span class="mini">${dia.toLocaleDateString('es-ES', { weekday: 'short' })}</span></div>`);
  }
  const ultimas = state.ejecuciones.slice(0, 5);
  const progs = state.proyectos.filter((d) => d.prog && d.prog.activa);
  return `
    <section class="kpis">
      <div class="kpi"><span class="kpi-label">${ic('folder', 15)} Proyectos activos</span><span class="kpi-val">${state.proyectos.length}</span></div>
      <div class="kpi"><span class="kpi-label">${ic('play', 15)} Ejecuciones hoy</span><span class="kpi-val">${ejecHoy}</span></div>
      <div class="kpi"><span class="kpi-label">${ic('checkCircle', 15)} Éxito (7 días)</span><span class="kpi-val">${tasa}</span><span class="kpi-sub">${okSemana} de ${semana.length}</span></div>
      <div class="kpi"><span class="kpi-label">${ic('route', 15)} Flujos</span><span class="kpi-val">${flujosTotal}</span><span class="kpi-sub">en todos los proyectos</span></div>
    </section>
    <div class="dos">
      <section class="card">
        <div class="card-head"><h2>Últimas ejecuciones</h2><span class="grow"></span><button class="btn btn-ghost btn-sm" data-vista="historial">Ver historial →</button></div>
        ${ultimas.length ? `<div>${ultimas.map((e) => `
          <div class="paso-linea" style="padding:12px 20px;cursor:pointer" data-ver="${esc(e.id)}">
            <span style="flex:1;min-width:0"><span class="cell-main" style="display:block">${esc(e.flujoNombre || e.urlSolicitada || TIPO[e.tipo])}</span><span class="cell-sub">${esc(e.proyectoNombre)} · ${fecha(e.timestamp)}</span></span>
            ${pillDeEstado(e.estado)}
          </div>`).join('')}</div>` : '<div class="empty">Todavía no hay ejecuciones.</div>'}
      </section>
      <section class="card">
        <div class="card-head"><h2>Actividad · 7 días</h2></div>
        <div class="card-body" style="display:flex;align-items:flex-end;gap:10px;height:150px">${bars.join('')}</div>
        <div class="card-head" style="border-top:1px solid var(--border)"><h2>Próximas programadas</h2></div>
        <div>${progs.length ? progs.map((d) => `
          <div class="paso-linea" style="padding:12px 20px">${ic('calendar', 16)}<span style="flex:1"><span class="cell-main" style="display:block">${esc(d.p.nombre)}</span><span class="cell-sub">Diaria a las ${esc(d.prog.hora)}</span></span></div>`).join('')
          : '<div class="empty">Sin programaciones activas.</div>'}</div>
      </section>
    </div>
    ${vistaEstado()}`;
}

// ---------- estado de las pruebas (tablero) ----------
function vistaEstado() {
  const e = state.estado;
  const sel = state.proyectos.filter((d) => !esPlantilla(d.p));
  if (!e.pid && sel.length) e.pid = sel[0].p.id;
  const filas = e.filas || [];
  const cuenta = { ok: 0, fail: 0, esperada: 0, nunca: 0 };
  filas.forEach((f) => { cuenta[clase(f)]++; });
  const visibles = filas.filter((f) => e.filtro === 'todos' || clase(f) === e.filtro);
  const chips = [['todos', 'todos', filas.length], ['fail', '✘ fallan', cuenta.fail], ['esperada', '⚠ falla esperada', cuenta.esperada], ['ok', '✔ pasan', cuenta.ok], ['nunca', '– sin correr', cuenta.nunca]];
  return `
    <section class="card">
      <div class="card-head"><h2>Estado de las pruebas</h2><span class="grow"></span>
        <select class="select" id="estadoProy" aria-label="Proyecto">${sel.map((d) => `<option value="${d.p.id}" ${d.p.id === e.pid ? 'selected' : ''}>${esc(d.p.nombre)}</option>`).join('')}</select></div>
      <div class="card-body" style="display:grid;gap:10px">
        ${e.filas ? `<div class="hint">${cuenta.ok} pasan · ${cuenta.fail} fallan · ${cuenta.esperada} fallan como se esperaba · ${cuenta.nunca} sin correr — pulsa una fila para ver su último informe</div>
          <div class="seg" style="justify-self:start;flex-wrap:wrap">${chips.filter(([k, , n]) => k === 'todos' || n).map(([k, t, n]) => `<button data-estado="${k}" aria-pressed="${e.filtro === k}">${t} (${n})</button>`).join('')}</div>
          <div>${visibles.length ? visibles.map((f) => `
            <div class="paso-linea" style="padding:10px 4px;${f.ultima ? 'cursor:pointer' : ''}" ${f.ultima ? `data-ver="${f.ultima.id}"` : ''}>
              <span style="width:20px;text-align:center;font-weight:700;color:${claseColor(clase(f))}">${iconoClase(clase(f))}</span>
              <span style="flex:1;min-width:0"><span class="cell-main" style="display:block">${esc(f.nombre)}</span><span class="cell-sub">${textoFila(f)}</span></span>
              ${f.ultima ? `<span class="cell-sub">${ic('eye', 14)} ver</span>` : ''}
            </div>`).join('') : '<div class="empty">Ningún flujo con este resultado.</div>'}</div>`
          : '<div class="hint">Cargando…</div>'}
      </div>
    </section>`;
}
function clase(f) {
  const u = f.ultima;
  if (!u) return 'nunca';
  if (u.abortadoEnLogin) return 'fail';
  if (u.completo) return 'ok';
  if (f.fallaEsperada) return 'esperada';
  return 'fail';
}
const claseColor = (c) => ({ ok: 'var(--success)', fail: 'var(--danger)', esperada: 'var(--warning)', nunca: 'var(--text-3)' }[c]);
const iconoClase = (c) => ({ ok: '✔', fail: '✘', esperada: '⚠', nunca: '–' }[c]);
function textoFila(f) {
  const u = f.ultima;
  if (!u) return 'sin correr';
  const base = u.abortadoEnLogin ? 'el login falló' : u.pasosOk + '/' + u.totalPasos + ' pasos';
  return base + (f.fallaEsperada ? ' · falla esperada' : '') + ' · ' + fecha(u.timestamp);
}
async function cargarEstado(pid) {
  state.estado.pid = pid;
  state.estado.filas = null;
  state.estado.cargando = true;
  render();
  try { state.estado.filas = await api('/api/proyectos/' + pid + '/estado'); }
  catch (e) { state.estado.filas = []; toast(e.message, 'err'); }
  state.estado.cargando = false;
  render();
}

// ---------- proyectos ----------
function vistaProyectos() {
  if (state.detalleId) return vistaDetalleProyecto();
  return `
    <div class="toolbar"><span class="mini">${state.proyectos.length} proyectos</span><span style="flex:1"></span>
      <button class="btn btn-secondary" data-vista="plantillas">${ic('layers', 16)} Plantillas</button>
      <button class="btn btn-primary" id="btnNuevoProyecto">${ic('plus', 16)} Nuevo proyecto</button></div>
    <div class="cards">${state.proyectos.filter((d) => !esPlantilla(d.p)).map((d) => {
      const ult = state.ejecuciones.find((e) => e.proyectoId === d.p.id);
      return `
      <article class="tarjeta">
        <div class="tarjeta-cab"><h3 title="${esc(d.p.nombre)}">${esc(d.p.nombre)}</h3><span class="pill pill-ok">✔ Activo</span></div>
        <a class="url" href="${esc(d.p.url_base)}" target="_blank" rel="noopener">${esc(d.p.url_base)}</a>
        ${d.p.descripcion ? `<p class="hint">${esc(d.p.descripcion)}</p>` : ''}
        <div class="tarjeta-meta"><span>${d.flujos.length} flujos</span><span>${(d.usuarios || []).length ? (d.usuarios.length === 1 ? '1 usuario de prueba' : d.usuarios.length + ' usuarios de prueba') : 'sin usuario de prueba'}</span>
          <span>${ult ? 'última ' + fecha(ult.timestamp) : 'sin ejecuciones'}</span></div>
        <div class="tarjeta-pie">
          <button class="btn btn-primary btn-sm" data-abrir="${d.p.id}">${ic('eye', 14)} Ver flujos</button>
          <button class="btn btn-secondary btn-sm" data-editar-proy="${d.p.id}">${ic('edit', 14)} Editar</button>
          <button class="btn btn-ghost btn-sm" data-ejecutar="${d.p.id}">${ic('play', 14)} Ejecutar</button>
        </div>
      </article>`;
    }).join('') || '<div class="empty">Todavía no hay proyectos.</div>'}</div>`;
}

function vistaDetalleProyecto() {
  const d = proyectoPorId(state.detalleId);
  if (!d) { state.detalleId = null; return vistaProyectos(); }
  const secciones = [['flujos', 'Flujos'], ['credenciales', 'Usuarios de prueba'], ['ajustes', 'Ajustes']];
  const sec = state.detalleSeccion;
  let cuerpo = '';
  if (sec === 'flujos') {
    cuerpo = d.flujos.length ? `<div class="table-wrap" style="border:none;box-shadow:none"><table><thead><tr><th>Flujo</th><th>Pasos</th><th>Tipo</th><th></th></tr></thead><tbody>
      ${d.flujos.map((f) => `<tr><td class="cell-main">${esc(f.nombre)}${f.hallazgo ? `<div class="cell-sub" style="color:var(--warning-text)">hallazgo: ${esc(f.hallazgo)}</div>` : ''}</td><td>${f.pasos.length}</td>
        <td>${f.modificaDatos ? '<span class="pill pill-warn">modifica datos</span>' : '<span class="pill pill-mut">solo lectura</span>'}</td>
        <td style="text-align:right"><div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" data-editar-flujo="${f.id}" data-pid="${d.p.id}">${ic('edit', 14)} Editar</button>
          <button class="btn btn-secondary btn-sm" data-ajustar="${f.id}" data-pid="${d.p.id}">${ic('zap', 14)} Ajustar con IA</button>
          <button class="btn btn-ghost btn-sm" data-ejecutar="${d.p.id}" data-flujo="${f.id}">${ic('play', 14)} Ejecutar</button>
          <button class="icon-btn danger" data-borrar-flujo="${f.id}" data-pid="${d.p.id}" aria-label="Eliminar flujo" title="Eliminar">${ic('trash', 16)}</button>
        </div></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Este proyecto todavía no tiene flujos. Crea uno con IA, cópialo de una plantilla o escríbelo a mano.</div>';
    cuerpo = `<div class="toolbar" style="margin-bottom:12px"><span class="mini">${d.flujos.length} flujos</span><span style="flex:1"></span>
      <button class="btn btn-primary btn-sm" data-nuevo-flujo="${d.p.id}">${ic('plus', 14)} Nuevo flujo a mano</button></div>` + cuerpo;
  }
  if (sec === 'credenciales') {
    const us = d.usuarios || [];
    cuerpo = `<p class="hint">Usuarios con los que se entra a la app para ejecutar flujos y analizar páginas. Puedes guardar varios y elegir cuál usar en cada ejecución. Las contraseñas nunca se muestran.</p>
      <div class="field"><label for="crUrl">URL de login</label><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="input" id="crUrl" style="flex:1;min-width:220px" value="${esc(d.p.login_url || '')}" placeholder="https://…/login"><button class="btn btn-secondary" id="crUrlGuardar">Guardar URL</button></div></div>
      <div class="table-wrap" style="border:none;box-shadow:none"><table><thead><tr><th>Nombre</th><th>Usuario</th><th>Contraseña</th><th></th></tr></thead><tbody>
        ${us.map((u) => `<tr><td class="cell-main">${esc(u.etiqueta)}${u.porDefecto ? ' <span class="pill pill-ok">predeterminado</span>' : ''}</td><td>${esc(u.usuario)}</td>
          <td>${u.tienePassword ? 'guardada' : '<span class="hint">sin guardar</span>'}</td>
          <td style="text-align:right"><div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap">
            ${u.porDefecto ? '' : `<button class="btn btn-ghost btn-sm" data-usu-pred="${u.id}" data-pid="${d.p.id}">Usar por defecto</button>`}
            <button class="btn btn-secondary btn-sm" data-usu-editar="${u.id}" data-pid="${d.p.id}">${ic('edit', 14)} Editar</button>
            <button class="icon-btn danger" data-usu-borrar="${u.id}" data-pid="${d.p.id}" aria-label="Eliminar usuario" title="Eliminar">${ic('trash', 16)}</button>
          </div></td></tr>`).join('') || '<tr><td colspan="4"><div class="empty">Este proyecto todavía no tiene usuarios de prueba.</div></td></tr>'}
      </tbody></table></div>
      <div><button class="btn btn-primary" data-usu-nuevo="${d.p.id}">${ic('plus', 14)} Añadir usuario</button></div>`;
  }
  if (sec === 'ajustes') {
    cuerpo = `
      <div class="field"><label for="ajNombre">Nombre</label><input class="input" id="ajNombre" value="${esc(d.p.nombre)}"></div>
      <div class="field"><label for="ajUrl">URL base</label><input class="input" id="ajUrl" value="${esc(d.p.url_base)}"></div>
      <div class="field"><label for="ajLogin">URL de login</label><input class="input" id="ajLogin" value="${esc(d.p.login_url || '')}"></div>
      <div class="field"><label for="ajDesc">Descripción</label><textarea class="input" id="ajDesc" rows="2" style="height:auto;padding:10px 12px">${esc(d.p.descripcion || '')}</textarea></div>
      <div class="field"><label for="ajIframe">Iframe del contenido (opcional)</label><input class="input" id="ajIframe" value="${esc(d.p.iframe_contenido || '')}"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" id="ajGuardarProy">Guardar ajustes</button></div>
      ${state.usuario && state.usuario.rol === 'admin' ? `<div class="card" style="border-color:#f3c4c0;margin-top:8px"><div class="card-body" style="display:grid;gap:8px">
        <h2 style="font-size:15px;color:var(--danger-text)">Zona peligrosa</h2>
        <p class="hint">Eliminar el proyecto deja de listarse y de poder ejecutarse. El historial ya guardado no se borra.</p>
        <div><button class="btn btn-danger" id="btnEliminarProy">${ic('trash', 15)} Eliminar proyecto</button></div></div></div>` : ''}`;
  }
  return `
    <a class="btn btn-ghost btn-sm" data-volver="1" style="align-self:flex-start">← Proyectos</a>
    <section class="card">
      <div class="card-head"><h2>${esc(d.p.nombre)}</h2><span class="grow"></span>
        <button class="btn btn-secondary btn-sm" data-editar-proy="${d.p.id}">${ic('edit', 14)} Editar proyecto</button>
        <button class="btn btn-primary btn-sm" data-ejecutar="${d.p.id}">${ic('play', 14)} Nueva ejecución</button></div>
      <div class="seg" style="margin:16px 20px 0;justify-self:start">${secciones.map(([k, t]) => `<button data-seccion="${k}" aria-pressed="${sec === k}">${t}</button>`).join('')}</div>
      <div class="card-body">${cuerpo}${sec === 'flujos' ? vistaCopiar(d) : ''}</div>
    </section>`;
}

// copia de flujos desde cualquier otro proyecto (las copias quedan como flujos propios del proyecto abierto)
function vistaCopiar(d) {
  const c = state.copia;
  const otros = state.proyectos.filter((x) => x.p.id !== d.p.id && !esPlantilla(x.p) && x.flujos.length);
  const origen = proyectoPorId(c.origenId);
  return `<div class="card" style="margin-top:16px;box-shadow:none"><div class="card-body" style="display:grid;gap:12px">
    <h2 style="font-size:15px">Copiar flujos de otro proyecto</h2>
    <p class="hint">Las copias quedan como flujos propios de este proyecto; después puedes ajustar sus selectores con "Ajustar con IA".</p>
    <select class="select" id="copiaOrigen" style="width:100%" aria-label="Proyecto de origen"><option value="">elige un proyecto de origen…</option>${otros.map((x) => `<option value="${x.p.id}" ${c.origenId === x.p.id ? 'selected' : ''}>${esc(x.p.nombre)} (${x.flujos.length})</option>`).join('')}</select>
    ${origen ? origen.flujos.map((f) => `<label class="check"><input type="checkbox" data-copia="${f.id}" ${c.sel.includes(f.id) ? 'checked' : ''}> <span>${esc(f.nombre)} <span class="hint">(${f.pasos.length} pasos)</span></span></label>`).join('') : ''}
    ${origen ? `<div><button class="btn btn-primary" id="copiaBtn" ${c.sel.length ? '' : 'disabled'}>Copiar seleccionados</button></div>` : ''}
  </div></div>`;
}
async function copiarFlujos() {
  const c = state.copia;
  try {
    const r = await api('/api/proyectos/' + state.detalleId + '/flujos/importar', { method: 'POST', body: JSON.stringify({ origenProyectoId: c.origenId, flujoIds: c.sel }) });
    toast((r.copiados || []).length + ' flujos copiados', 'ok');
    state.copia = { origenId: null, sel: [] };
    await cargarTodo(); render();
  } catch (e) { toast(e.message, 'err'); }
}

function modalProyecto(p) {
  const m = modal(p ? 'Ajustes del proyecto' : 'Nuevo proyecto', `
    <div class="field"><label for="npNombre">Nombre</label><input class="input" id="npNombre" value="${esc(p ? p.nombre : '')}"></div>
    <div class="field"><label for="npUrl">URL base</label><input class="input" id="npUrl" value="${esc(p ? p.url_base : '')}" placeholder="https://ejemplo.com/"></div>
    <div class="field"><label for="npLogin">URL de login (opcional)</label><input class="input" id="npLogin" value="${esc(p ? p.login_url || '' : '')}"></div>`,
    '<button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="npOk">' + (p ? 'Guardar' : 'Crear proyecto') + '</button>');
  m.querySelector('#npOk').addEventListener('click', async () => {
    const datos = { nombre: m.querySelector('#npNombre').value, urlBase: m.querySelector('#npUrl').value, loginUrl: m.querySelector('#npLogin').value };
    try {
      const r = p ? await api('/api/proyectos/' + p.id, { method: 'PUT', body: JSON.stringify(datos) }) : await api('/api/proyectos', { method: 'POST', body: JSON.stringify(datos) });
      m.remove(); toast(p ? 'Proyecto actualizado' : 'Proyecto creado', 'ok');
      await cargarTodo(); if (!p) { state.detalleId = r.id; state.detalleSeccion = 'flujos'; } render();
    } catch (e) { toast(e.message, 'err'); }
  });
}

function modalFlujo(pid, f) {
  const d = proyectoPorId(pid);
  const m = modal(f ? 'Editar flujo · ' + f.nombre : 'Nuevo flujo a mano', `
    <div class="field"><label for="flNombre">Nombre</label><input class="input" id="flNombre" value="${esc(f ? f.nombre : '')}"></div>
    <div class="field"><label for="flGrupo">Grupo (pantalla o área)</label><input class="input" id="flGrupo" value="${esc(f ? f.grupo || '' : '')}"></div>
    <div class="field"><label for="flDesc">Descripción</label><textarea class="input" id="flDesc" rows="2" style="height:auto;padding:10px 12px">${esc(f ? f.descripcion || '' : '')}</textarea></div>
    <label class="check"><input type="checkbox" id="flModifica" ${!f || f.modificaDatos ? 'checked' : ''}> <span>modifica datos (crea, edita o anula algo real)</span></label>
    <label class="check"><input type="checkbox" id="flFalla" ${f && f.fallaEsperada ? 'checked' : ''}> <span>falla esperada (función que aún no existe)</span></label>
    <label class="check"><input type="checkbox" id="flLimpia" ${f && f.limpieza ? 'checked' : ''}> <span>limpieza (borra datos de prueba QA_)</span></label>
    <div class="field"><label for="flHallazgo">Hallazgo (opcional)</label><input class="input" id="flHallazgo" value="${esc(f ? f.hallazgo || '' : '')}"></div>
    <div class="field"><label for="flPasos">Pasos (JSON)</label><textarea class="input" id="flPasos" rows="12" spellcheck="false" style="height:auto;padding:10px 12px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px">${esc(JSON.stringify(f ? f.pasos : [{ accion: 'goto', ruta: '', descripcion: 'Ir a la página' }, { accion: 'assert', selector: 'body', descripcion: 'La página cargó' }], null, 2))}</textarea></div>
    <div class="hint" id="flError" style="color:var(--danger-text)"></div>`,
    `<button class="btn btn-secondary" data-cerrar>Cancelar</button>
     ${f ? '<button class="btn btn-secondary" id="flProbar">Guardar y probar</button>' : ''}
     <button class="btn btn-primary" id="flOk">Guardar flujo</button>`);
  // guarda el formulario; lanza un Error si los pasos no son JSON válido
  const guardar = async () => {
    let pasos;
    try { pasos = JSON.parse(m.querySelector('#flPasos').value); } catch (e) { throw new Error('El JSON de los pasos no es válido: ' + e.message); }
    const datos = {
      nombre: m.querySelector('#flNombre').value, grupo: m.querySelector('#flGrupo').value, descripcion: m.querySelector('#flDesc').value,
      modificaDatos: m.querySelector('#flModifica').checked, fallaEsperada: m.querySelector('#flFalla').checked,
      limpieza: m.querySelector('#flLimpia').checked, hallazgo: m.querySelector('#flHallazgo').value || null, pasos,
    };
    return api('/api/proyectos/' + pid + '/flujos' + (f ? '/' + f.id : ''), { method: f ? 'PUT' : 'POST', body: JSON.stringify(datos) });
  };
  m.querySelector('#flOk').addEventListener('click', async () => {
    try { await guardar(); m.remove(); toast('Flujo guardado', 'ok'); await cargarTodo(); render(); }
    catch (e) { m.querySelector('#flError').textContent = e.message; }
  });
  // guarda y lanza este flujo con el usuario predeterminado; el informe se abre al terminar
  m.querySelector('#flProbar')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      await guardar(); m.remove(); toast('Flujo guardado. Ejecutando "' + f.nombre + '"…', '');
      const r = await api('/api/proyectos/' + pid + '/flujos/' + f.id + '/ejecutar', { method: 'POST', body: JSON.stringify({ runId: nuevoRunId() }) });
      await cargarTodo(); render();
      if (r.id) verEjecucion(r.id); else toast(r.cancelado ? 'Cancelado' : (r.error || 'Ejecución terminada'), r.cancelado ? '' : 'err');
    } catch (err) {
      if (m.isConnected) { m.querySelector('#flError').textContent = err.message; b.disabled = false; }
      else toast(err.message, 'err');
    }
  });
  return d;
}

function modalPassword() {
  const m = modal('Mi contraseña', `
    <div class="field"><label for="mpActual">Contraseña actual</label><input class="input" id="mpActual" type="password"></div>
    <div class="field"><label for="mpNueva">Nueva (mín. 8 caracteres)</label><input class="input" id="mpNueva" type="password"></div>
    <div class="hint" id="mpMsg"></div>`,
    '<button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="mpOk">Cambiar</button>');
  m.querySelector('#mpOk').addEventListener('click', async () => {
    try {
      await api('/api/yo/password', { method: 'PUT', body: JSON.stringify({ actual: m.querySelector('#mpActual').value, nueva: m.querySelector('#mpNueva').value }) });
      m.remove(); toast('Contraseña cambiada. Tus otras sesiones se cerraron.', 'ok');
    } catch (e) { m.querySelector('#mpMsg').textContent = e.message; }
  });
}

// ---------- plantillas ----------
function vistaPlantillas() {
  const plantillas = state.proyectos.filter((d) => esPlantilla(d.p));
  if (!plantillas.length) return '<div class="empty">No hay plantillas todavía. Se crean solas al arrancar el servidor.</div>';
  return `<div class="cards">${plantillas.map((d) => `
    <article class="tarjeta">
      <div class="tarjeta-cab"><h3>${esc(d.p.nombre)}</h3></div>
      ${d.p.descripcion ? `<p class="hint">${esc(d.p.descripcion)}</p>` : ''}
      <ul class="lista-flujos">${d.flujos.map((f) => `<li><span>${esc(f.nombre)}</span><span class="mini">${f.pasos.length} pasos</span></li>`).join('')}</ul>
      <div class="tarjeta-pie"><button class="btn btn-primary btn-sm" data-plantilla="${d.p.id}">${ic('plus', 14)} Añadir a un proyecto</button></div>
    </article>`).join('')}</div>`;
}

function añadirPlantilla(idPlantilla) {
  const destinos = state.proyectos.filter((d) => !esPlantilla(d.p));
  const plantilla = proyectoPorId(idPlantilla);
  const m = modal('Añadir plantilla a un proyecto · ' + plantilla.p.nombre, `
    <div class="field"><label for="apDestino">Proyecto destino</label>
      <select class="select" id="apDestino" style="width:100%">${destinos.map((d) => `<option value="${d.p.id}">${esc(d.p.nombre)}</option>`).join('')}</select></div>
    <p class="hint">Se copian los ${plantilla.flujos.length} flujos como copias propias del proyecto; después puedes ajustar sus selectores.</p>`,
    '<button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="apOk">Añadir flujos</button>');
  m.querySelector('#apOk').addEventListener('click', async () => {
    const destino = +m.querySelector('#apDestino').value;
    try {
      const r = await api('/api/proyectos/' + destino + '/flujos/importar', { method: 'POST', body: JSON.stringify({ origenProyectoId: idPlantilla, flujoIds: plantilla.flujos.map((f) => f.id) }) });
      m.remove(); toast((r.copiados || []).length + ' flujos añadidos', 'ok'); await cargarTodo(); render();
    } catch (e) { toast(e.message, 'err'); }
  });
}

// ---------- crear flujos con IA ----------
function vistaIA() {
  const s = state.ia;
  const opciones = state.proyectos.filter((d) => !esPlantilla(d.p));
  const formulario = `
    <section class="card"><div class="card-body" style="display:grid;gap:14px">
      <div class="field"><label for="iaProy">Proyecto</label>
        <select class="select" id="iaProy" style="width:100%"><option value="">elige un proyecto…</option>
          ${opciones.map((d) => `<option value="${d.p.id}" ${s.proyectoId === d.p.id ? 'selected' : ''}>${esc(d.p.nombre)}</option>`).join('')}</select></div>
      <div class="field"><label for="iaDesc">¿Qué tiene que probar?</label>
        <textarea class="input" id="iaDesc" rows="3" style="height:auto;padding:10px 12px" placeholder="Ej.: dar de alta un cliente nuevo con nombre, email y teléfono, guardarlo y comprobar que aparece en el listado">${esc(s.descripcion)}</textarea></div>
      <div class="field"><label for="iaRuta">Pantalla (ruta dentro de la app, opcional)</label>
        <input class="input" id="iaRuta" placeholder="Ej.: clientes  ·  vacío = la pantalla de inicio" value="${esc(s.ruta)}"></div>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-primary" id="iaGenerar" ${s.cargando ? 'disabled' : ''}>${ic('zap', 16)} Generar con IA</button>
        ${s.cargando ? '<span class="hint">Analizando la pantalla y escribiendo los pasos… puede tardar 1-2 minutos.</span>' : ''}
      </div>
      ${s.error ? `<div class="hint" style="color:var(--danger-text)">${esc(s.error)}</div>` : ''}
      <p class="hint">El resultado se carga abajo para que lo revises: no se guarda hasta que pulses "Guardar flujo".</p>
    </div></section>`;
  return formulario + (s.borrador ? vistaBorrador() : '');
}
function vistaBorrador() {
  const s = state.ia;
  const b = s.borrador;
  const pantalla = s.pantalla ? `Pantalla analizada: ${esc(s.pantalla.titulo || '')} · ${s.pantalla.elementos || 0} elementos` : '';
  return `
    <section class="card"><div class="card-head"><h2>Borrador para revisar</h2><span class="grow"></span><span class="hint">${pantalla}</span></div>
      <div class="card-body" style="display:grid;gap:12px">
        ${s.avisos.length ? `<div class="resumen" style="border-color:var(--warning)">${s.avisos.map((a) => `<div><span style="color:var(--warning-text)">⚠</span><span>${esc(a)}</span></div>`).join('')}</div>`
          : '<div class="hint">Todos los selectores existen en la pantalla. Guárdalo y ejecútalo para comprobarlo.</div>'}
        <div class="field"><label for="bNombre">Nombre</label><input class="input" id="bNombre" value="${esc(b.nombre)}"></div>
        <div class="field"><label for="bGrupo">Grupo (pantalla o área)</label><input class="input" id="bGrupo" value="${esc(b.grupo || '')}"></div>
        <div class="field"><label for="bDesc">Descripción</label><textarea class="input" id="bDesc" rows="2" style="height:auto;padding:10px 12px">${esc(b.descripcion || '')}</textarea></div>
        <label class="check"><input type="checkbox" id="bModifica" ${b.modificaDatos !== false ? 'checked' : ''}> <span>modifica datos (crea, edita o anula algo real)</span></label>
        <div class="field"><label for="bPasos">Pasos (JSON)</label><textarea class="input" id="bPasos" rows="14" spellcheck="false" style="height:auto;padding:10px 12px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px">${esc(JSON.stringify(b.pasos, null, 2))}</textarea></div>
        <div class="hint" id="bError" style="color:var(--danger-text)"></div>
        <div class="modal-actions" style="justify-content:flex-start"><button class="btn btn-primary" id="bGuardar">Guardar flujo</button><button class="btn btn-secondary" id="bDescartar">Descartar</button></div>
      </div></section>`;
}
async function generarConIA() {
  const s = state.ia;
  s.descripcion = ($('#iaDesc')?.value || s.descripcion).trim();
  s.ruta = ($('#iaRuta')?.value || '').trim();
  s.proyectoId = +($('#iaProy')?.value || 0) || null;
  s.error = '';
  if (!s.proyectoId) { s.error = 'Elige un proyecto.'; return render(); }
  if (!s.descripcion) { s.error = 'Cuenta qué tiene que probar el flujo.'; return render(); }
  s.cargando = true; render();
  try {
    const body = await api('/api/proyectos/' + s.proyectoId + '/flujos/generar', { method: 'POST', body: JSON.stringify({ descripcion: s.descripcion, ruta: s.ruta }) });
    s.borrador = body.flujo; s.avisos = body.avisos || []; s.pantalla = body.pantalla || null;
  } catch (e) { s.error = e.message; }
  s.cargando = false;
  render();
}
async function guardarBorrador() {
  const s = state.ia;
  const err = $('#bError');
  let pasos;
  try { pasos = JSON.parse($('#bPasos').value); } catch (e) { err.textContent = 'El JSON de los pasos no es válido: ' + e.message; return; }
  const datos = { nombre: $('#bNombre').value, grupo: $('#bGrupo').value, descripcion: $('#bDesc').value, modificaDatos: $('#bModifica').checked, pasos, autenticacion: s.borrador.autenticacion || null };
  try {
    await api('/api/proyectos/' + s.proyectoId + '/flujos', { method: 'POST', body: JSON.stringify(datos) });
    toast('Flujo guardado en el proyecto', 'ok');
    s.borrador = null; s.avisos = []; s.pantalla = null; s.descripcion = ''; s.ruta = '';
    await cargarTodo();
    state.detalleId = s.proyectoId; state.detalleSeccion = 'flujos'; state.vista = 'proyectos';
    render();
  } catch (e) { err.textContent = e.message; }
}
function ajustarFlujo(pid, fid) {
  const d = proyectoPorId(pid);
  const f = d.flujos.find((x) => x.id === fid);
  const m = modal('Ajustar con IA · ' + f.nombre, `
    <div class="field"><label for="ajInstr">¿Qué quieres cambiar?</label>
      <textarea class="input" id="ajInstr" rows="3" style="height:auto;padding:10px 12px" placeholder="Ej.: esta pantalla tarda en cargar, espera 3 segundos antes de comprobar el formulario"></textarea></div>
    <div class="hint" id="ajEstado"></div>
    <div id="ajResultado"></div>`,
    `<button class="btn btn-secondary" data-cerrar>Cerrar</button>
     <button class="btn btn-secondary" id="ajProbar">${ic('play', 14)} Probar este flujo</button>
     <button class="btn btn-primary" id="ajPedir">Pedir ajuste a la IA</button>`);
  // ejecuta solo este flujo (la versión guardada, con el usuario predeterminado) y deja el resultado en el modal
  m.querySelector('#ajProbar').addEventListener('click', async (e) => {
    const b = e.currentTarget, estado = m.querySelector('#ajEstado');
    b.disabled = true; estado.textContent = 'Ejecutando "' + f.nombre + '"… (se prueba la versión guardada del flujo)';
    try {
      const r = await api('/api/proyectos/' + pid + '/flujos/' + fid + '/ejecutar', { method: 'POST', body: JSON.stringify({ runId: nuevoRunId() }) });
      estado.textContent = r.cancelado ? 'Cancelado.' : (r.resumen && r.resumen.completo ? 'Resultado: todos los pasos OK.' : 'Resultado: falló' + (r.error ? ' — ' + r.error : ' — revisa el informe.'));
      if (r.id) {
        const ver = document.createElement('button');
        ver.className = 'btn btn-ghost btn-sm'; ver.textContent = 'Ver informe';
        ver.addEventListener('click', () => verEjecucion(r.id));
        estado.appendChild(ver);
      }
      cargarTodo().catch(() => {});
    } catch (err) { estado.textContent = 'No se pudo ejecutar: ' + err.message; }
    b.disabled = false;
  });
  m.querySelector('#ajPedir').addEventListener('click', async () => {
    const instrucciones = m.querySelector('#ajInstr').value.trim();
    if (!instrucciones) { m.querySelector('#ajEstado').textContent = 'Escribe las instrucciones primero.'; return; }
    m.querySelector('#ajEstado').textContent = 'La IA está revisando el flujo… (1-3 minutos)';
    try {
      const r = await api('/api/proyectos/' + pid + '/flujos/' + fid + '/corregir', { method: 'POST', body: JSON.stringify({ instrucciones }) });
      m.querySelector('#ajEstado').textContent = '';
      m.querySelector('#ajResultado').innerHTML = `
        <p class="hint"><b>${r.tipo === 'app' ? 'La IA cree que es un bug de la app:' : 'Propuesta de ajuste:'}</b> ${esc(r.diagnostico || '')}</p>
        <div class="field"><label for="ajPasos">Pasos propuestos (JSON, editable)</label>
          <textarea class="input" id="ajPasos" rows="12" spellcheck="false" style="height:auto;padding:10px 12px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px">${esc(JSON.stringify(r.flujo.pasos, null, 2))}</textarea></div>
        <div class="modal-actions" style="justify-content:flex-start"><button class="btn btn-primary" id="ajGuardar">Guardar cambios</button></div>`;
      m.querySelector('#ajGuardar').addEventListener('click', async () => {
        let pasos;
        try { pasos = JSON.parse(m.querySelector('#ajPasos').value); } catch (e) { m.querySelector('#ajEstado').textContent = 'JSON no válido: ' + e.message; return; }
        try {
          await api('/api/proyectos/' + pid + '/flujos/' + fid, { method: 'PUT', body: JSON.stringify({ pasos }) });
          m.remove(); toast('Flujo ajustado y guardado', 'ok'); await cargarTodo(); render();
        } catch (e) { m.querySelector('#ajEstado').textContent = e.message; }
      });
    } catch (e) { m.querySelector('#ajEstado').textContent = e.message; }
  });
}

// ---------- analizar una URL (simple, rastreo, auditoría) ----------
function vistaAnalizar() {
  const a = state.analisis;
  const dA = proyectoPorId(a.proyectoId);
  const opciones = state.proyectos.filter((d) => !esPlantilla(d.p));
  const tipos = [['simple', 'Simple'], ['profundo', 'Rastreo'], ['auditoria', 'Auditoría'], ['agente', 'Agente']];
  return `
    <section class="card"><div class="card-body" style="display:grid;gap:14px">
      <div class="seg" style="justify-self:start">${tipos.map(([k, t]) => `<button data-tipo="${k}" aria-pressed="${a.tipo === k}">${t}</button>`).join('')}</div>
      <p class="hint">${a.tipo === 'simple' ? 'Abre la página y describe lo que hay: campos, botones, enlaces y captura.' : a.tipo === 'profundo' ? 'Recorre varias páginas del mismo sitio y revisa errores de consola, peticiones fallidas y enlaces rotos.' : a.tipo === 'agente' ? 'Agente de seguridad: se loguea, rastrea la app, audita cada página (incluye detección de secretos, IDOR, CORS, rutas sensibles…) y consolida todo en un informe, priorizado por IA si está configurada.' : 'Revisa seguridad, accesibilidad y rendimiento de la página y propone mejoras.'}</p>
      <div class="field"><label for="anProy">Proyecto</label>
        <select class="select" id="anProy" style="width:100%"><option value="">sin proyecto</option>${opciones.map((d) => `<option value="${d.p.id}" ${a.proyectoId === d.p.id ? 'selected' : ''}>${esc(d.p.nombre)}</option>`).join('')}</select></div>
      <div class="field"><label for="anUrl">URL a analizar</label><input class="input" id="anUrl" placeholder="https://ejemplo.com/pagina" value="${esc(a.url)}"></div>
      <div class="field"><label for="anLogin">URL de login (opcional)</label><input class="input" id="anLogin" placeholder="https://ejemplo.com/login" value="${esc(a.loginUrl)}"></div>
      ${dA ? `<div class="field"><label for="anUsuario">Usuario de prueba (opcional)</label>${selectUsuario(dA, 'anUsuario', a.usuarioId)}</div>` : ''}
      ${!dA || a.usuarioId === OTRO_USUARIO ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="field"><label for="anUser">Usuario${dA ? '' : ' (opcional)'}</label><input class="input" id="anUser" value="${esc(a.user)}"></div>
        <div class="field"><label for="anPass">Contraseña${dA ? '' : ' (opcional)'}</label><input class="input" id="anPass" type="password" value="${esc(a.password)}"></div>
      </div>` : ''}
      ${dA && a.usuarioId === OTRO_USUARIO ? `<label class="check"><input type="checkbox" id="anGuardar" ${a.guardar ? 'checked' : ''}> <span>guardar este usuario en el proyecto para las próximas pruebas</span></label>` : ''}
      ${a.tipo === 'profundo' || a.tipo === 'agente' ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="field"><label for="anProf">Profundidad (0-3)</label><input class="input" id="anProf" type="number" min="0" max="3" value="${a.profundidad}"></div>
        <div class="field"><label for="anMax">Máximo de páginas (1-20)</label><input class="input" id="anMax" type="number" min="1" max="20" value="${a.maxPaginas}"></div></div>` : ''}
      ${a.tipo === 'agente' ? `<label class="check"><input type="checkbox" id="anIA" ${a.usarIA !== false ? 'checked' : ''}> <span>priorizar y explicar con IA (si está configurada)</span></label>` : ''}
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-primary" id="anEjecutar" ${a.cargando ? 'disabled' : ''}>${ic('play', 16)} Analizar</button>
        ${a.cargando ? '<button class="btn btn-danger" id="anCancelar">✕ cancelar</button>' : ''}
        ${a.cargando ? '<span class="hint">Analizando… puede tardar un poco.</span>' : ''}
      </div>
      ${a.error ? `<div class="hint" style="color:var(--danger-text)">${esc(a.error)}</div>` : ''}
    </div></section>
    ${a.resultado ? `<section class="card"><div class="card-head"><h2>Resultado</h2><span class="grow"></span>${pillDeEstado(estadoDe(a.resultado))}</div><div class="card-body">${cuerpoResultado(a.resultado)}</div></section>` : ''}`;
}
function cuerpoResultado(r) {
  if (r.cancelado) return '<div class="hint">Cancelado por el usuario.</div>';
  if (!r.ok) return `<div class="hint" style="color:var(--danger-text)">${esc(r.error || 'Error')}</div>`;
  const log = (r.log || []).length ? `<details style="margin-top:12px"><summary class="hint">Log</summary><div class="mini" style="font-family:ui-monospace,Consolas,monospace">${(r.log || []).map(esc).join('<br>')}</div></details>` : '';
  const shot = r.screenshot ? `<img alt="captura" src="data:image/png;base64,${r.screenshot}" style="max-width:100%;border:1px solid var(--border);border-radius:8px;margin-top:10px">` : '';
  if (r.tipo === 'simple') {
    return `<p class="cell-main">${esc(r.titulo || '—')}</p><p class="hint">${esc(r.urlFinal || r.urlSolicitada || '')}</p>
      <div class="hint">${(r.inputs || []).length} campos · ${(r.buttons || []).length} botones · ${(r.links || []).length} enlaces</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">${(r.buttons || []).slice(0, 40).map((b) => `<span class="pill pill-mut">${esc(b)}</span>`).join('')}</div>${shot}${log}`;
  }
  if (r.tipo === 'profundo') {
    const s = r.resumen || {};
    return `<div class="hint">${s.paginasVisitadas || 0} páginas · ${s.totalErroresJs || 0} errores JS · ${s.totalErroresConsola || 0} errores de consola · ${s.linksRotos || 0} enlaces rotos de ${s.linksChequeados || 0}</div>
      <div style="display:grid;gap:10px;margin-top:12px">${(r.paginas || []).map((p) => `<div class="paso-linea" style="display:block"><b>${esc(p.titulo || p.url)}</b><div class="cell-sub">${esc(p.url)}</div>${p.screenshot ? `<img alt="captura" src="data:image/png;base64,${p.screenshot}" style="max-width:260px;border:1px solid var(--border);border-radius:8px;margin-top:6px">` : ''}</div>`).join('')}</div>${log}`;
  }
  if (r.tipo === 'agente') {
    const hall = r.hallazgos || [];
    const s = r.resumen || {};
    const ia = r.analisisIA;
    const bloqueIA = ia ? `<div class="card" style="border-left:3px solid var(--primary);padding:12px;margin-top:12px">
        <b>${ic ? '' : ''}Análisis de la IA</b>
        ${ia.resumenEjecutivo ? `<p class="hint" style="margin-top:6px">${esc(ia.resumenEjecutivo)}</p>` : ''}
        ${(ia.prioridad || []).length ? `<ol style="margin:8px 0 0 18px;padding:0">${ia.prioridad.map((p) => `<li style="margin-bottom:8px">
          <span class="pill pill-mut">${esc(p.severidad)}</span> <b>${esc(p.titulo)}</b>
          ${p.impacto ? `<div class="hint">impacto: ${esc(p.impacto)}</div>` : ''}
          ${p.siguientePaso ? `<div class="hint" style="color:var(--primary-hover)">siguiente paso: ${esc(p.siguientePaso)}</div>` : ''}</li>`).join('')}</ol>` : ''}
      </div>` : '';
    const paginas = (r.paginas || []).length ? `<details style="margin-top:12px"><summary class="hint">${(r.paginas || []).length} página(s) auditada(s)</summary><div class="mini">${(r.paginas || []).map((p) => `${p.ok ? '✓' : '✕'} ${esc(p.url)}`).join('<br>')}</div></details>` : '';
    return `<div class="hint">${(r.paginas || []).length} página(s) · ${s.total || hall.length} hallazgos · ${s.alta || 0} altos · ${s.media || 0} medios · ${s.baja || 0} bajos</div>
      ${bloqueIA}
      <div style="display:grid;gap:10px;margin-top:12px">${hall.length ? hall.map((x) => `<div class="paso-linea" style="display:block;border-left:3px solid ${x.severidad === 'alta' ? 'var(--danger)' : x.severidad === 'media' ? 'var(--warning)' : 'var(--border-strong)'};padding-left:12px">
        <div><span class="pill pill-mut">${esc(x.severidad)}</span> <span class="cell-sub">${esc(x.area || '')}</span> <b>${esc(x.titulo || '')}</b></div>
        <div class="hint">${esc(x.detalle || '')}</div>
        ${x.pagina ? `<div class="cell-sub">en: ${esc(x.pagina)}</div>` : ''}
        ${x.sugerencia ? `<div class="hint" style="color:var(--primary-hover)">sugerencia: ${esc(x.sugerencia)}</div>` : ''}</div>`).join('') : '<div class="hint">Sin hallazgos.</div>'}</div>${paginas}${log}`;
  }
  const hall = r.hallazgos || [];
  const s = r.resumen || {};
  return `<div class="hint">${s.total || hall.length} hallazgos · ${s.alta || 0} altos</div>
    <div style="display:grid;gap:10px;margin-top:12px">${hall.length ? hall.map((x) => `<div class="paso-linea" style="display:block;border-left:3px solid ${x.severidad === 'alta' ? 'var(--danger)' : x.severidad === 'media' ? 'var(--warning)' : 'var(--border-strong)'};padding-left:12px">
      <div><span class="pill pill-mut">${esc(x.severidad)}</span> <span class="cell-sub">${esc(x.area || '')}</span> <b>${esc(x.titulo || '')}</b></div>
      <div class="hint">${esc(x.detalle || '')}</div>${x.sugerencia ? `<div class="hint" style="color:var(--primary-hover)">sugerencia: ${esc(x.sugerencia)}</div>` : ''}</div>`).join('') : '<div class="hint">Sin hallazgos.</div>'}</div>${shot}${log}`;
}
// copia lo escrito en el formulario de análisis al estado (antes de volver a pintarlo)
function leerFormularioAnalisis() {
  const a = state.analisis;
  a.url = ($('#anUrl')?.value ?? a.url).trim();
  a.loginUrl = ($('#anLogin')?.value ?? a.loginUrl).trim();
  a.usuarioId = $('#anUsuario')?.value || a.usuarioId;
  a.user = ($('#anUser')?.value ?? a.user).trim();
  a.password = $('#anPass')?.value ?? a.password;
  a.guardar = $('#anGuardar') ? !!$('#anGuardar').checked : a.guardar;
  if (a.tipo === 'profundo' || a.tipo === 'agente') { a.profundidad = +($('#anProf')?.value || 1); a.maxPaginas = +($('#anMax')?.value || 8); }
  if (a.tipo === 'agente') a.usarIA = $('#anIA') ? !!$('#anIA').checked : a.usarIA;
}
async function ejecutarAnalisis() {
  const a = state.analisis;
  leerFormularioAnalisis();
  a.proyectoId = +($('#anProy')?.value || 0) || null;
  a.error = '';
  if (!a.url) { a.error = 'Escribe la URL a analizar.'; return render(); }
  // con un usuario guardado del proyecto se manda solo su id: el servidor usa su contraseña guardada
  const usaGuardado = !!a.proyectoId && a.usuarioId !== OTRO_USUARIO && (proyectoPorId(a.proyectoId)?.usuarios || []).length > 0;
  const rutas = { simple: '/api/analizar', profundo: '/api/rastrear', auditoria: '/api/auditar', agente: '/api/agente' };
  const body = { url: a.url, loginUrl: a.loginUrl, proyectoId: a.proyectoId, runId: nuevoRunId(),
    ...(usaGuardado ? { usuarioId: +a.usuarioId } : { user: a.user, password: a.password }) };
  if (a.tipo === 'profundo') Object.assign(body, { profundidad: a.profundidad, maxPaginas: a.maxPaginas, restringirRuta: true });
  if (a.tipo === 'agente') Object.assign(body, { profundidad: a.profundidad, maxPaginas: a.maxPaginas, restringirRuta: true, usarIA: a.usarIA !== false });
  a.runId = body.runId; a.cargando = true; render();
  try {
    a.resultado = await api(rutas[a.tipo], { method: 'POST', body: JSON.stringify(body) });
  } catch (e) { a.resultado = { ok: false, error: e.message, tipo: a.tipo, log: [] }; }
  a.cargando = false; a.runId = null;
  if (a.guardar && a.proyectoId && !usaGuardado && a.user && !a.resultado?.cancelado) {
    try {
      await api('/api/proyectos/' + a.proyectoId + '/usuarios', { method: 'POST', body: JSON.stringify({ etiqueta: a.user, usuario: a.user, password: a.password }) });
      if (a.loginUrl) await api('/api/proyectos/' + a.proyectoId, { method: 'PUT', body: JSON.stringify({ loginUrl: a.loginUrl }) });
      toast('Usuario de prueba guardado en el proyecto', 'ok');
    } catch (e) { toast('No se pudo guardar el usuario: ' + e.message, 'err'); }
  }
  await cargarTodo().catch(() => {});
  render();
}
async function cancelarRun(runId) {
  if (!runId) return;
  try { await api('/api/ejecuciones/' + runId + '/cancelar', { method: 'POST' }); toast('Cancelando…', ''); } catch (e) { toast(e.message, 'err'); }
}

// ---------- historial e informe ----------
function vistaHistorial() {
  const filtros = [['todas', 'Todas'], ['completada', 'Completadas'], ['fallida', 'Fallidas']];
  const q = state.histBusca.toLowerCase();
  const lista = state.ejecuciones.filter((e) => (state.histFiltro === 'todas' || e.estado === state.histFiltro) &&
    ((e.flujoNombre || e.urlSolicitada || '') + e.proyectoNombre).toLowerCase().includes(q));
  return `
    <div class="toolbar">
      <label class="search">${ic('search', 16)}<input id="histBusca" type="search" placeholder="Buscar por flujo o proyecto…" value="${esc(state.histBusca)}" aria-label="Buscar en el historial"></label>
      <div class="seg" role="group" aria-label="Filtrar por estado">${filtros.map(([v, t]) => `<button data-filtro="${v}" aria-pressed="${state.histFiltro === v}">${t}</button>`).join('')}</div>
    </div>
    <section class="table-wrap">
      ${lista.length ? `<table><thead><tr><th>Ejecución</th><th>Tipo</th><th>Proyecto</th><th>Inicio</th><th>Pasos</th><th>Resultado</th></tr></thead><tbody>
        ${lista.map((e) => `<tr class="clic" data-ver="${esc(e.id)}">
          <td><div class="cell-main">${esc(e.flujoNombre || e.urlSolicitada || '(sin URL)')}</div><div class="cell-sub">#${esc(e.id)}</div></td>
          <td>${esc(TIPO[e.tipo] || e.tipo)}</td><td>${esc(e.proyectoNombre)}</td><td>${fecha(e.timestamp)}</td>
          <td>${e.pasosOk != null ? e.pasosOk + '/' + e.totalPasos : '—'}</td><td>${pillDeEstado(e.estado)}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No hay ejecuciones que coincidan con el filtro.</div>'}
    </section>`;
}

async function verEjecucion(id) {
  let r;
  try { r = await api('/api/historial/' + id); } catch (e) { toast(e.message, 'err'); return; }
  const esFlujo = r.tipo === 'flujo' && Array.isArray(r.pasos);
  const pasos = esFlujo ? r.pasos.map((p, i) => `<div class="paso-linea" style="display:block">
      <div style="display:flex;gap:10px;align-items:flex-start">${p.ok ? ic('checkCircle', 16) : ic('xCircle', 16)}<span style="flex:1"><b>${i + 1}. ${esc(p.descripcion || p.accion)}</b>${p.error ? `<div class="hint" style="color:var(--danger-text)">${esc(p.error)}</div>` : ''}</span></div>
      ${p.screenshot ? `<img alt="captura del paso ${i + 1}" src="data:image/png;base64,${p.screenshot}" style="max-width:100%;border:1px solid var(--border);border-radius:8px;margin-top:8px">` : ''}</div>`).join('')
    : '';
  const otro = !esFlujo ? cuerpoResultado({ ...r, ok: r.ok !== false }) : '';
  const log = (r.log || []).length ? `<details><summary class="hint">Log</summary><div class="mini" style="font-family:ui-monospace,Consolas,monospace">${(r.log || []).map(esc).join('<br>')}</div></details>` : '';
  const m = modal((r.flujoNombre || r.urlSolicitada || 'Ejecución #' + id), `
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-secondary btn-sm" id="infLink">${ic('link', 14)} Copiar link público</button>
      <button class="btn btn-secondary btn-sm" id="infJson">${ic('download', 14)} JSON</button>
      <button class="btn btn-secondary btn-sm" id="infTxt">TXT</button>
      <button class="btn btn-secondary btn-sm" id="infMd">MD</button>
      <a class="btn btn-secondary btn-sm" href="informe/${esc(id)}" target="_blank" rel="noopener">Abrir informe</a>
    </div>
    <div class="hint">${esc(TIPO[r.tipo] || r.tipo)} · ${fecha(r.timestamp)} ${pillDeEstado(estadoDe(r))}</div>
    ${pasos}${otro}${log}`,
    '<button class="btn btn-primary" data-cerrar>Cerrar</button>');
  m.querySelector('#infLink').addEventListener('click', async () => {
    const link = location.origin + '/informe/' + id;
    try { await navigator.clipboard.writeText(link); toast('Link copiado: ' + link, 'ok'); } catch (e) { toast(link, ''); }
  });
  m.querySelector('#infJson').addEventListener('click', () => descargar('qa-' + id + '.json', JSON.stringify(r, null, 2), 'application/json'));
  m.querySelector('#infTxt').addEventListener('click', () => descargar('qa-' + id + '.txt', resumenTexto(r), 'text/plain'));
  m.querySelector('#infMd').addEventListener('click', () => descargar('qa-' + id + '.md', resumenTexto(r, true), 'text/markdown'));
}
function resumenTexto(r, md) {
  const lineas = [];
  lineas.push((md ? '# ' : '') + 'Informe QA · ' + (r.flujoNombre || r.urlSolicitada || r.id));
  lineas.push('Tipo: ' + (TIPO[r.tipo] || r.tipo) + ' | Fecha: ' + fecha(r.timestamp) + ' | Estado: ' + estadoDe(r));
  (r.pasos || []).forEach((p, i) => lineas.push((i + 1) + '. [' + (p.ok ? 'OK' : 'FALLO') + '] ' + (p.descripcion || p.accion) + (p.error ? ' — ' + p.error : '')));
  (r.hallazgos || []).forEach((x) => lineas.push('- [' + x.severidad + '] ' + x.titulo + ': ' + (x.detalle || '')));
  return lineas.join('\n');
}
function descargar(nombre, contenido, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo + ';charset=utf-8' }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- programadas ----------
function vistaProgramadas() {
  const conProg = state.proyectos.filter((d) => d.prog);
  if (!conProg.length) return '<div class="empty">No hay proyectos con programación.</div>';
  return `<div class="cards">${conProg.map((d) => {
    const pr = d.prog;
    const estado = pr.corriendo ? '<span class="pill pill-live">▶ ejecutando</span>' : pr.activa ? '<span class="pill pill-ok">Activa</span>' : '<span class="pill pill-mut">Pausada</span>';
    return `
    <article class="tarjeta">
      <div class="tarjeta-cab"><h3>${esc(d.p.nombre)}</h3>${estado}</div>
      <div class="tarjeta-meta"><span>${pr.hora ? 'todos los días a las ' + esc(pr.hora) : 'sin hora configurada'}</span><span>${pr.soloLectura ? 'solo lectura' : 'incluye flujos que modifican datos'}</span>${pr.webhook ? '<span>con aviso por webhook</span>' : ''}</div>
      <p class="hint">${pr.ultimaFecha ? 'Última ejecución programada: ' + esc(pr.ultimaFecha) : 'Todavía no se ejecutó de forma programada.'}</p>
      <div class="tarjeta-pie">
        <label class="check"><input type="checkbox" data-prog-on="${d.p.id}" ${pr.activa ? 'checked' : ''}> <span>${pr.activa ? 'Activa' : 'Activar'}</span></label>
        <span style="flex:1"></span>
        <button class="btn btn-secondary btn-sm" data-prog-config="${d.p.id}">${ic('settings', 14)} Configurar</button>
        <button class="btn btn-ghost btn-sm" data-prog-ahora="${d.p.id}">${ic('play', 14)} Ejecutar ahora</button>
      </div>
    </article>`;
  }).join('')}</div>`;
}
function modalProgramacion(pid) {
  const d = proyectoPorId(pid);
  const pr = d.prog;
  const m = modal('Programación · ' + d.p.nombre, `
    <label class="check"><input type="checkbox" id="prActiva" ${pr.activa ? 'checked' : ''}> <span>activar ejecución diaria</span></label>
    <div class="field"><label for="prHora">Hora</label><input class="input" id="prHora" type="time" value="${esc(pr.hora || '07:00')}" style="width:auto"></div>
    <label class="check"><input type="checkbox" id="prSolo" ${pr.soloLectura ? 'checked' : ''}> <span>solo los flujos de solo lectura (no crear datos)</span></label>
    <label class="check"><input type="checkbox" id="prLimpia" ${pr.limpiar ? 'checked' : ''}> <span>al terminar, correr los flujos de limpieza (borrar QA_)</span></label>
    <div class="field"><label for="prWeb">Webhook de avisos (opcional)</label><input class="input" id="prWeb" type="url" placeholder="https://… (Teams, Slack o Google Chat)" value="${esc(pr.webhook || '')}"></div>
    <div class="hint" id="prMsg"></div>`,
    '<button class="btn btn-secondary" id="prProbar">Probar aviso</button><button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="prGuardar">Guardar</button>');
  const datos = () => ({ activa: m.querySelector('#prActiva').checked, hora: m.querySelector('#prHora').value, soloLectura: m.querySelector('#prSolo').checked, limpiar: m.querySelector('#prLimpia').checked, webhook: m.querySelector('#prWeb').value });
  m.querySelector('#prGuardar').addEventListener('click', async () => {
    try { await api('/api/proyectos/' + pid + '/programacion', { method: 'PUT', body: JSON.stringify(datos()) }); m.remove(); toast('Programación guardada', 'ok'); await cargarTodo(); render(); }
    catch (e) { m.querySelector('#prMsg').textContent = e.message; }
  });
  m.querySelector('#prProbar').addEventListener('click', async () => {
    try { await api('/api/proyectos/' + pid + '/programacion/probar-aviso', { method: 'POST', body: JSON.stringify({ webhook: m.querySelector('#prWeb').value }) }); toast('Aviso de prueba enviado: revisa el canal.', 'ok'); }
    catch (e) { m.querySelector('#prMsg').textContent = e.message; }
  });
}

// ---------- usuarios ----------
function vistaUsuarios() {
  if (!state.usuarios) return '<div class="empty">Cargando usuarios…</div>';
  return `
    <div class="toolbar"><span class="mini">${state.usuarios.length} usuarios</span><span style="flex:1"></span>
      <button class="btn btn-primary" id="btnNuevoUsuario">${ic('plus', 16)} Añadir usuario</button></div>
    <section class="table-wrap"><table><thead><tr><th>Usuario</th><th>Rol</th><th>Último acceso</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
      ${state.usuarios.map((u) => `<tr>
        <td><div class="user-cell"><span class="avatar" style="width:34px;height:34px">${esc((u.nombre || u.usuario).split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
          <div><div class="cell-main">${esc(u.nombre)}</div><div class="cell-sub">@${esc(u.usuario)}</div></div></div></td>
        <td><select class="select" data-rol="${esc(u.id)}" aria-label="Rol de ${esc(u.usuario)}"><option value="editor" ${u.rol === 'editor' ? 'selected' : ''}>editor</option><option value="admin" ${u.rol === 'admin' ? 'selected' : ''}>admin</option></select></td>
        <td>${fecha(u.ultimo_login)}</td>
        <td>${u.activo ? '<span class="pill pill-ok">✔ Activo</span>' : '<span class="pill pill-mut">Desactivado</span>'}</td>
        <td><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-secondary btn-sm" data-clave="${esc(u.id)}">nueva contraseña</button>
          <button class="btn btn-secondary btn-sm" data-activo="${esc(u.id)}">${u.activo ? 'desactivar' : 'activar'}</button></div></td>
      </tr>`).join('')}
    </tbody></table></section>`;
}
async function cargarUsuarios() {
  try { state.usuarios = await api('/api/usuarios'); }
  catch (e) { state.usuarios = []; toast('No se pudo cargar la lista de usuarios', 'err'); }
  if (state.vista === 'usuarios') render();
}
async function cambiarUsuario(id, datos) {
  try { await api('/api/usuarios/' + id, { method: 'PUT', body: JSON.stringify(datos) }); toast('Usuario actualizado', 'ok'); }
  catch (e) { toast(e.message, 'err'); }
  cargarUsuarios();
}
function nuevoUsuario() {
  const m = modal('Añadir usuario', `
    <div class="field"><label for="nuUsuario">Usuario</label><input class="input" id="nuUsuario" placeholder="ej. maria"></div>
    <div class="field"><label for="nuNombre">Nombre</label><input class="input" id="nuNombre" placeholder="María Pérez"></div>
    <div class="field"><label for="nuPass">Contraseña (mín. 8)</label><input class="input" id="nuPass" type="password"></div>
    <div class="field"><label for="nuRol">Rol</label><select class="select" id="nuRol" style="width:100%"><option value="editor">editor</option><option value="admin">admin</option></select></div>`,
    '<button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="nuOk">Crear usuario</button>');
  m.querySelector('#nuOk').addEventListener('click', async () => {
    try {
      await api('/api/usuarios', { method: 'POST', body: JSON.stringify({ usuario: m.querySelector('#nuUsuario').value, nombre: m.querySelector('#nuNombre').value, password: m.querySelector('#nuPass').value, rol: m.querySelector('#nuRol').value }) });
      m.remove(); toast('Usuario creado', 'ok'); cargarUsuarios();
    } catch (e) { toast(e.message, 'err'); }
  });
}

// ---------- asistente: ejecutar flujos en serie ----------
function nuevoWizard(proyectoId = null, flujoIds = []) {
  return { paso: proyectoId ? 2 : 1, proyectoId, flujoIds, corriendo: false, progreso: null, runId: null, detener: false };
}
function vistaWizard() {
  const w = state.wz;
  const pasos = ['Proyecto', 'Flujos', 'Confirmar'];
  const barra = `<div class="steps">${pasos.map((t, i) => `<span class="step ${w.paso === i + 1 ? 'on' : w.paso > i + 1 ? 'done' : ''}"><span class="step-dot">${i + 1}</span>${t}</span>${i < 2 ? '<span class="step-sep"></span>' : ''}`).join('')}</div>`;
  const cuerpo = w.paso === 1 ? wizardProyecto() : w.paso === 2 ? wizardFlujos() : wizardConfirmar();
  const avanzar = w.paso < 3
    ? `<button class="btn btn-primary" id="wzSig" ${w.paso === 1 && !w.proyectoId ? 'disabled' : ''} ${w.paso === 2 && !w.flujoIds.length ? 'disabled' : ''}>Siguiente →</button>`
    : (w.corriendo
      ? `<button class="btn btn-danger" id="wzDetener">✕ Detener</button>`
      : `<button class="btn btn-primary" id="wzIniciar" ${proyectoPorId(w.proyectoId)?.p.login_url ? '' : 'disabled'}>${ic('play', 16)} Iniciar ${w.flujoIds.length > 1 ? w.flujoIds.length + ' ejecuciones' : 'ejecución'}</button>`);
  return `<div class="wizard">
    <div class="card"><div class="card-head"><h2>Nueva ejecución</h2><span class="grow"></span>${barra}</div>
      <div class="card-body" style="display:grid;gap:14px">${cuerpo}</div></div>
    <div style="display:flex;justify-content:space-between;gap:12px">
      <button class="btn btn-ghost" id="wzAtras" ${w.paso === 1 || w.corriendo ? 'disabled' : ''}>← Anterior</button>${avanzar}
    </div></div>`;
}
function wizardProyecto() {
  const w = state.wz;
  return state.proyectos.filter((d) => !esPlantilla(d.p)).map((d) => `
    <button class="choice" data-elegir="${d.p.id}" role="radio" aria-checked="${w.proyectoId === d.p.id}">
      <span style="flex:1;min-width:0"><b>${esc(d.p.nombre)}</b><span class="hint">${esc(d.p.url_base)} · ${d.flujos.length} flujos</span></span>
    </button>`).join('') || '<div class="empty">No hay proyectos. Crea uno primero.</div>';
}
function wizardFlujos() {
  const w = state.wz;
  const d = proyectoPorId(w.proyectoId);
  if (!d) return '<div class="empty">Elige un proyecto en el paso anterior.</div>';
  const soloLectura = d.flujos.filter((f) => !f.modificaDatos).map((f) => f.id);
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span class="hint">Elige uno o varios flujos de <b>${esc(d.p.nombre)}</b>.</span>
      <span style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" id="wzSoloLectura" ${soloLectura.length ? '' : 'disabled'}>Solo lectura</button>
        <button class="btn btn-ghost btn-sm" id="wzTodos">Todos</button>
        <button class="btn btn-ghost btn-sm" id="wzNinguno">Ninguno</button></span>
    </div>
    ${d.flujos.length ? d.flujos.map((f) => `
      <label class="choice" style="cursor:pointer">
        <input type="checkbox" data-flujo="${f.id}" ${w.flujoIds.includes(f.id) ? 'checked' : ''} style="margin-top:3px;accent-color:var(--primary)">
        <span style="flex:1"><b>${esc(f.nombre)}</b><span class="hint">${f.pasos.length} pasos${f.modificaDatos ? ' · modifica datos' : ' · solo lectura'}</span></span>
      </label>`).join('') : '<div class="empty">Este proyecto no tiene flujos.</div>'}`;
}
function wizardConfirmar() {
  const w = state.wz;
  const d = proyectoPorId(w.proyectoId);
  const flujos = d ? d.flujos.filter((f) => w.flujoIds.includes(f.id)) : [];
  const pasosTotal = flujos.reduce((a, f) => a + f.pasos.length, 0);
  const resumen = `<div class="resumen">
    <div><span>Proyecto</span><span>${esc(d ? d.p.nombre : '—')}</span></div>
    <div><span>Flujos</span><span>${flujos.length}</span></div>
    <div><span>Pasos totales</span><span>${pasosTotal}</span></div>
    ${flujos.map((f, i) => `<div><span>${i + 1}.</span><span>${esc(f.nombre)} <span class="hint">(${f.pasos.length} pasos)</span></span></div>`).join('')}
  </div>`;
  const progreso = w.progreso ? `<div class="resumen">${w.progreso.map((x) => `<div><span>${esc(x.nombre)}</span><span>${x.estado}${x.id ? ` <button class="btn btn-ghost btn-sm" data-ver="${x.id}">ver informe</button>` : ''}</span></div>`).join('')}</div>` : '';
  const aviso = w.corriendo ? '<div class="hint">Ejecutando… puede tardar varios minutos. Puedes seguir usando el panel o detener la serie.</div>'
    : '<div class="hint">Se usan las credenciales de prueba guardadas en el proyecto.</div>';
  return resumen + loginBloque(d) + aviso + progreso;
}
function loginBloque(d) {
  if (!d) return '';
  const valor = state.wz.usuarioId || usuarioInicial(d);
  return `<div class="card" style="box-shadow:none"><div class="card-body" style="display:grid;gap:10px">
    <b>Usuario de prueba</b>
    ${d.p.login_url ? '' : '<div class="hint" style="color:var(--danger-text)">Este proyecto no tiene URL de login: guárdala en "Usuarios de prueba" del proyecto antes de ejecutar.</div>'}
    ${selectUsuario(d, 'wzUsuario', valor)}
    ${valor === OTRO_USUARIO ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><input class="input" id="wzUser" placeholder="usuario"><input class="input" id="wzPass" type="password" placeholder="contraseña"></div>` : ''}
  </div></div>`;
}
function enlazarWizard() {
  const w = state.wz;
  if (!w) return;
  document.querySelectorAll('[data-elegir]').forEach((b) => b.addEventListener('click', () => { w.proyectoId = +b.dataset.elegir; w.flujoIds = []; w.usuarioId = null; render(); }));
  document.querySelectorAll('input[data-flujo]').forEach((c) => c.addEventListener('change', () => {
    const id = +c.dataset.flujo;
    w.flujoIds = c.checked ? [...w.flujoIds, id] : w.flujoIds.filter((x) => x !== id);
    if ($('#wzSig')) $('#wzSig').disabled = !w.flujoIds.length;
  }));
  const d = proyectoPorId(w.proyectoId);
  $('#wzSoloLectura')?.addEventListener('click', () => { w.flujoIds = d.flujos.filter((f) => !f.modificaDatos).map((f) => f.id); render(); });
  $('#wzTodos')?.addEventListener('click', () => { w.flujoIds = d.flujos.map((f) => f.id); render(); });
  $('#wzNinguno')?.addEventListener('click', () => { w.flujoIds = []; render(); });
  $('#wzAtras')?.addEventListener('click', () => { if (w.paso > 1) { w.paso--; render(); } });
  $('#wzSig')?.addEventListener('click', () => { if (w.paso < 3) { w.paso++; render(); } });
  $('#wzIniciar')?.addEventListener('click', iniciarEjecucion);
  $('#wzDetener')?.addEventListener('click', () => { w.detener = true; cancelarRun(w.runId); });
}
async function iniciarEjecucion() {
  const w = state.wz;
  const d = proyectoPorId(w.proyectoId);
  const flujos = d.flujos.filter((f) => w.flujoIds.includes(f.id));
  if (flujos.some((f) => f.modificaDatos) && !confirm('Algunos flujos CREAN, EDITAN o ANULAN datos reales del ambiente. ¿Seguro que es un ambiente de pruebas?')) return;
  // usuario elegido: su id (el servidor usa su contraseña guardada) o, si es "otro", el usuario y la contraseña escritos
  const valor = w.usuarioId || usuarioInicial(d);
  let login;
  if (valor !== OTRO_USUARIO) login = { usuarioId: +valor };
  else {
    const user = ($('#wzUser')?.value || '').trim(), password = $('#wzPass')?.value || '';
    if (!user || !password) return toast('Escribe el usuario y la contraseña, o elige un usuario guardado.', 'err');
    login = { user, password };
  }
  w.login = login;
  w.corriendo = true; w.detener = false;
  w.progreso = flujos.map((f) => ({ nombre: f.nombre, estado: '<span class="pill pill-mut">en espera</span>', id: null }));
  render();
  for (let i = 0; i < flujos.length; i++) {
    if (w.detener) { w.progreso.slice(i).forEach((x) => { x.estado = '<span class="pill pill-mut">no ejecutado</span>'; }); break; }
    w.progreso[i].estado = '<span class="pill pill-live">▶ ejecutando</span>';
    w.runId = nuevoRunId();
    render();
    try {
      const r = await api('/api/proyectos/' + d.p.id + '/flujos/' + flujos[i].id + '/ejecutar', { method: 'POST', body: JSON.stringify({ runId: w.runId, ...w.login }) });
      if (r.cancelado) { w.progreso[i].estado = '<span class="pill pill-mut">cancelada</span>'; w.detener = true; }
      else {
        w.progreso[i].id = r.id || null;
        w.progreso[i].estado = (r.resumen && r.resumen.completo) ? pillDeEstado('completada') : pillDeEstado('fallida');
      }
    } catch (e) { w.progreso[i].estado = '<span class="pill pill-err">' + esc(e.message) + '</span>'; }
    w.runId = null;
    render();
  }
  w.corriendo = false;
  toast(w.detener ? 'Serie detenida' : 'Ejecución terminada', 'ok');
  await cargarTodo().catch(() => {});
  render();
}

// ---------- render y eventos ----------
const VISTA_RENDER = {
  dashboard: () => vistaDashboard(), proyectos: () => vistaProyectos(), plantillas: () => vistaPlantillas(), ia: () => vistaIA(),
  analizar: () => vistaAnalizar(), historial: () => vistaHistorial(), programadas: () => vistaProgramadas(), usuarios: () => vistaUsuarios(), wizard: () => vistaWizard(),
};

function render() {
  const fn = VISTA_RENDER[state.vista] || VISTA_RENDER.dashboard;
  $('#app').innerHTML = shell(fn());
  enlazar();
  sincronizarUrl();
}
// la URL muestra el proyecto abierto (?proyecto=<slug>) para compartir o abrir enlaces directos
function sincronizarUrl() {
  const d = state.detalleId ? proyectoPorId(state.detalleId) : null;
  const u = new URL(location.href);
  if (d) u.searchParams.set('proyecto', d.p.slug); else u.searchParams.delete('proyecto');
  if (u.href !== location.href) history.replaceState(null, '', u);
}

function enlazar() {
  document.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.vista === 'wizard') state.wz = state.wz || nuevoWizard();
    state.vista = b.dataset.vista;
    state.detalleId = null;
    if (state.vista === 'usuarios') cargarUsuarios();
    render();
  }));
  $('#btnSalir')?.addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = 'login.html'; });
  $('#btnMiPassword')?.addEventListener('click', modalPassword);
  document.querySelectorAll('[data-abrir]').forEach((b) => b.addEventListener('click', () => { state.detalleId = +b.dataset.abrir; state.detalleSeccion = 'flujos'; render(); }));
  document.querySelectorAll('[data-editar-proy]').forEach((b) => b.addEventListener('click', () => modalProyecto(proyectoPorId(+b.dataset.editarProy).p)));
  document.querySelectorAll('[data-volver]').forEach((b) => b.addEventListener('click', () => { state.detalleId = null; render(); }));
  document.querySelectorAll('[data-ejecutar]').forEach((b) => b.addEventListener('click', () => {
    state.wz = nuevoWizard(+b.dataset.ejecutar, b.dataset.flujo ? [+b.dataset.flujo] : []);
    state.vista = 'wizard'; state.detalleId = null; render();
  }));
  document.querySelectorAll('[data-plantilla]').forEach((b) => b.addEventListener('click', () => añadirPlantilla(+b.dataset.plantilla)));
  document.querySelectorAll('[data-ver]').forEach((el) => el.addEventListener('click', () => verEjecucion(+el.dataset.ver)));
  document.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => { state.histFiltro = b.dataset.filtro; render(); }));
  $('#histBusca')?.addEventListener('input', (e) => { state.histBusca = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#histBusca'); n.focus(); n.setSelectionRange(pos, pos); });
  document.querySelectorAll('[data-prog-on]').forEach((c) => c.addEventListener('change', () => cambiarProgramacion(+c.dataset.progOn, c.checked)));
  document.querySelectorAll('[data-prog-ahora]').forEach((b) => b.addEventListener('click', () => ejecutarAhora(+b.dataset.progAhora)));
  document.querySelectorAll('[data-prog-config]').forEach((b) => b.addEventListener('click', () => modalProgramacion(+b.dataset.progConfig)));
  document.querySelectorAll('[data-rol]').forEach((s) => s.addEventListener('change', () => cambiarUsuario(s.dataset.rol, { rol: s.value })));
  document.querySelectorAll('[data-activo]').forEach((b) => b.addEventListener('click', () => {
    const u = state.usuarios.find((x) => x.id === b.dataset.activo); cambiarUsuario(u.id, { activo: !u.activo });
  }));
  document.querySelectorAll('[data-clave]').forEach((b) => b.addEventListener('click', () => {
    const u = state.usuarios.find((x) => x.id === b.dataset.clave);
    const p = prompt('Nueva contraseña para "' + u.usuario + '" (mín. 8 caracteres):');
    if (p) cambiarUsuario(u.id, { password: p });
  }));
  $('#btnNuevoUsuario')?.addEventListener('click', nuevoUsuario);
  $('#btnNuevoProyecto')?.addEventListener('click', () => modalProyecto(null));
  document.querySelectorAll('[data-seccion]').forEach((b) => b.addEventListener('click', () => { state.detalleSeccion = b.dataset.seccion; render(); }));
  document.querySelectorAll('[data-nuevo-flujo]').forEach((b) => b.addEventListener('click', () => modalFlujo(+b.dataset.nuevoFlujo, null)));
  document.querySelectorAll('[data-editar-flujo]').forEach((b) => b.addEventListener('click', () => modalFlujo(+b.dataset.pid, proyectoPorId(+b.dataset.pid).flujos.find((f) => f.id === +b.dataset.editarFlujo))));
  document.querySelectorAll('[data-ajustar]').forEach((b) => b.addEventListener('click', () => ajustarFlujo(+b.dataset.pid, +b.dataset.ajustar)));
  document.querySelectorAll('[data-borrar-flujo]').forEach((b) => b.addEventListener('click', () => borrarFlujo(+b.dataset.pid, +b.dataset.borrarFlujo)));
  $('#copiaOrigen')?.addEventListener('change', (e) => { state.copia = { origenId: e.target.value ? +e.target.value : null, sel: [] }; render(); });
  document.querySelectorAll('[data-copia]').forEach((c) => c.addEventListener('change', () => {
    const id = +c.dataset.copia;
    state.copia.sel = c.checked ? [...state.copia.sel, id] : state.copia.sel.filter((x) => x !== id);
    const b = $('#copiaBtn'); if (b) b.disabled = !state.copia.sel.length;
  }));
  $('#copiaBtn')?.addEventListener('click', copiarFlujos);
  $('#crUrlGuardar')?.addEventListener('click', guardarUrlLogin);
  document.querySelectorAll('[data-usu-nuevo]').forEach((b) => b.addEventListener('click', () => modalUsuario(proyectoPorId(+b.dataset.usuNuevo), null)));
  document.querySelectorAll('[data-usu-editar]').forEach((b) => b.addEventListener('click', () => { const d = proyectoPorId(+b.dataset.pid); modalUsuario(d, d.usuarios.find((u) => u.id === +b.dataset.usuEditar)); }));
  document.querySelectorAll('[data-usu-pred]').forEach((b) => b.addEventListener('click', () => predeterminarUsuario(+b.dataset.pid, +b.dataset.usuPred)));
  document.querySelectorAll('[data-usu-borrar]').forEach((b) => b.addEventListener('click', () => borrarUsuarioProy(+b.dataset.pid, +b.dataset.usuBorrar)));
  $('#ajGuardarProy')?.addEventListener('click', guardarAjustesProyecto);
  $('#btnEliminarProy')?.addEventListener('click', eliminarProyecto);
  $('#estadoProy')?.addEventListener('change', (e) => cargarEstado(+e.target.value));
  document.querySelectorAll('[data-estado]').forEach((b) => b.addEventListener('click', () => { state.estado.filtro = b.dataset.estado; render(); }));
  document.querySelectorAll('[data-tipo]').forEach((b) => b.addEventListener('click', () => { state.analisis.tipo = b.dataset.tipo; state.analisis.resultado = null; render(); }));
  $('#anEjecutar')?.addEventListener('click', ejecutarAnalisis);
  $('#anProy')?.addEventListener('change', (e) => {
    leerFormularioAnalisis();
    const a = state.analisis;
    a.proyectoId = +e.target.value || null;
    const d = proyectoPorId(a.proyectoId);
    a.loginUrl = d ? d.p.login_url || '' : '';
    a.usuarioId = usuarioInicial(d);
    a.user = ''; a.password = '';
    render();
  });
  $('#anUsuario')?.addEventListener('change', (e) => { leerFormularioAnalisis(); state.analisis.usuarioId = e.target.value; render(); });
  $('#wzUsuario')?.addEventListener('change', (e) => { state.wz.usuarioId = e.target.value; render(); });
  $('#anCancelar')?.addEventListener('click', () => cancelarRun(state.analisis.runId));
  $('#iaProy')?.addEventListener('change', (e) => { state.ia.proyectoId = e.target.value ? +e.target.value : null; });
  $('#iaDesc')?.addEventListener('input', (e) => { state.ia.descripcion = e.target.value; });
  $('#iaRuta')?.addEventListener('input', (e) => { state.ia.ruta = e.target.value; });
  $('#iaGenerar')?.addEventListener('click', generarConIA);
  $('#bGuardar')?.addEventListener('click', guardarBorrador);
  $('#bDescartar')?.addEventListener('click', () => { state.ia.borrador = null; state.ia.avisos = []; state.ia.pantalla = null; render(); });
  enlazarWizard();
  if (state.vista === 'dashboard' && state.estado.pid && state.estado.filas === null && !state.estado.cargando) cargarEstado(state.estado.pid);}

// ---------- acciones de proyecto y flujo ----------
async function borrarFlujo(pid, fid) {
  const f = proyectoPorId(pid).flujos.find((x) => x.id === fid);
  if (!confirm('¿Eliminar el flujo "' + f.nombre + '"? Las ejecuciones ya guardadas en el historial no se borran.')) return;
  try { await api('/api/proyectos/' + pid + '/flujos/' + fid, { method: 'DELETE' }); toast('Flujo eliminado', 'ok'); await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
// ---------- usuarios de prueba de un proyecto (varios por proyecto; la contraseña nunca viene del servidor) ----------
// el predeterminado del proyecto, o "otro" si no tiene usuarios guardados
function usuarioInicial(d) {
  const pred = d && (d.usuarios || []).find((u) => u.porDefecto);
  return pred ? String(pred.id) : OTRO_USUARIO;
}
// <select> con los usuarios guardados del proyecto y la opción "Otro usuario…" (credenciales escritas a mano)
function selectUsuario(d, id, valor) {
  return `<select class="select" id="${id}" style="width:100%" aria-label="Usuario de prueba">
    ${(d.usuarios || []).map((u) => `<option value="${u.id}" ${String(valor) === String(u.id) ? 'selected' : ''}>${esc(u.etiqueta)} (${esc(u.usuario)})${u.porDefecto ? ' · predeterminado' : ''}</option>`).join('')}
    <option value="${OTRO_USUARIO}" ${valor === OTRO_USUARIO ? 'selected' : ''}>Otro usuario…</option></select>`;
}
function modalUsuario(d, u) {
  const sinNinguno = !(d.usuarios || []).length;
  const m = modal(u ? 'Editar usuario de prueba' : 'Nuevo usuario de prueba', `
    <div class="field"><label for="puEtiqueta">Nombre</label><input class="input" id="puEtiqueta" value="${esc(u ? u.etiqueta : '')}" placeholder="p. ej. Administrador"></div>
    <div class="field"><label for="puUsuario">Usuario</label><input class="input" id="puUsuario" value="${esc(u ? u.usuario : '')}"></div>
    <div class="field"><label for="puPass">Contraseña ${u && u.tienePassword ? '(guardada)' : ''}</label><input class="input" id="puPass" type="password" placeholder="${u && u.tienePassword ? 'sin cambios' : ''}"></div>
    <label class="check"><input type="checkbox" id="puPred" ${sinNinguno ? 'checked' : ''}> <span>marcar como predeterminado (el que se usa si no eliges otro)</span></label>`,
    '<button class="btn btn-secondary" data-cerrar>Cancelar</button><button class="btn btn-primary" id="puOk">Guardar</button>');
  m.querySelector('#puOk').addEventListener('click', async () => {
    const datos = { etiqueta: m.querySelector('#puEtiqueta').value, usuario: m.querySelector('#puUsuario').value, password: m.querySelector('#puPass').value, porDefecto: m.querySelector('#puPred').checked };
    try {
      await api('/api/proyectos/' + d.p.id + '/usuarios' + (u ? '/' + u.id : ''), { method: u ? 'PUT' : 'POST', body: JSON.stringify(datos) });
      m.remove(); toast('Usuario de prueba guardado', 'ok'); await cargarTodo(); render();
    } catch (e) { toast(e.message, 'err'); }
  });
}
async function predeterminarUsuario(pid, uid) {
  try { await api('/api/proyectos/' + pid + '/usuarios/' + uid + '/predeterminado', { method: 'PUT' }); toast('Usuario predeterminado', 'ok'); await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
async function borrarUsuarioProy(pid, uid) {
  const u = proyectoPorId(pid).usuarios.find((x) => x.id === uid);
  if (!confirm('¿Eliminar el usuario de prueba "' + u.etiqueta + '"? Las ejecuciones ya guardadas en el historial no se borran.')) return;
  try { await api('/api/proyectos/' + pid + '/usuarios/' + uid, { method: 'DELETE' }); toast('Usuario eliminado', 'ok'); await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
async function guardarUrlLogin() {
  try { await api('/api/proyectos/' + state.detalleId, { method: 'PUT', body: JSON.stringify({ loginUrl: $('#crUrl').value.trim() }) }); toast('URL de login guardada', 'ok'); await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
async function guardarAjustesProyecto() {
  const datos = { nombre: $('#ajNombre').value, urlBase: $('#ajUrl').value, loginUrl: $('#ajLogin').value, descripcion: $('#ajDesc').value, iframeContenido: $('#ajIframe').value };
  try { await api('/api/proyectos/' + state.detalleId, { method: 'PUT', body: JSON.stringify(datos) }); toast('Ajustes guardados', 'ok'); await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
async function eliminarProyecto() {
  const d = proyectoPorId(state.detalleId);
  const escrito = prompt('Esto elimina el proyecto "' + d.p.nombre + '" (el historial ya guardado no se borra). Escribe su nombre para confirmar:');
  if (escrito === null) return;
  if (escrito.trim() !== d.p.nombre) { toast('El nombre no coincide: no se eliminó nada.', 'err'); return; }
  try { await api('/api/proyectos/' + d.p.id, { method: 'DELETE' }); toast('Proyecto eliminado', 'ok'); state.detalleId = null; await cargarTodo(); render(); }
  catch (e) { toast(e.message, 'err'); }
}
async function cambiarProgramacion(pid, activa) {
  const d = proyectoPorId(pid);
  try {
    d.prog = await api('/api/proyectos/' + pid + '/programacion', { method: 'PUT', body: JSON.stringify({ activa, hora: d.prog.hora, soloLectura: d.prog.soloLectura, limpiar: d.prog.limpiar, webhook: d.prog.webhook || '' }) });
    toast('Programación ' + (activa ? 'activada' : 'pausada'), 'ok');
  } catch (e) { toast(e.message, 'err'); }
  render();
}
async function ejecutarAhora(pid) {
  if (!confirm('Se ejecutan ahora los flujos programados del proyecto. Puede tardar varios minutos. ¿Continuar?')) return;
  try { await api('/api/proyectos/' + pid + '/programacion/ejecutar', { method: 'POST' }); toast('Ejecución programada lanzada', 'ok'); }
  catch (e) { toast(e.message, 'err'); }
}

// ---------- modal ----------
function modal(titulo, cuerpo, acciones) {
  const m = document.createElement('div');
  m.className = 'modal-root';
  m.innerHTML = `<div class="modal-backdrop" data-cerrar></div><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div style="display:flex;align-items:center;gap:10px"><h3 style="flex:1">${esc(titulo)}</h3><button class="icon-btn" data-cerrar aria-label="Cerrar">${ic('x', 18)}</button></div>
    <div style="display:grid;gap:12px">${cuerpo}</div><div class="modal-actions">${acciones}</div></div>`;
  document.body.appendChild(m);
  m.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => m.remove()));
  return m;
}

// ---------- arranque ----------
(async function arrancar() {
  try { state.usuario = (await api('/api/yo')).usuario; }
  catch (e) { return; }
  try { await cargarTodo(); } catch (e) { toast('No se pudieron cargar los datos: ' + e.message, 'err'); }
  // enlace directo: ?proyecto=<slug> abre ese proyecto (ver sincronizarUrl)
  const slugInicial = new URL(location.href).searchParams.get('proyecto');
  const inicial = slugInicial && state.proyectos.find((d) => d.p.slug === slugInicial);
  if (inicial) { state.vista = 'proyectos'; state.detalleId = inicial.p.id; state.detalleSeccion = 'flujos'; }
  render();
})();
