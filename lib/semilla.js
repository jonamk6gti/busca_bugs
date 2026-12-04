// === semilla.js ===
// Se corre solo (server.js la llama al arrancar, después de migrar()) y es idempotente: no duplica nada si
// ya existe. Crea el primer usuario admin y, la primera vez que la base está vacía de proyectos, migra el
// catálogo fijo de lib/flujos.js (los 26 flujos de la casa de cambio) a un proyecto "ALCWARE · Remesas" en
// la base — a partir de ahí ese catálogo en código queda solo de referencia/histórico: los flujos se editan
// desde el panel y viven en la tabla "flujos".
const db = require('./db');
const auth = require('./auth');
const proyectos = require('./proyectos');
const flujosDb = require('./flujosDb');
const CATALOGO_FIJO = require('./flujos');

async function asegurarAdmin() {
  const usuario = process.env.ADMIN_USER || 'admin';
  const existe = await db.query('SELECT id FROM usuarios WHERE usuario=?', [usuario]);
  if (existe.length) return;
  const password = process.env.ADMIN_PASS || 'cambiar123';
  await auth.crearUsuario(usuario, 'Administrador', password, 'admin');
  console.log('[semilla] usuario "' + usuario + '" creado' +
    (process.env.ADMIN_PASS ? '' : ' con la contraseña por defecto "cambiar123" — CAMBIALA (definí ADMIN_PASS y volvé a crear el usuario, o cambiala desde el panel)'));
}

async function migrarCatalogoFijo() {
  const yaHayProyectos = (await db.query('SELECT id FROM proyectos LIMIT 1')).length > 0;
  if (yaHayProyectos) return;

  const admin = (await db.query('SELECT id FROM usuarios WHERE usuario=?', [process.env.ADMIN_USER || 'admin']))[0];
  const p = await proyectos.crear({
    nombre: 'ALCWARE · Remesas',
    urlBase: 'https://dev.alicesolutions.net/remesas/',
    loginUrl: 'https://dev.alicesolutions.net/remesas/',
    descripcion: 'Casa de cambio (dev). Migrado automáticamente desde lib/flujos.js al activar la base de datos.',
    // antes era una constante global en motor.js (IFRAME_CONTENIDO) que aplicaba a CUALQUIER proyecto; ahora es
    // un dato de este proyecto puntual — "Cambios"/gestion-transacciones envuelve todo su contenido en este iframe
    iframeContenido: 'cm__dynamic-iframe',
  }, admin ? admin.id : null);

  let n = 0;
  for (const [, f] of Object.entries(CATALOGO_FIJO)) {
    await flujosDb.crear(p.id, {
      nombre: f.nombre, descripcion: f.descripcion, pasos: f.pasos,
      modificaDatos: f.modificaDatos, fallaEsperada: !!f.fallaEsperada,
      autenticacion: f.autenticacion || null, hallazgo: f.hallazgo || null,
    }, admin ? admin.id : null);
    n++;
  }
  console.log('[semilla] proyecto "' + p.nombre + '" creado con ' + n + ' flujos migrados desde lib/flujos.js');
}

// arregla el proyecto ALCWARE · Remesas si ya existía de una base migrada ANTES de que iframe_contenido
// existiera como campo (ej. esta misma base de pruebas, migrada en una sesión anterior a la 002): sin esto,
// las pantallas envueltas en iframe (como "Cambios") dejarían de encontrar sus elementos, porque ya no hay
// una constante global de respaldo (ver motor.js objetivoPorDefecto) — es idempotente, no hace nada si ya está seteado
async function repararProyectoAlcware() {
  const filas = await db.query('SELECT id, iframe_contenido FROM proyectos WHERE slug=?', ['alcware-remesas']);
  const p = filas[0];
  if (p && !p.iframe_contenido) {
    await proyectos.actualizar(p.id, { iframeContenido: 'cm__dynamic-iframe' });
    console.log('[semilla] proyecto "ALCWARE · Remesas" ya existía sin iframe_contenido — se completó con "cm__dynamic-iframe"');
  }
}

