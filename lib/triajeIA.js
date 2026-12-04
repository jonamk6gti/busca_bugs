// === triajeIA.js ===
// Capa de IA del agente: recibe los hallazgos consolidados y pide al modelo (el mismo Qwen local
// que usa generadorFlujos.js, vía la API compatible con OpenAI) que los PRIORICE, explique el
// impacto real y sugiera el siguiente paso de comprobación para cada uno. Devuelve JSON.
//
// Usa las mismas variables de entorno que generadorFlujos: IA_URL, IA_MODELO, IA_API_KEY, IA_TIMEOUT_MS.
// Si la IA no está configurada, iaConfigurada() devuelve false y el agente simplemente no la usa.

const { extraerJson } = require('./generadorFlujos');

const IA_URL = (() => {
  const u = (process.env.IA_URL || '').trim().replace(/\/+$/, '');
  return u && !/\/chat\/completions$/.test(u) ? u + '/chat/completions' : u;
})();
const IA_MODELO = process.env.IA_MODELO || '';
const IA_API_KEY = process.env.IA_API_KEY || '';
const IA_TIMEOUT_MS = Number(process.env.IA_TIMEOUT_MS) || 300000;

const iaConfigurada = () => !!IA_URL;

async function llamar(mensajes) {
  if (!IA_URL) throw new Error('IA no configurada (IA_URL)');
  const cuerpo = {
    model: IA_MODELO || undefined, messages: mensajes, temperature: 0.2, max_tokens: 8192,
    response_format: { type: 'json_object' }, chat_template_kwargs: { enable_thinking: false },
  };
  const enviar = async (body) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), IA_TIMEOUT_MS);
    try {
      return await fetch(IA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(IA_API_KEY ? { Authorization: 'Bearer ' + IA_API_KEY } : {}) },
        body: JSON.stringify(body), signal: ctrl.signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('la IA no respondió en ' + Math.round(IA_TIMEOUT_MS / 1000) + ' s');
      throw new Error('no se pudo conectar con la IA: ' + (e.cause ? e.cause.message : e.message));
    } finally { clearTimeout(t); }
  };
  let r = await enviar(cuerpo);
  if (r.status === 400) { const { response_format, chat_template_kwargs, ...minimo } = cuerpo; r = await enviar(minimo); }
  const texto = await r.text();
  if (!r.ok) throw new Error('la IA respondió ' + r.status + ': ' + texto.slice(0, 300));
  const datos = JSON.parse(texto);
  const contenido = datos.choices && datos.choices[0] && datos.choices[0].message && datos.choices[0].message.content;
  if (!contenido) throw new Error('la IA devolvió una respuesta vacía');
  return contenido;
}

const SISTEMA = [
  'Sos un analista de seguridad web. Te paso una lista de hallazgos detectados automáticamente en una aplicación.',
  'Tu trabajo es TRIARLOS: ordenarlos por riesgo real, explicar el impacto en una frase clara, y decir el siguiente',
  'paso concreto para CONFIRMAR cada uno (sin explotarlo). No inventes hallazgos nuevos ni des por hecho que existen',
  'vulnerabilidades no listadas. Muchos son "candidatos" que hay que verificar a mano.',
  'Respondé SOLO con un objeto JSON con esta forma exacta:',
  '{"resumenEjecutivo": "2-3 frases para un responsable no técnico",',
  ' "prioridad": [{"titulo": "...", "severidad": "alta|media|baja", "impacto": "...", "siguientePaso": "..."}]}',
  'Ordená "prioridad" de mayor a menor riesgo. Escribí en español.',
].join(' ');

function construirMensajes(hallazgos, contexto) {
  const lista = hallazgos.slice(0, 40).map((f, i) =>
    (i + 1) + '. [' + f.severidad + '] ' + f.titulo + ' — ' + (f.detalle || '').slice(0, 300)
  ).join('\n');
  const usuario = 'Aplicación auditada: ' + (contexto.url || '(desconocida)') + '\n'
    + 'Resumen: ' + JSON.stringify(contexto.resumen || {}) + '\n\n'
    + 'Hallazgos:\n' + lista;
  return [{ role: 'system', content: SISTEMA }, { role: 'user', content: usuario }];
}

// --- entrada que usa el agente (se le pasa como "triaje") ---
async function priorizar(hallazgos, contexto = {}) {
  const contenido = await llamar(construirMensajes(hallazgos, contexto));
  const datos = extraerJson(contenido);
  if (!datos || typeof datos !== 'object') throw new Error('la IA no devolvió un JSON válido');
  return {
    resumenEjecutivo: typeof datos.resumenEjecutivo === 'string' ? datos.resumenEjecutivo : '',
    prioridad: Array.isArray(datos.prioridad) ? datos.prioridad.slice(0, 40).map(p => ({
      titulo: String(p.titulo || ''),
      severidad: ['alta', 'media', 'baja'].includes(p.severidad) ? p.severidad : 'media',
      impacto: String(p.impacto || ''),
      siguientePaso: String(p.siguientePaso || ''),
    })) : [],
  };
}

module.exports = { priorizar, iaConfigurada, construirMensajes };
