// === programador.js ===
// Ejecución programada: cada proyecto puede correr sus flujos solo, todos los días a una hora (columnas
// programacion_* de "proyectos", migración 004), con el usuario de prueba guardado en el proyecto. Al terminar
// compara con el estado anterior y, si hay FALLOS NUEVOS (flujos que antes pasaban o no se habían corrido y ahora
// fallan) o flujos ARREGLADOS, avisa por un webhook entrante (Teams, Slack, Google Chat: todos aceptan {"text": …}).
//
// Variables de entorno: ZONA_HORARIA (Europe/Madrid por defecto; la hora del contenedor es UTC) y URL_PUBLICA
// (ej. http://100.84.195.20:3003) para poner en el aviso el link a cada informe.
const db = require('./db');
const proyectos = require('./proyectos');
const flujosDb = require('./flujosDb');
const { ejecutarFlujoGuardado, estadoDeFlujos } = require('./ejecutor');

const ZONA = process.env.ZONA_HORARIA || 'Europe/Madrid';
const URL_PUBLICA = (process.env.URL_PUBLICA || '').replace(/\/+$/, '');

const corriendo = new Map();      // proyectoId -> { inicio, hechos, total } mientras corre
const ultimoResumen = new Map();  // proyectoId -> resumen de la última corrida (programada o "ejecutar ahora")

// fecha y hora actuales en la zona configurada, sin depender del tzdata del sistema
function ahoraEnZona() {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return { fecha: partes.year + '-' + partes.month + '-' + partes.day, hora: partes.hour + ':' + partes.minute };
}

// misma clasificación que el tablero del panel (app-comun.js cargarEstado)
function claseDe(f) {
  const u = f.ultima;
  if (!u) return 'nunca';
  if (u.abortadoEnLogin) return 'fail';
  if (u.completo) return 'ok';
  return f.fallaEsperada ? 'esperada' : 'fail';
}

async function enviarAviso(webhook, texto) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(webhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: texto }), signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('el webhook respondió ' + r.status + ': ' + (await r.text()).slice(0, 200));
  } finally {
    clearTimeout(t);
  }
}

const linkInforme = (id) => URL_PUBLICA && id ? ' — ' + URL_PUBLICA + '/informe/' + id : '';

function textoAviso(proyecto, r) {
  const l = [];
  l.push('ALC Inspector · ' + proyecto.nombre + ' — ' + (r.origen === 'programada' ? 'ejecución programada' : 'ejecución manual') + ' del ' + r.fecha);
  l.push(r.ok + ' pasan · ' + r.fallan + ' fallan · ' + r.esperadas + ' fallan como se esperaba (' + r.ejecutados + ' flujos, ' + Math.round(r.segundos / 60) + ' min)');
  if (r.error) l.push('ERROR: ' + r.error);
  if (r.nuevosFallos.length) {
    l.push('', 'FALLOS NUEVOS:');
    r.nuevosFallos.forEach(f => l.push('✘ ' + f.nombre + ' (' + f.detalle + ')' + linkInforme(f.ejecucionId)));
  }
  if (r.arreglados.length) {
    l.push('', 'ARREGLADOS:');
    r.arreglados.forEach(f => l.push('✔ ' + f.nombre + linkInforme(f.ejecucionId)));
  }
  if (r.siguenFallando.length) l.push('', 'Siguen fallando: ' + r.siguenFallando.map(f => f.nombre).join(', '));
  return l.join('\n');
}

