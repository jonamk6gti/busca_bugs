// === agente.js ===
// "Agente de seguridad": en un solo barrido se loguea, RASTREA la app, AUDITA cada página
// (auditoria.js, que ya incluye las reglas de seguridadExtra) y CONSOLIDA todos los hallazgos
// en un único informe con conteo por severidad y área. Opcionalmente pasa los hallazgos por la
// capa de IA (triajeIA.js) para priorizarlos y sugerir el siguiente paso.
//
// No toca la base de datos ni el ciclo de vida del navegador: eso lo maneja la ruta /api/agente
// (igual que auditoria.auditar recibe una page y la ruta abre/cierra el navegador).

const auditoria = require('./auditoria');
const motor = require('./motor');

// recoge hasta maxPag URLs dentro del alcance, partiendo de la inicial (rastreo en anchura)
async function recolectarUrls(context, urlInicial, { profundidad, maxPag, restringirRuta }, log) {
  let baseOrigin, basePrefijo;
  try {
    const u = new URL(urlInicial);
    baseOrigin = u.origin;
    const seg = u.pathname.split('/').filter(Boolean)[0];
    basePrefijo = seg ? '/' + seg : '/';
  } catch (e) { return [urlInicial]; }

  const visitadas = new Set();
  const cola = [{ href: urlInicial, prof: 0 }];
  const encontradas = [];

  while (cola.length && encontradas.length < maxPag) {
    const actual = cola.shift();
    const clave = actual.href.replace(/#.*$/, '');
    if (visitadas.has(clave)) continue;
    visitadas.add(clave);
    encontradas.push(actual.href);

    if (actual.prof >= profundidad) continue;
    const page = await context.newPage();
    try {
      await page.goto(actual.href, { waitUntil: 'networkidle', timeout: 20000 });
      const { links } = await motor.extraerDatosPagina(page);
      for (const l of links) {
        const c = l.href.replace(/#.*$/, '');
        if (visitadas.has(c)) continue;
        if (!motor.alcanceValido(l.href, baseOrigin, basePrefijo, restringirRuta)) continue;
        cola.push({ href: l.href, prof: actual.prof + 1 });
      }
    } catch (e) {
      log.push('Agente: no se pudo leer ' + actual.href + ' (' + e.message + ')');
    } finally {
      await page.close();
    }
  }
  return encontradas;
}

// audita cada URL y junta los hallazgos, marcando en qué página salió cada uno
async function auditarPaginas(context, urls, log, onProgreso) {
  const paginas = [];
  const todos = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (onProgreso) onProgreso({ i: i + 1, total: urls.length, url });
    const page = await context.newPage({ viewport: { width: 1366, height: 800 } });
    motor.adjuntarManejoDialogos(page, log);
    try {
      const informe = await auditoria.auditar(page, url, log);
      paginas.push({ url, ok: true, titulo: informe.titulo, resumen: informe.resumen });
      for (const hz of informe.hallazgos) todos.push({ ...hz, pagina: url });
    } catch (e) {
      paginas.push({ url, ok: false, error: e.message });
      log.push('Agente: falló la auditoría de ' + url + ' (' + e.message + ')');
    } finally {
      await page.close();
    }
  }
  return { paginas, hallazgos: todos };
}

function consolidar(hallazgos) {
  // dedup por título + detalle + página
  const vistos = new Set();
  const unicos = [];
  for (const f of hallazgos) {
    const clave = f.titulo + '|' + f.detalle + '|' + (f.pagina || '');
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    unicos.push(f);
  }
  const orden = { alta: 0, media: 1, baja: 2 };
  unicos.sort((a, b) => (orden[a.severidad] - orden[b.severidad]));
  const cuenta = (campo, valor) => unicos.filter(x => x[campo] === valor).length;
  const resumen = {
    total: unicos.length,
    alta: cuenta('severidad', 'alta'), media: cuenta('severidad', 'media'), baja: cuenta('severidad', 'baja'),
    porArea: {
      seguridad: cuenta('area', 'seguridad'), accesibilidad: cuenta('area', 'accesibilidad'),
      rendimiento: cuenta('area', 'rendimiento'), calidad: cuenta('area', 'calidad'),
    },
  };
  return { hallazgos: unicos, resumen };
}

// --- entrada principal; la ruta pasa un navegador ya lanzado por motor.lanzarNavegador() ---
async function ejecutar({ browser, url, loginUrl, user, password, selectoresLogin, opciones = {}, log = [], onProgreso, triaje }) {
  const profundidad = Math.max(0, Math.min(3, Number(opciones.profundidad) || 1));
  const maxPag = Math.max(1, Math.min(20, Number(opciones.maxPaginas) || 8));
  const restringirRuta = opciones.restringirRuta !== false;

  const context = await browser.newContext();
  if (loginUrl && user && password) {
    const loginPage = await context.newPage();
    await motor.intentarLogin(loginPage, loginUrl, user, password, log, selectoresLogin);
    await loginPage.close();
  }

  log.push('Agente: recolectando URLs (profundidad ' + profundidad + ', máx ' + maxPag + ')…');
  const urls = await recolectarUrls(context, url, { profundidad, maxPag, restringirRuta }, log);
  log.push('Agente: ' + urls.length + ' página(s) a auditar.');

  const { paginas, hallazgos } = await auditarPaginas(context, urls, log, onProgreso);
  const { hallazgos: consolidados, resumen } = consolidar(hallazgos);
  await context.close();

  let analisisIA = null;
  if (triaje && consolidados.length) {
    try { analisisIA = await triaje(consolidados, { url, resumen }); }
    catch (e) { log.push('Agente: la IA no pudo priorizar (' + e.message + ')'); }
  }

  return {
    ok: true, tipo: 'agente', timestamp: new Date().toISOString(),
    urlSolicitada: url, titulo: 'Agente de seguridad — ' + url,
    log, resumen, hallazgos: consolidados, paginas, analisisIA,
  };
}

module.exports = { ejecutar, recolectarUrls, auditarPaginas, consolidar };
