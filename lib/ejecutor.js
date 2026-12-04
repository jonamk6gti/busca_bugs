// === ejecutor.js ===
// Ejecuta un flujo guardado y registra la ejecución (fila en "ejecuciones" + JSON y capturas en disco). Lo usan el
// botón "ejecutar flujo" del panel (rutas.js) y la ejecución programada (programador.js), para que las dos hagan
// exactamente lo mismo.
const motor = require('./motor');
const almacen = require('./almacen');
const db = require('./db');
const ejecucionesActivas = require('./ejecucionesActivas');

// inserta la fila índice en "ejecuciones" (id, proyecto/flujo/usuario, resumen para listar rápido) y GUARDA
// el detalle completo (con capturas) en disco con ese mismo id — es el único lugar que asigna un id nuevo.
async function registrarEjecucion(resultado, { proyectoId, flujoId, usuarioId } = {}) {
  const r = resultado.resumen || {};
  const columnas = {
    proyecto_id: proyectoId || null,
    flujo_id: flujoId || null,
    usuario_id: usuarioId || null,
    tipo: resultado.tipo,
    url_solicitada: resultado.urlSolicitada || null,
    titulo: (resultado.titulo || resultado.flujoNombre || '').slice(0, 300) || null,
    ok: resultado.ok ? 1 : 0,
    completo: r.completo != null ? (r.completo ? 1 : 0) : null,
    pasos_ok: r.pasosOk != null ? r.pasosOk : null,
    pasos_total: r.totalPasos != null ? r.totalPasos : null,
    hallazgos_total: r.total != null ? r.total : null,
    hallazgos_altos: r.alta != null ? r.alta : null,
  };
  const campos = Object.keys(columnas);
  const res = await db.query(
    'INSERT INTO ejecuciones (' + campos.join(',') + ') VALUES (' + campos.map(() => '?').join(',') + ')',
    campos.map(c => columnas[c]));
  resultado.id = res.insertId;
  almacen.guardar(resultado);
  return resultado;
}

// proyecto = fila de "proyectos"; flujo = flujosDb.obtener(); cred = { loginUrl, user, password } YA resueltas
// (proyectos.resolverCredenciales). Devuelve el resultado registrado; lanza si no se pudo ni abrir el navegador.
async function ejecutarFlujoGuardado({ proyecto, flujo, cred, usuarioId, origen, runId }) {
  const log = [];
  const urlLogin = cred.loginUrl || proyecto.login_url;
  const def = { nombre: flujo.nombre, pasos: flujo.pasos, autenticacion: flujo.autenticacion };
  const base = {
    ok: true, tipo: 'flujo', timestamp: new Date().toISOString(), origen: origen || 'panel',
    flujoId: flujo.id, flujoNombre: flujo.nombre, proyectoId: Number(proyecto.id), log,
  };

  let browser;
  try {
    browser = await motor.lanzarNavegador();
    ejecucionesActivas.registrar(runId, browser);
    const page = await browser.newPage();
    motor.adjuntarManejoDialogos(page, log);

    // los flujos con autenticacion:'propia' (ej. "A1 · Sesión") prueban el login en sí, así que arrancan
    // SIN sesión y se loguean/deslogean ellos mismos con pasos "login"/"cerrarSesion"
    const auth = def.autenticacion === 'propia'
      ? { ok: true, motivo: 'este flujo gestiona su propio login (parte de lo que se prueba)' }
      : await motor.intentarLogin(page, urlLogin, cred.user, cred.password, log, proyecto.selectores_login);

    if (!auth.ok) {
      const resultado = {
        ...base, autenticacion: auth, pasos: [],
        resumen: { totalPasos: flujo.pasos.length, pasosOk: 0, pasosFallidos: 0, abortadoEnLogin: true },
      };
      return registrarEjecucion(resultado, { proyectoId: proyecto.id, flujoId: flujo.id, usuarioId });
    }

    const ctx = motor.generarContexto();
    const pasos = await motor.ejecutarFlujo(page, def, ctx, urlLogin, { loginUrl: urlLogin, user: cred.user, password: cred.password },
      proyecto.iframe_contenido, proyecto.selectores_login);
    const pasosOk = pasos.filter(p => p.ok).length;
    const resultado = {
      ...base, autenticacion: auth, datosDePrueba: ctx, pasos,
      resumen: {
        totalPasos: flujo.pasos.length, pasosOk, pasosFallidos: pasos.length - pasosOk,
        abortadoEnLogin: false, completo: pasos.length === flujo.pasos.length && pasosOk === flujo.pasos.length,
      },
    };
    return registrarEjecucion(resultado, { proyectoId: proyecto.id, flujoId: flujo.id, usuarioId });
  } finally {
    ejecucionesActivas.liberar(runId);
    if (browser) await browser.close();
  }
}

// tablero: cada flujo activo del proyecto con el resultado de su última ejecución (todo en una consulta).
// También lo usa programador.js para comparar el estado antes/después de una corrida programada.
async function estadoDeFlujos(proyectoId) {
  const filas = await db.query(
    `SELECT f.id, f.nombre, f.grupo, f.limpieza, f.falla_esperada, f.hallazgo, JSON_LENGTH(f.pasos) AS pasos,
            e.id AS ejecucion_id, e.creado_en, e.pasos_ok, e.pasos_total, e.completo, e.ok
     FROM flujos f
     LEFT JOIN (
       SELECT x.* FROM (
         SELECT e.*, ROW_NUMBER() OVER (PARTITION BY flujo_id ORDER BY creado_en DESC, id DESC) AS rn
         FROM ejecuciones e WHERE tipo='flujo' AND flujo_id IS NOT NULL
       ) x WHERE x.rn = 1
     ) e ON e.flujo_id = f.id
     WHERE f.proyecto_id = ? AND f.activo = 1
     ORDER BY f.nombre`, [proyectoId]);
  return filas.map(f => ({
    id: f.id, nombre: f.nombre, grupo: f.grupo || null, limpieza: !!f.limpieza, pasos: f.pasos,
    fallaEsperada: !!f.falla_esperada, hallazgo: f.hallazgo || null,
    // en una corrida normal "completo" siempre es 0 o 1; si quedó NULL es porque el flujo se abortó
    // en el login (resultado.resumen no trae "completo" en ese caso — ver registrarEjecucion)
    ultima: f.ejecucion_id ? {
      id: f.ejecucion_id, timestamp: f.creado_en, pasosOk: f.pasos_ok, totalPasos: f.pasos_total,
      completo: !!f.completo, abortadoEnLogin: f.completo === null,
    } : null,
  }));
}

module.exports = { registrarEjecucion, ejecutarFlujoGuardado, estadoDeFlujos };