// Los flujos de la Parte A del plan de pruebas (sesión, doble clic, búsqueda, paginación, exportar) prueban
// PATRONES genéricos de QA, no algo propio de la casa de cambio — a diferencia de los otros 19 (alta de
// cliente, vender, anular…), que sí son del negocio de ALCWARE. Por eso viven separados, en un proyecto
// "global" de plantillas: al crear un proyecto nuevo, se puede copiar uno de acá y ajustar sus selectores a
// esa app, en vez de escribirlo desde cero. OJO: los pasos de estos 7 siguen con selectores de ALCWARE (de
// donde se migraron) — no corren tal cual contra otra app sin editarlos primero.
const NOMBRE_PROYECTO_COMUN = 'Plantillas · Pruebas comunes';
const NOMBRES_FLUJOS_COMUNES = [
  'A1 · Sesión: login real y persistencia',
  'A3 · Doble clic en Guardar (cliente)',
  'A3 · Doble clic en Anular (transacción)',
  'A4 · Sesión expirada a mitad de un formulario',
  'A6 · Búsqueda en el listado de clientes',
  'A6 · Paginación del listado de clientes',
  'A7 · Exportar el listado de clientes (CSV y Excel)',
];

// idempotente: crea el proyecto de plantillas si no existe, y mueve ahí (con su historial) cualquiera de los
// 7 flujos comunes que haya quedado en otro proyecto (por ejemplo, los 26 que migrarCatalogoFijo puso todos
// juntos bajo ALCWARE en una sesión anterior a este reordenamiento)
async function reorganizarComunes() {
  let comunes = (await db.query('SELECT id FROM proyectos WHERE nombre=? AND activo=1', [NOMBRE_PROYECTO_COMUN]))[0];
  if (!comunes) {
    const admin = (await db.query('SELECT id FROM usuarios WHERE usuario=?', [process.env.ADMIN_USER || 'admin']))[0];
    comunes = await proyectos.crear({
      nombre: NOMBRE_PROYECTO_COMUN,
      urlBase: 'https://ejemplo.com/',
      descripcion: 'No es una app real: es una biblioteca de PATRONES de prueba que sirven para cualquier proyecto ' +
        '(sesión, doble clic, búsqueda, paginación, exportar). Los selectores de sus pasos vienen de ALCWARE — para ' +
        'usarlos en otro proyecto, copiá el flujo a ese proyecto y ajustá los selectores a su HTML real.',
    }, admin ? admin.id : null);
    console.log('[semilla] proyecto "' + NOMBRE_PROYECTO_COMUN + '" creado');
  }

  // solo se mueven flujos desde el proyecto ALCWARE original, nunca las copias que los usuarios hicieron en sus
  // proyectos; y la biblioteca queda con un único flujo por nombre (los duplicados se archivan, no se borran,
  // para que su historial siga referenciándolos)
  const origen = (await db.query('SELECT id FROM proyectos WHERE slug=?', ['alcware-remesas']))[0];
  for (const nombre of NOMBRES_FLUJOS_COMUNES) {
    const enBiblioteca = await db.query('SELECT id FROM flujos WHERE nombre=? AND proyecto_id=? AND activo=1 ORDER BY id', [nombre, comunes.id]);
    for (const dup of enBiblioteca.slice(1)) {
      await db.query('UPDATE flujos SET activo=0 WHERE id=?', [dup.id]);
      console.log('[semilla] duplicado de "' + nombre + '" archivado en "' + NOMBRE_PROYECTO_COMUN + '"');
    }
    if (enBiblioteca.length || !origen) continue;
    const f = (await db.query('SELECT id, slug FROM flujos WHERE nombre=? AND proyecto_id=? AND activo=1 ORDER BY id LIMIT 1', [nombre, origen.id]))[0];
    if (!f) continue;
    let slug = f.slug, n = 2;
    while ((await db.query('SELECT id FROM flujos WHERE proyecto_id=? AND slug=? AND id<>?', [comunes.id, slug, f.id])).length) slug = f.slug + '-' + n++;
    await db.query('UPDATE flujos SET proyecto_id=?, slug=? WHERE id=?', [comunes.id, slug, f.id]);
    // el historial ya guardado de este flujo se mueve con él, para que el tablero/historial de cada
    // proyecto quede consistente con dónde vive el flujo ahora
    await db.query('UPDATE ejecuciones SET proyecto_id=? WHERE flujo_id=?', [comunes.id, f.id]);
    console.log('[semilla] flujo "' + nombre + '" movido a "' + NOMBRE_PROYECTO_COMUN + '"');
  }
}

async function ejecutar() {
  await asegurarAdmin();
  await migrarCatalogoFijo();
  await repararProyectoAlcware();
  await reorganizarComunes();
}

module.exports = { ejecutar };
