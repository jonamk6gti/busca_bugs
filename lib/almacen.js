// === almacen.js ===
// Guarda las ejecuciones (análisis, rastreos y flujos QA) en disco para que sobrevivan a los reinicios.
//
//   data/ejecuciones/<id>.json         resultado completo, SIN las capturas (liviano)
//   data/ejecuciones/<id>/paso-3.png   cada captura como PNG aparte (también captura.png y pagina-N.png)
//
// Al leer una ejecución se vuelven a incrustar las capturas en base64, así que el panel y los informes
// públicos (/informe/:id) siguen funcionando igual que antes.
// Variables de entorno: DATA_DIR (carpeta base) y MAX_EJECUCIONES (0 = sin límite, por defecto).

const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'ejecuciones');
const MAX_EJECUCIONES = Number(process.env.MAX_EJECUCIONES) || 0;
const PREFIJO = 'archivo:';

// objetos del resultado que llevan una captura, con el nombre de archivo que le toca a cada uno
function conCapturas(res) {
  const items = [];
  if (res.screenshot !== undefined) items.push([res, 'captura']);
  (res.pasos || []).forEach((p, i) => items.push([p, 'paso-' + (p.numero || i + 1)]));
  (res.paginas || []).forEach((p, i) => items.push([p, 'pagina-' + (i + 1)]));
  return items;
}

function idsGuardados() {
  try {
    return fs.readdirSync(DIR).filter(f => /^\d+\.json$/.test(f)).map(f => parseInt(f, 10)).sort((a, b) => b - a);
  } catch (e) {
    return [];
  }
}

function siguienteId() {
  const ids = idsGuardados();
  return ids.length ? ids[0] + 1 : 1;
}

// el id más alto ya usado en disco (0 si no hay ninguno). server.js lo usa para que el AUTO_INCREMENT de la
// tabla "ejecuciones" en MariaDB arranque por encima de esto — si no, la primera ejecución nueva pediría el
// id 1 a la base y PISARÍA el archivo 1.json que ya existía desde antes de tener base de datos.
function maximoId() {
  const ids = idsGuardados();
  return ids.length ? ids[0] : 0;
}

// guardar nunca debe romper una ejecución: si falla el disco solo se avisa por consola
function guardar(res) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const limpio = { ...res };
    if (res.pasos) limpio.pasos = res.pasos.map(p => ({ ...p }));
    if (res.paginas) limpio.paginas = res.paginas.map(p => ({ ...p }));

    const carpeta = path.join(DIR, String(res.id));
    for (const [obj, nombre] of conCapturas(limpio)) {
      if (typeof obj.screenshot === 'string' && obj.screenshot && !obj.screenshot.startsWith(PREFIJO)) {
        fs.mkdirSync(carpeta, { recursive: true });
        fs.writeFileSync(path.join(carpeta, nombre + '.png'), Buffer.from(obj.screenshot, 'base64'));
        obj.screenshot = PREFIJO + nombre + '.png';
      }
    }
    fs.writeFileSync(path.join(DIR, res.id + '.json'), JSON.stringify(limpio));
    podar();
  } catch (e) {
    console.warn('[almacen] no se pudo guardar la ejecución ' + (res && res.id) + ': ' + e.message);
  }
}

function podar() {
  if (!MAX_EJECUCIONES) return;
  for (const id of idsGuardados().slice(MAX_EJECUCIONES)) {
    try {
      fs.rmSync(path.join(DIR, id + '.json'), { force: true });
      fs.rmSync(path.join(DIR, String(id)), { recursive: true, force: true });
    } catch (e) { /* noop */ }
  }
}

function leerJson(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIR, id + '.json'), 'utf8'));
  } catch (e) {
    return null;
  }
}

// ejecución completa, con las capturas incrustadas otra vez en base64
function obtener(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const res = leerJson(id);
  if (!res) return null;
  for (const [obj] of conCapturas(res)) {
    if (typeof obj.screenshot === 'string' && obj.screenshot.startsWith(PREFIJO)) {
      try {
        obj.screenshot = fs.readFileSync(path.join(DIR, String(id), obj.screenshot.slice(PREFIJO.length))).toString('base64');
      } catch (e) {
        obj.screenshot = null;
      }
    }
  }
  return res;
}

// las últimas "limite" ejecuciones, más recientes primero, SIN capturas (para el listado del panel)
function listar(limite) {
  return idsGuardados().slice(0, limite).map(leerJson).filter(Boolean);
}

module.exports = { guardar, obtener, listar, siguienteId, maximoId, DIR };