// corre los flujos del proyecto uno detrás de otro y devuelve el resumen (también lo avisa si corresponde)
async function ejecutarProyecto(proyectoId, { origen = 'manual', forzarAviso = false } = {}) {
  if (corriendo.has(Number(proyectoId))) throw new Error('ya hay una ejecución de este proyecto en curso');
  const proyecto = await proyectos.obtener(proyectoId);
  if (!proyecto) throw new Error('Proyecto no encontrado');
  const estado = { inicio: Date.now(), hechos: 0, total: 0 };
  corriendo.set(Number(proyectoId), estado);
  const r = {
    origen, fecha: ahoraEnZona().fecha + ' ' + ahoraEnZona().hora, ejecutados: 0, ok: 0, fallan: 0, esperadas: 0,
    nuevosFallos: [], arreglados: [], siguenFallando: [], segundos: 0, error: null,
  };
  try {
    const antes = new Map((await estadoDeFlujos(proyectoId)).map(f => [f.id, claseDe(f)]));
    const todos = await flujosDb.listar(proyectoId);
    const normales = todos.filter(f => !f.limpieza && !(proyecto.programacion_solo_lectura && f.modificaDatos));
    const limpiezas = proyecto.programacion_limpiar ? todos.filter(f => f.limpieza) : [];
    const lista = [...normales, ...limpiezas]; // la limpieza, siempre al final
    estado.total = lista.length;

    const cred = await proyectos.resolverCredenciales(proyecto, {}, true);
    if (!cred.user || !cred.password) throw new Error('el proyecto no tiene usuario y contraseña de prueba guardados (Flujos QA → "guardar en el proyecto")');
    const ejecuciones = new Map();
    for (const flujo of lista) {
      try {
        const res = await ejecutarFlujoGuardado({ proyecto, flujo, cred: { loginUrl: proyecto.login_url, ...cred }, usuarioId: null, origen });
        ejecuciones.set(flujo.id, res);
        if (res.resumen && res.resumen.abortadoEnLogin) { r.error = 'el login en la app falló: se cortó la serie'; break; }
      } catch (e) {
        ejecuciones.set(flujo.id, { error: e.message });
      }
      estado.hechos++;
      r.ejecutados++;
    }

    const despues = await estadoDeFlujos(proyectoId);
    for (const f of despues) {
      if (!ejecuciones.has(f.id)) continue;
      const clase = claseDe(f);
      const res = ejecuciones.get(f.id);
      const detalle = res.error ? 'error: ' + res.error : (res.resumen ? res.resumen.pasosOk + '/' + res.resumen.totalPasos + ' pasos' : '');
      const item = { nombre: f.nombre, ejecucionId: f.ultima && f.ultima.id, detalle };
      if (clase === 'ok') r.ok++; else if (clase === 'esperada') r.esperadas++; else r.fallan++;
      const previo = antes.get(f.id);
      if (clase === 'fail' && previo !== 'fail') r.nuevosFallos.push(item);
      else if (clase === 'fail') r.siguenFallando.push(item);
      else if (clase === 'ok' && previo === 'fail') r.arreglados.push(item);
    }
  } catch (e) {
    r.error = e.message;
  } finally {
    r.segundos = Math.round((Date.now() - estado.inicio) / 1000);
    corriendo.delete(Number(proyectoId));
  }

  if (proyecto.aviso_webhook && (forzarAviso || r.nuevosFallos.length || r.arreglados.length || r.error)) {
    try { await enviarAviso(proyecto.aviso_webhook, textoAviso(proyecto, r)); r.avisoEnviado = true; }
    catch (e) { r.avisoError = e.message; console.warn('[programador] no se pudo enviar el aviso de "' + proyecto.nombre + '": ' + e.message); }
  }
  ultimoResumen.set(Number(proyectoId), r);
  console.log('[programador] ' + proyecto.nombre + ': ' + r.ok + ' pasan, ' + r.fallan + ' fallan, ' + r.nuevosFallos.length + ' fallo(s) nuevo(s)' + (r.error ? ' — ' + r.error : ''));
  return r;
}

// cada 30 s: los proyectos con programación activa cuya hora ya llegó hoy y que todavía no corrieron hoy. Si el
// servidor estaba apagado a esa hora, corre en cuanto arranca (mismo día). programacion_ultima se marca ANTES de
// correr, para que un reinicio a mitad no la lance dos veces.
async function revisar(app) {
  if (!app.locals.dbListo) return;
  const { fecha, hora } = ahoraEnZona();
  let pendientes;
  try {
    pendientes = await db.query(
      `SELECT id FROM proyectos WHERE activo=1 AND programacion_activa=1 AND programacion_hora IS NOT NULL
       AND programacion_hora <= ? AND (programacion_ultima IS NULL OR programacion_ultima < ?)`, [hora, fecha]);
  } catch (e) { return; } // p. ej. la migración 004 todavía no se aplicó
  for (const { id } of pendientes) {
    if (corriendo.has(id)) continue;
    await db.query('UPDATE proyectos SET programacion_ultima=? WHERE id=?', [fecha, id]);
    ejecutarProyecto(id, { origen: 'programada' }).catch(e => console.warn('[programador] ' + e.message));
  }
}

function iniciar(app) {
  setInterval(() => { revisar(app).catch(() => {}); }, 30000).unref();
}

async function guardarConfig(proyectoId, { activa, hora, soloLectura, limpiar, webhook }) {
  if (activa && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora || '')) throw new Error('La hora debe tener el formato HH:MM (ej. 07:30)');
  const w = (webhook || '').trim();
  if (w) { try { if (!/^https?:$/.test(new URL(w).protocol)) throw new Error(); } catch (e) { throw new Error('El webhook debe ser una URL http(s) válida'); } }
  const p = await proyectos.obtener(proyectoId);
  if (!p) throw new Error('Proyecto no encontrado');
  // si se cambia la hora a una que ya pasó hoy, no correr hasta mañana (salvo que nunca haya corrido y se active ahora)
  await db.query(
    `UPDATE proyectos SET programacion_activa=?, programacion_hora=?, programacion_solo_lectura=?, programacion_limpiar=?,
     aviso_webhook=?, programacion_ultima=IF(? AND ? <= ?, ?, programacion_ultima) WHERE id=?`,
    [activa ? 1 : 0, hora || null, soloLectura === false ? 0 : 1, limpiar ? 1 : 0, w || null,
      activa ? 1 : 0, hora || '99:99', ahoraEnZona().hora, ahoraEnZona().fecha, proyectoId]);
  return configDe(await proyectos.obtener(proyectoId));
}

function configDe(p) {
  const pid = Number(p.id);
  const c = corriendo.get(pid);
  return {
    activa: !!p.programacion_activa, hora: p.programacion_hora || '', soloLectura: !!p.programacion_solo_lectura,
    limpiar: !!p.programacion_limpiar, webhook: p.aviso_webhook || '', ultimaFecha: p.programacion_ultima || null,
    zona: ZONA, corriendo: c ? { hechos: c.hechos, total: c.total, segundos: Math.round((Date.now() - c.inicio) / 1000) } : null,
    ultimoResumen: ultimoResumen.get(pid) || null,
  };
}

module.exports = { iniciar, ejecutarProyecto, enviarAviso, guardarConfig, configDe, ahoraEnZona, textoAviso, claseDe, corriendo };
