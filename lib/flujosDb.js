// === flujosDb.js ===
// CRUD de flujos QA guardados en MariaDB, editables desde el panel. Reemplaza al catálogo fijo que antes vivía
// solo en lib/flujos.js (ese archivo ahora se usa únicamente como semilla inicial, ver lib/semilla.js).
//
// Un flujo es { nombre, grupo, descripcion, pasos: [...], modificaDatos, fallaEsperada, limpieza, autenticacion, hallazgo }.
// "pasos" es el mismo lenguaje de pasos de siempre (ver motor.js ejecutarFlujo) — se guarda tal cual en una
// columna JSON, así que no hace falta traducir nada entre el motor y la base.
const db = require('./db');

function fila_a_flujo(f) {
  return {
    id: f.id, proyectoId: f.proyecto_id, slug: f.slug, nombre: f.nombre, grupo: f.grupo || null, descripcion: f.descripcion || '',
    pasos: typeof f.pasos === 'string' ? JSON.parse(f.pasos) : f.pasos,
    modificaDatos: !!f.modifica_datos, fallaEsperada: !!f.falla_esperada, limpieza: !!f.limpieza,
    autenticacion: f.autenticacion || null, hallazgo: f.hallazgo || null,
    creadoEn: f.creado_en, actualizadoEn: f.actualizado_en,
  };
}

function aSlug(texto) {
  return String(texto).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'flujo';
}

async function slugUnico(proyectoId, texto, idAIgnorar) {
  const base = aSlug(texto);
  let slug = base, n = 2;
  for (;;) {
    const filas = await db.query('SELECT id FROM flujos WHERE proyecto_id=? AND slug=?', [proyectoId, slug]);
    if (!filas.length || (idAIgnorar && filas[0].id === idAIgnorar)) return slug;
    slug = base + '-' + n++;
  }
}

// valida la forma de "pasos" sin ejecutar nada: cada paso necesita al menos una acción de texto
function validarPasos(pasos) {
  if (!Array.isArray(pasos) || !pasos.length) throw new Error('"pasos" debe ser una lista con al menos un paso');
  pasos.forEach((p, i) => {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('El paso ' + (i + 1) + ' debe ser un objeto');
    if (!p.accion || typeof p.accion !== 'string') throw new Error('El paso ' + (i + 1) + ' no tiene "accion"');
  });
}

// grupo = pantalla/área del flujo ("Clientes"); vacío = sin grupo
function limpiarGrupo(g) {
  const t = String(g || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  return t || null;
}

async function listar(proyectoId) {
  const filas = await db.query('SELECT * FROM flujos WHERE proyecto_id=? AND activo=1 ORDER BY COALESCE(grupo, \'~\'), nombre', [proyectoId]);
  return filas.map(fila_a_flujo);
}

async function obtener(proyectoId, id) {
  const filas = await db.query('SELECT * FROM flujos WHERE id=? AND proyecto_id=? AND activo=1', [id, proyectoId]);
  return filas[0] ? fila_a_flujo(filas[0]) : null;
}

async function crear(proyectoId, datos, usuarioId) {
  if (!datos.nombre || !datos.nombre.trim()) throw new Error('Falta el nombre del flujo');
  validarPasos(datos.pasos);
  const slug = await slugUnico(proyectoId, datos.nombre);
  const r = await db.query(
    `INSERT INTO flujos (proyecto_id, slug, nombre, grupo, descripcion, pasos, modifica_datos, falla_esperada, limpieza, autenticacion, hallazgo, creado_por, actualizado_por)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [proyectoId, slug, datos.nombre.trim(), limpiarGrupo(datos.grupo), datos.descripcion || null, JSON.stringify(datos.pasos),
      datos.modificaDatos !== false ? 1 : 0, datos.fallaEsperada ? 1 : 0, datos.limpieza ? 1 : 0,
      datos.autenticacion || null, datos.hallazgo || null, usuarioId || null, usuarioId || null]);
  return obtener(proyectoId, r.insertId);
}

async function actualizar(proyectoId, id, datos, usuarioId) {
  const actual = await obtener(proyectoId, id);
  if (!actual) throw new Error('Flujo no encontrado');
  if (datos.pasos !== undefined) validarPasos(datos.pasos);
  const nombre = datos.nombre !== undefined ? datos.nombre.trim() : actual.nombre;
  const slug = datos.nombre !== undefined ? await slugUnico(proyectoId, nombre, id) : actual.slug;
  await db.query(
    `UPDATE flujos SET slug=?, nombre=?, grupo=?, descripcion=?, pasos=?, modifica_datos=?, falla_esperada=?, limpieza=?, autenticacion=?, hallazgo=?, actualizado_por=?
     WHERE id=? AND proyecto_id=?`,
    [slug, nombre, datos.grupo !== undefined ? limpiarGrupo(datos.grupo) : actual.grupo,
      datos.descripcion !== undefined ? datos.descripcion : actual.descripcion,
      JSON.stringify(datos.pasos !== undefined ? datos.pasos : actual.pasos),
      datos.modificaDatos !== undefined ? (datos.modificaDatos ? 1 : 0) : (actual.modificaDatos ? 1 : 0),
      datos.fallaEsperada !== undefined ? (datos.fallaEsperada ? 1 : 0) : (actual.fallaEsperada ? 1 : 0),
      datos.limpieza !== undefined ? (datos.limpieza ? 1 : 0) : (actual.limpieza ? 1 : 0),
      datos.autenticacion !== undefined ? datos.autenticacion : actual.autenticacion,
      datos.hallazgo !== undefined ? datos.hallazgo : actual.hallazgo,
      usuarioId || null, id, proyectoId]);
  return obtener(proyectoId, id);
}

async function archivar(proyectoId, id) {
  await db.query('UPDATE flujos SET activo=0 WHERE id=? AND proyecto_id=?', [id, proyectoId]);
}

// copia flujos de OTRO proyecto (p.ej. la biblioteca "Plantillas · Pruebas comunes") a este: quedan como copias
// propias e independientes — no enlazadas al original — listas para ajustar sus selectores con la IA. Los ids
// que no existan o no pertenezcan a origenProyectoId se saltan en silencio (pudo haberlos borrado alguien más
// entre que el usuario los vio en pantalla y pulsó "copiar").
async function copiar(proyectoDestinoId, origenProyectoId, flujoIds, usuarioId) {
  const copiados = [];
  for (const id of flujoIds) {
    const f = await obtener(origenProyectoId, id);
    if (!f) continue;
    copiados.push(await crear(proyectoDestinoId, {
      nombre: f.nombre, grupo: f.grupo, descripcion: f.descripcion, pasos: f.pasos,
      modificaDatos: f.modificaDatos, fallaEsperada: f.fallaEsperada, limpieza: f.limpieza,
      autenticacion: f.autenticacion, hallazgo: f.hallazgo,
    }, usuarioId));
  }
  return copiados;
}

module.exports = { fila_a_flujo, aSlug, slugUnico, validarPasos, listar, obtener, crear, actualizar, archivar, copiar };
