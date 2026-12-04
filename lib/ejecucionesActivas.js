// === ejecucionesActivas.js ===
// Registro EN MEMORIA (no persiste, no hace falta: solo vive mientras corre el proceso) de los navegadores
// Playwright de las ejecuciones en curso, para poder cancelarlas desde otra petición HTTP.
//
// El "runId" lo genera el cliente (frontend) antes de lanzar la ejecución y lo manda junto con la petición;
// es opcional: si no viene, la ejecución sigue funcionando igual, solo que no se puede cancelar.
//
// Cancelar = cerrar el browser mientras una llamada de Playwright está en curso (un click, un goto…): esa
// llamada rechaza enseguida con un error. "cancelados" sirve para que la ruta que lanzó la ejecución pueda
// distinguir "se cerró porque lo cancelaron" de un error real de Playwright y devolver un mensaje claro.
const activos = new Map();    // runId -> browser
const cancelados = new Set(); // runId que pidieron cancelar

function registrar(runId, browser) {
  if (runId) activos.set(runId, browser);
}

function liberar(runId) {
  if (!runId) return;
  activos.delete(runId);
  cancelados.delete(runId);
}

async function cancelar(runId) {
  const browser = activos.get(runId);
  if (!browser) return false; // ya había terminado, o el id no existe: no es un error
  cancelados.add(runId);
  try { await browser.close(); } catch (e) { /* ya se estaba cerrando */ }
  return true;
}

function estaCancelado(runId) {
  return runId ? cancelados.has(runId) : false;
}

module.exports = { registrar, liberar, cancelar, estaCancelado };
