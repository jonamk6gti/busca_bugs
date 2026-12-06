// === progreso.js ===
// Progreso EN VIVO de las corridas del agente, indexado por runId. En memoria (una sola instancia
// de servidor). Guarda la REFERENCIA al array de "log" que el agente va rellenando, así el endpoint
// de progreso lo lee al vuelo sin tener que streamear nada. Es solo para mostrar "qué está haciendo":
// no cambia el resultado final, que sigue viajando entero en la respuesta del POST /api/agente.

const corridas = new Map();

function iniciar(runId, log) {
  if (!runId) return;
  corridas.set(runId, { log: log || [], paso: null, terminado: false, ts: Date.now() });
}

function fijarPaso(runId, paso) {
  const c = corridas.get(runId);
  if (c) c.paso = paso;
}

function terminar(runId) {
  const c = corridas.get(runId);
  if (!c) return;
  c.terminado = true;
  c.ts = Date.now();
  // se conserva un rato para que el último sondeo del cliente vea "terminado", luego se limpia.
  setTimeout(() => corridas.delete(runId), 30000);
}

function leer(runId) {
  const c = corridas.get(runId);
  if (!c) return null;
  return { log: c.log.slice(-60), paso: c.paso, terminado: c.terminado };
}

module.exports = { iniciar, fijarPaso, terminar, leer };
