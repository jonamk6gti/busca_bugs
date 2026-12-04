// === importarHistorial.js ===
// Utilidad de un solo uso: indexa en MariaDB las ejecuciones que ya estaban guardadas en disco (data/ejecuciones/)
// ANTES de que existiera la base — o sea, las que el servidor viejo guardó cuando el historial vivía solo en JSON.
// Sin esto, GET /api/historial (que ahora lee de la tabla "ejecuciones") no las lista, aunque los archivos y sus
// capturas sigan intactos en disco y se puedan seguir abriendo por su link directo /informe/<id>.
//
// Se corre a mano, una vez, después de actualizar un servidor que ya tenía historial: `node lib/importarHistorial.js`
// Es seguro correrlo más de una vez: salta los ids que ya están en la tabla.
const db = require('./db');
const almacen = require('./almacen');

async function importar() {
  const yaEnTabla = new Set((await db.query('SELECT id FROM ejecuciones')).map(r => r.id));
  const remesas = (await db.query('SELECT id FROM proyectos WHERE slug=?', ['alcware-remesas']))[0];
  const todos = almacen.listar(100000); // sin capturas: liviano aunque haya miles

  let importados = 0, saltados = 0;
  for (const h of todos) {
    if (yaEnTabla.has(h.id)) { saltados++; continue; }
    let flujoId = null;
    if (h.tipo === 'flujo' && h.flujoNombre && remesas) {
      const f = (await db.query('SELECT id FROM flujos WHERE proyecto_id=? AND nombre=?', [remesas.id, h.flujoNombre]))[0];
      if (f) flujoId = f.id;
    }
    const r = h.resumen || {};
    await db.query(
      `INSERT INTO ejecuciones (id, proyecto_id, flujo_id, usuario_id, tipo, url_solicitada, titulo, ok, completo, pasos_ok, pasos_total, hallazgos_total, hallazgos_altos, creado_en)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [h.id, remesas ? remesas.id : null, flujoId, null, h.tipo || 'simple',
        h.urlSolicitada || null, (h.titulo || h.flujoNombre || '').slice(0, 300) || null,
        h.ok ? 1 : 0, r.completo != null ? (r.completo ? 1 : 0) : null,
        r.pasosOk != null ? r.pasosOk : null, r.totalPasos != null ? r.totalPasos : null,
        r.total != null ? r.total : null, r.alta != null ? r.alta : null,
        (h.timestamp || new Date().toISOString()).replace('T', ' ').slice(0, 19)]);
    importados++;
  }
  console.log('[importarHistorial] ' + importados + ' ejecución(es) importada(s), ' + saltados + ' ya estaban.');
  if (!remesas) console.log('[importarHistorial] aviso: no se encontró el proyecto "alcware-remesas" — las ejecuciones quedaron sin proyecto asignado.');
}

if (require.main === module) {
  importar().then(() => process.exit(0)).catch(e => { console.error('[importarHistorial] FALLÓ:', e.message); process.exit(1); });
}

module.exports = { importar };
