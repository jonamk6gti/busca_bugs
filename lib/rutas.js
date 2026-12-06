// === rutas.js ===
// Endpoints Express. No define lógica de negocio propia: delega en motor.js (navegador), auditoria.js,
// almacen.js (JSON + capturas en disco) y en la base MariaDB (auth.js, proyectos.js, flujosDb.js) para
// usuarios, proyectos y flujos — ver DEPLOY.md, sección "Base de datos".
//
// Autenticación: casi todo pide sesión (auth.requiereLogin). Dos excepciones a propósito:
//   - POST /api/login: es la ruta que CREA la sesión, no puede exigirla.
//   - GET  /api/historial/:id: es el "link público" de un informe (botón "copiar link público" del panel).
//     Siempre fue así — cualquiera con el id podía leerlo sin login — y se mantiene igual.

const motor = require('./motor');
const almacen = require('./almacen');
const auditoria = require('./auditoria');
const db = require('./db');
const auth = require('./auth');
const proyectos = require('./proyectos');
const flujosDb = require('./flujosDb');
const generadorFlujos = require('./generadorFlujos');
const agente = require('./agente');
const progreso = require('./progreso');
const triajeIA = require('./triajeIA');
const { registrarEjecucion, ejecutarFlujoGuardado, estadoDeFlujos } = require('./ejecutor');
const programador = require('./programador');
const ejecucionesActivas = require('./ejecucionesActivas');

const LIMITE_LISTA = 50;

// aborta con 503 si la base no está lista (falló migrar()/semilla() al arrancar) en vez de crashear la ruta
function requiereDb(req, res, next) {
  if (!req.app.locals.dbListo) return res.status(503).json({ ok: false, error: 'La base de datos no está disponible ahora mismo. Reintentá en un momento.' });
  next();
}


// login OPCIONAL (análisis simple, auditoría, rastreo): si el usuario del formulario es el guardado en el proyecto y
// la contraseña viene vacía, se usa la guardada; con el usuario vacío no se loguea (a diferencia de flujos y generador)
async function credencialesOpcionales(body) {
  const { proyectoId, user, password } = body || {};
  if (!proyectoId) return { user, password };
  return proyectos.resolverCredenciales(await proyectos.obtener(proyectoId), body, false);
}

function registrarRutas(app) {
  // ============================================================
  // Autenticación (usuarios individuales, tabla "usuarios")
  // ============================================================
  app.post('/api/login', requiereDb, async (req, res) => {
    const { usuario, password } = req.body || {};
    if (!usuario || !password) return res.status(400).json({ ok: false, error: 'Faltan usuario y/o contraseña' });
    try {
      const r = await auth.login(usuario, password);
      if (!r) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
      auth.ponerCookie(res, auth.COOKIE, r.token, 14);
      res.json({ ok: true, usuario: r.usuario });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/logout', async (req, res) => {
    const token = auth.leerCookie(req, auth.COOKIE);
    try { await auth.cerrarSesion(token); } catch (e) { /* si la base falla, igual borramos la cookie del navegador */ }
    auth.ponerCookie(res, auth.COOKIE, '', null);
    res.json({ ok: true });
  });

  app.get('/api/yo', requiereDb, auth.requiereLogin, (req, res) => res.json({ ok: true, usuario: req.usuario }));

  app.put('/api/yo/password', requiereDb, auth.requiereLogin, async (req, res) => {
    const { actual, nueva } = req.body || {};
    try { await auth.cambiarMiPassword(req.usuario.id, req.tokenSesion, actual, nueva); res.json({ ok: true }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // ---- cuentas del panel: solo administradores ----
  app.get('/api/usuarios', requiereDb, auth.requiereLogin, auth.requiereAdmin, async (req, res) => {
    try { res.json(await auth.listarUsuarios()); } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  app.post('/api/usuarios', requiereDb, auth.requiereLogin, auth.requiereAdmin, async (req, res) => {
    try { res.json(await auth.altaUsuario(req.body || {})); } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.put('/api/usuarios/:id', requiereDb, auth.requiereLogin, auth.requiereAdmin, async (req, res) => {
    try { res.json(await auth.actualizarUsuario(req.params.id, req.body || {})); } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // ============================================================
  // Proyectos (aplicaciones a probar)
  // ============================================================
  // (proyectos.publico: la contraseña de prueba guardada NUNCA sale por la API, solo "tiene_login_password")
  // cada proyecto sale con su lista "usuarios" (sin contraseñas; ver proyectos.usuariosDe)
  app.get('/api/proyectos', requiereDb, auth.requiereLogin, async (req, res) => {
    try {
      const out = [];
      for (const p of await proyectos.listar()) out.push({ ...proyectos.publico(p), usuarios: await proyectos.usuariosDe(p.id) });
      res.json(out);
    } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  app.post('/api/proyectos', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(proyectos.publico(await proyectos.crear(req.body || {}, req.usuario.id))); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.get('/api/proyectos/:pid', requiereDb, auth.requiereLogin, async (req, res) => {
    const p = await proyectos.obtener(req.params.pid);
    if (!p) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado' });
    res.json({ ...proyectos.publico(p), usuarios: await proyectos.usuariosDe(p.id) });
  });

  app.put('/api/proyectos/:pid', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(proyectos.publico(await proyectos.actualizar(req.params.pid, req.body || {}))); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // elimina (archiva) un proyecto entero: deja de listarse y sus flujos dejan de poder editarse/ejecutarse.
  // El historial y los flujos ya guardados NO se borran de la base, igual que al archivar un flujo suelto.
  // Solo admin: borra de un golpe todo lo que haya en el proyecto (potencialmente muchos flujos).
  app.delete('/api/proyectos/:pid', requiereDb, auth.requiereLogin, auth.requiereAdmin, async (req, res) => {
    try {
      const p = await proyectos.obtener(req.params.pid);
      if (!p) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado' });
      await proyectos.archivar(req.params.pid);
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // usuarios de prueba del proyecto (varios por proyecto). Devuelven la lista completa, sin contraseñas.
  // POST crea; PUT /:uid edita (password vacía conserva la guardada); DELETE /:uid lo borra;
  // PUT /:uid/predeterminado lo marca como el que usa una ejecución si no se elige ninguno.
  app.post('/api/proyectos/:pid/usuarios', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await proyectos.guardarUsuario(req.params.pid, null, req.body || {})); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.put('/api/proyectos/:pid/usuarios/:uid', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await proyectos.guardarUsuario(req.params.pid, +req.params.uid, req.body || {})); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.put('/api/proyectos/:pid/usuarios/:uid/predeterminado', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await proyectos.guardarUsuario(req.params.pid, +req.params.uid, { porDefecto: true })); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.delete('/api/proyectos/:pid/usuarios/:uid', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await proyectos.borrarUsuario(req.params.pid, +req.params.uid)); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // compatibilidad: { usuario, password } sobre el usuario predeterminado (ver proyectos.guardarLogin)
  app.put('/api/proyectos/:pid/login', requiereDb, auth.requiereLogin, async (req, res) => {
    const { usuario, password } = req.body || {};
    try { res.json(proyectos.publico(await proyectos.guardarLogin(req.params.pid, usuario, password))); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // ============================================================
  // Flujos QA de un proyecto (editables desde el panel)
  // ============================================================
  app.get('/api/proyectos/:pid/flujos', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await flujosDb.listar(req.params.pid)); } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  app.post('/api/proyectos/:pid/flujos', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await flujosDb.crear(req.params.pid, req.body || {}, req.usuario.id)); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // copia flujos de OTRO proyecto (p.ej. "Plantillas · Pruebas comunes") a este: quedan como copias propias e
  // independientes, listas para ajustar sus selectores con la IA en vez de escribirlas de cero
  app.post('/api/proyectos/:pid/flujos/importar', requiereDb, auth.requiereLogin, async (req, res) => {
    try {
      const { origenProyectoId, flujoIds } = req.body || {};
      if (!origenProyectoId || !Array.isArray(flujoIds) || !flujoIds.length) {
        return res.status(400).json({ ok: false, error: 'Elegí un proyecto de origen y al menos un flujo para copiar' });
      }
      const copiados = await flujosDb.copiar(req.params.pid, origenProyectoId, flujoIds, req.usuario.id);
      res.json({ ok: true, copiados });
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  // --- generar un flujo con IA a partir de una descripción: analiza la pantalla real y devuelve el JSON SIN guardarlo
  //     (el panel lo carga en el editor para revisarlo; se guarda con el POST de arriba, como cualquier flujo) ---
  app.get('/api/ia/estado', requiereDb, auth.requiereLogin, (req, res) => {
    res.json({ configurada: generadorFlujos.iaConfigurada(), modelo: generadorFlujos.IA_MODELO || null });
  });

  app.post('/api/proyectos/:pid/flujos/generar', requiereDb, auth.requiereLogin, async (req, res) => {
    const { descripcion, ruta, loginUrl } = req.body || {};
    if (!descripcion || !String(descripcion).trim()) return res.status(400).json({ ok: false, error: 'Contá qué tiene que probar el flujo' });
    try {
      const proyecto = await proyectos.obtener(req.params.pid);
      if (!proyecto) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado' });
      const { user, password } = await proyectos.resolverCredenciales(proyecto, req.body, true);
      if ((loginUrl || proyecto.login_url) && !(user && password)) {
        return res.status(400).json({ ok: false, error: 'Para analizar la pantalla hay que entrar a la app: elegí un usuario de prueba del proyecto o completá usuario y contraseña.' });
      }
      // 2 flujos que ya funcionan en este proyecto, como ejemplo de estilo/selectores para la IA
      const ejemplos = (await flujosDb.listar(req.params.pid)).filter(f => !f.fallaEsperada && f.pasos.length >= 4)
        .sort((a, b) => a.pasos.length - b.pasos.length).slice(0, 2);
      res.json(await generadorFlujos.generar({
        proyecto, descripcion: String(descripcion).trim(), ruta: ruta ? String(ruta).trim() : '',
        credenciales: { loginUrl, user, password }, ejemplos,
      }));
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.get('/api/proyectos/:pid/flujos/:fid', requiereDb, auth.requiereLogin, async (req, res) => {
    const f = await flujosDb.obtener(req.params.pid, req.params.fid);
    if (!f) return res.status(404).json({ ok: false, error: 'Flujo no encontrado' });
    res.json(f);
  });

  app.put('/api/proyectos/:pid/flujos/:fid', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await flujosDb.actualizar(req.params.pid, req.params.fid, req.body || {}, req.usuario.id)); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.delete('/api/proyectos/:pid/flujos/:fid', requiereDb, auth.requiereLogin, async (req, res) => {
    try { await flujosDb.archivar(req.params.pid, req.params.fid); res.json({ ok: true }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // --- ejecutar un flujo QA completo ---
  app.post('/api/proyectos/:pid/flujos/:fid/ejecutar', requiereDb, auth.requiereLogin, async (req, res) => {
    const proyectoId = req.params.pid;
    const { loginUrl, runId } = req.body || {};
    const log = [];
    const proyecto = await proyectos.obtener(proyectoId);
    if (!proyecto) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado', log });
    let user, password;
    try { ({ user, password } = await proyectos.resolverCredenciales(proyecto, req.body, true)); }
    catch (e) { return res.status(400).json({ ok: false, error: e.message, log }); }
    const flujo = await flujosDb.obtener(proyectoId, req.params.fid);
    if (!flujo) return res.status(404).json({ ok: false, error: 'Flujo no encontrado', log });
    const urlLogin = loginUrl || proyecto.login_url;
    if (!urlLogin || !user || !password) {
      return res.status(400).json({ ok: false, error: 'Los flujos QA requieren login (URL de login, usuario y contraseña)', log });
    }
    try {
      res.json(await ejecutarFlujoGuardado({ proyecto, flujo, cred: { loginUrl: urlLogin, user, password }, usuarioId: req.usuario.id, runId }));
    } catch (e) {
      if (ejecucionesActivas.estaCancelado(runId)) res.json({ ok: false, cancelado: true, error: 'Cancelado por el usuario', log });
      else res.json({ ok: false, error: e.message, log });
    }
  });

  // cancela una ejecución en curso (análisis simple, rastreo, auditoría o flujo guardado): el cliente genera
  // el "runId" al lanzarla y lo manda en el body; esta ruta cierra el navegador de esa ejecución si todavía
  // sigue activa. cancelado:false = ya había terminado (o el id no existe) — no es un error.
  app.post('/api/ejecuciones/:runId/cancelar', auth.requiereLogin, async (req, res) => {
    const cancelado = await ejecucionesActivas.cancelar(req.params.runId);
    res.json({ ok: true, cancelado });
  });

  // --- corregir con IA un flujo que falló: usa su última ejecución (o la indicada) y devuelve la propuesta SIN guardarla ---
  app.post('/api/proyectos/:pid/flujos/:fid/corregir', requiereDb, auth.requiereLogin, async (req, res) => {
    try {
      const proyecto = await proyectos.obtener(req.params.pid);
      if (!proyecto) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado' });
      const flujo = await flujosDb.obtener(req.params.pid, req.params.fid);
      if (!flujo) return res.status(404).json({ ok: false, error: 'Flujo no encontrado' });
      const instrucciones = (req.body || {}).instrucciones;
      const instruccionesTexto = instrucciones ? String(instrucciones).trim() : '';

      // "ejecucion" es opcional cuando hay instrucciones: así se puede pedir un ajuste preventivo (p.ej. "esta
      // pantalla tarda, esperá 3s más") sin necesidad de que el flujo haya fallado antes.
      let ejecucionId = req.body && req.body.ejecucionId;
      let ejecucion = null;
      if (!ejecucionId) {
        const ultima = (await db.query("SELECT id FROM ejecuciones WHERE flujo_id=? AND tipo='flujo' ORDER BY creado_en DESC, id DESC LIMIT 1", [flujo.id]))[0];
        if (ultima) ejecucionId = ultima.id;
      }
      if (ejecucionId) {
        ejecucion = almacen.obtener(ejecucionId);
        if (!ejecucion || ejecucion.flujoId !== flujo.id) return res.status(404).json({ ok: false, error: 'No se encontró esa ejecución de este flujo' });
      }
      if (!ejecucion && !instruccionesTexto) {
        return res.status(400).json({ ok: false, error: 'Este flujo todavía no se ejecutó: ejecutalo primero para ver dónde falla, o escribí instrucciones para ajustarlo de todas formas.' });
      }
      if (ejecucion && ejecucion.resumen && ejecucion.resumen.completo && !instruccionesTexto) {
        return res.status(400).json({ ok: false, error: 'La última ejecución de este flujo PASÓ: no hay nada que corregir. Si querés ajustarlo igual (p.ej. tiempos de espera), escribí instrucciones.' });
      }
      const cred = await proyectos.resolverCredenciales(proyecto, req.body, true);
      res.json(await generadorFlujos.corregir({
        proyecto, flujo, ejecucion, credenciales: { loginUrl: (req.body || {}).loginUrl, ...cred },
        instrucciones: instruccionesTexto,
      }));
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // --- ejecución programada y avisos (ver programador.js) ---
  app.get('/api/proyectos/:pid/programacion', requiereDb, auth.requiereLogin, async (req, res) => {
    const p = await proyectos.obtener(req.params.pid);
    if (!p) return res.status(404).json({ ok: false, error: 'Proyecto no encontrado' });
    res.json(programador.configDe(p));
  });

  app.put('/api/proyectos/:pid/programacion', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await programador.guardarConfig(req.params.pid, req.body || {})); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // lanza YA la misma corrida que la programada (en segundo plano: puede tardar muchos minutos) y avisa siempre
  app.post('/api/proyectos/:pid/programacion/ejecutar', requiereDb, auth.requiereLogin, async (req, res) => {
    if (programador.corriendo.has(Number(req.params.pid))) return res.status(409).json({ ok: false, error: 'Ya hay una ejecución de este proyecto en curso' });
    programador.ejecutarProyecto(req.params.pid, { origen: 'manual', forzarAviso: true }).catch(e => console.warn('[programador] ' + e.message));
    res.json({ ok: true });
  });

  app.post('/api/proyectos/:pid/programacion/probar-aviso', requiereDb, auth.requiereLogin, async (req, res) => {
    const p = await proyectos.obtener(req.params.pid);
    const webhook = (req.body && req.body.webhook) || (p && p.aviso_webhook);
    if (!webhook) return res.status(400).json({ ok: false, error: 'Escribí primero la URL del webhook' });
    try {
      await programador.enviarAviso(webhook, 'ALC Inspector · ' + (p ? p.nombre : '') + ' — mensaje de prueba: los avisos de fallos llegarán a este canal.');
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ ok: false, error: 'No se pudo enviar: ' + e.message }); }
  });

  // --- tablero: cada flujo activo del proyecto con el resultado de su última ejecución (todo en una consulta) ---
  app.get('/api/proyectos/:pid/estado', requiereDb, auth.requiereLogin, async (req, res) => {
    try { res.json(await estadoDeFlujos(req.params.pid)); } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  // ============================================================
  // Análisis simple, rastreo profundo y auditoría (no dependen de un catálogo de flujos)
  // ============================================================
  app.post('/api/analizar', requiereDb, auth.requiereLogin, async (req, res) => {
    const { url, loginUrl, proyectoId, runId } = req.body || {};
    const log = [];
    if (!url) return res.status(400).json({ ok: false, error: 'Falta la URL a analizar', log });

    let browser;
    try {
      const { user, password } = await credencialesOpcionales(req.body);
      browser = await motor.lanzarNavegador();
      ejecucionesActivas.registrar(runId, browser);
      const page = await browser.newPage();
      motor.adjuntarManejoDialogos(page, log);
      if (loginUrl && user && password) await motor.intentarLogin(page, loginUrl, user, password, log);

      await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
      const { titulo, inputs, buttons, forms, links } = await motor.extraerDatosPagina(page);
      const screenshot = (await page.screenshot({ fullPage: false })).toString('base64');

      const resultado = {
        ok: true, tipo: 'simple', timestamp: new Date().toISOString(),
        urlSolicitada: url, log, titulo, urlFinal: page.url(), inputs, forms, buttons, links, screenshot,
      };
      await registrarEjecucion(resultado, { proyectoId, usuarioId: req.usuario.id });
      res.json(resultado);
    } catch (e) {
      if (ejecucionesActivas.estaCancelado(runId)) res.json({ ok: false, cancelado: true, error: 'Cancelado por el usuario', log });
      else res.json({ ok: false, error: e.message, log });
    } finally {
      ejecucionesActivas.liberar(runId);
      if (browser) await browser.close();
    }
  });

  app.post('/api/auditar', requiereDb, auth.requiereLogin, async (req, res) => {
    const { url, loginUrl, proyectoId, runId } = req.body || {};
    const log = [];
    if (!url) return res.status(400).json({ ok: false, error: 'Falta la URL a auditar', log });
    try { new URL(url); } catch (e) { return res.status(400).json({ ok: false, error: 'URL inválida: ' + e.message, log }); }

    let browser;
    try {
      const { user, password } = await credencialesOpcionales(req.body);
      browser = await motor.lanzarNavegador();
      ejecucionesActivas.registrar(runId, browser);
      const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
      motor.adjuntarManejoDialogos(page, log);
      if (loginUrl && user && password) await motor.intentarLogin(page, loginUrl, user, password, log);

      const informe = await auditoria.auditar(page, url, log);
      const screenshot = (await page.screenshot({ fullPage: false })).toString('base64');
      const resultado = { ok: true, tipo: 'auditoria', timestamp: new Date().toISOString(), urlSolicitada: url, log, ...informe, screenshot };
      await registrarEjecucion(resultado, { proyectoId, usuarioId: req.usuario.id });
      res.json(resultado);
    } catch (e) {
      if (ejecucionesActivas.estaCancelado(runId)) res.json({ ok: false, cancelado: true, error: 'Cancelado por el usuario', log });
      else res.json({ ok: false, error: e.message, log });
    } finally {
      ejecucionesActivas.liberar(runId);
      if (browser) await browser.close();
    }
  });

  app.post('/api/rastrear', requiereDb, auth.requiereLogin, async (req, res) => {
    const {
      url, loginUrl, proyectoId, runId,
      profundidad = 1, maxPaginas = 8, restringirRuta = true,
    } = req.body || {};
    const log = [];
    if (!url) return res.status(400).json({ ok: false, error: 'Falta la URL inicial', log });

    const prof = Math.max(0, Math.min(3, Number(profundidad) || 0));
    const maxPag = Math.max(1, Math.min(20, Number(maxPaginas) || 8));

    let baseOrigin, basePrefijo;
    try {
      const u = new URL(url);
      baseOrigin = u.origin;
      const seg = u.pathname.split('/').filter(Boolean)[0];
      basePrefijo = seg ? '/' + seg : '/';
    } catch (e) {
      return res.status(400).json({ ok: false, error: 'URL inválida: ' + e.message, log });
    }

    let browser;
    try {
      const { user, password } = await credencialesOpcionales(req.body);
      browser = await motor.lanzarNavegador();
      ejecucionesActivas.registrar(runId, browser);
      const context = await browser.newContext();

      if (loginUrl && user && password) {
        const loginPage = await context.newPage();
        await motor.intentarLogin(loginPage, loginUrl, user, password, log);
        await loginPage.close();
      }

      const visitadas = new Set();
      const cola = [{ href: url, profundidad: 0 }];
      const paginas = [];
      const linksVistos = new Set();

      while (cola.length && paginas.length < maxPag) {
        const actual = cola.shift();
        const claveVisita = actual.href.replace(/#.*$/, '');
        if (visitadas.has(claveVisita)) continue;
        visitadas.add(claveVisita);

        const page = await context.newPage();
        const erroresConsola = [];
        const erroresJs = [];
        const requestsFallidos = [];
        const responsesError = [];

        page.on('console', msg => { if (msg.type() === 'error') erroresConsola.push(msg.text()); });
        page.on('pageerror', err => erroresJs.push(String(err)));
        page.on('requestfailed', req2 => {
          const f = req2.failure();
          requestsFallidos.push({ url: req2.url(), error: f ? f.errorText : 'desconocido' });
        });
        page.on('response', resp => { if (resp.status() >= 400) responsesError.push({ url: resp.url(), status: resp.status() }); });

        let entrada = { url: actual.href, profundidad: actual.profundidad };
        try {
          await page.goto(actual.href, { waitUntil: 'networkidle', timeout: 20000 });
          const { titulo, inputs, buttons, forms, links } = await motor.extraerDatosPagina(page);
          const modales = await motor.detectarModales(page);

          let screenshot = null;
          try {
            screenshot = (await page.screenshot({ fullPage: false })).toString('base64');
          } catch (e) { /* noop */ }

          links.forEach(l => linksVistos.add(l.href));

          entrada = {
            ...entrada,
            ok: true,
            urlFinal: page.url(),
            titulo, inputs, forms, buttons, links, modales,
            erroresConsola, erroresJs, requestsFallidos, responsesError,
            screenshot,
          };

          if (actual.profundidad < prof) {
            for (const l of links) {
              const clave = l.href.replace(/#.*$/, '');
              if (visitadas.has(clave)) continue;
              if (!motor.alcanceValido(l.href, baseOrigin, basePrefijo, restringirRuta)) continue;
              cola.push({ href: l.href, profundidad: actual.profundidad + 1 });
            }
          }
        } catch (e) {
          entrada = { ...entrada, ok: false, error: e.message, erroresConsola, erroresJs, requestsFallidos, responsesError };
        } finally {
          await page.close();
        }

        paginas.push(entrada);
      }

      // chequeo de links rotos: una sola pasada, deduplicada, sin renderizar página completa
      const linksChequeados = [];
      const listaLinks = Array.from(linksVistos).slice(0, 80);
      if (listaLinks.length) {
        const checkPage = await context.newPage();
        for (const href of listaLinks) {
          try {
            const resp = await checkPage.request.get(href, { timeout: 8000 });
            linksChequeados.push({ href, estado: resp.status(), ok: resp.status() < 400 });
          } catch (e) {
            linksChequeados.push({ href, estado: 'sin respuesta', ok: false });
          }
        }
        await checkPage.close();
      }

      const resumen = {
        paginasVisitadas: paginas.length,
        totalErroresConsola: paginas.reduce((a, p) => a + (p.erroresConsola ? p.erroresConsola.length : 0), 0),
        totalErroresJs: paginas.reduce((a, p) => a + (p.erroresJs ? p.erroresJs.length : 0), 0),
        totalRequestsFallidos: paginas.reduce((a, p) => a + (p.requestsFallidos ? p.requestsFallidos.length : 0), 0),
        totalResponsesError: paginas.reduce((a, p) => a + (p.responsesError ? p.responsesError.length : 0), 0),
        totalModales: paginas.reduce((a, p) => a + (p.modales ? p.modales.length : 0), 0),
        linksChequeados: linksChequeados.length,
        linksRotos: linksChequeados.filter(l => !l.ok).length,
      };

      const resultado = {
        ok: true, tipo: 'profundo', timestamp: new Date().toISOString(), urlSolicitada: url, log,
        urlFinal: paginas[0] ? paginas[0].urlFinal : url, titulo: paginas[0] ? paginas[0].titulo : '',
        resumen, paginas, linksChequeados,
      };
      await registrarEjecucion(resultado, { proyectoId, usuarioId: req.usuario.id });
      res.json(resultado);
    } catch (e) {
      if (ejecucionesActivas.estaCancelado(runId)) res.json({ ok: false, cancelado: true, error: 'Cancelado por el usuario', log });
      else res.json({ ok: false, error: e.message, log });
    } finally {
      ejecucionesActivas.liberar(runId);
      if (browser) await browser.close();
    }
  });

  // ============================================================
  // Agente de seguridad: login + rastreo + auditoría de cada página + consolidación (+ IA opcional)
  // ============================================================
  app.post('/api/agente', requiereDb, auth.requiereLogin, async (req, res) => {
    const { url, loginUrl, proyectoId, runId, profundidad, maxPaginas, restringirRuta, usarIA, selectoresLogin, ejercitarApi, sondearRutas, probarEscritura, contacto, minIntervaloMs, cabeceraBugBounty, hackerOneUser } = req.body || {};
    const log = [];
    if (!url) return res.status(400).json({ ok: false, error: 'Falta la URL inicial', log });
    try { new URL(url); } catch (e) { return res.status(400).json({ ok: false, error: 'URL inválida: ' + e.message, log }); }

    let browser;
    try {
      const { user, password } = await credencialesOpcionales(req.body);
      browser = await motor.lanzarNavegador();
      ejecucionesActivas.registrar(runId, browser);

      const triaje = (usarIA !== false && triajeIA.iaConfigurada()) ? triajeIA.priorizar : null;
      progreso.iniciar(runId, log); // publica el log en vivo para GET /api/agente/progreso/:runId
      const resultado = await agente.ejecutar({
        browser, url, loginUrl, user, password, selectoresLogin,
        opciones: { profundidad, maxPaginas, restringirRuta, ejercitarApi, sondearRutas, probarEscritura, contacto, minIntervaloMs, cabeceraBugBounty, hackerOneUser },
        log, triaje, onProgreso: (p) => progreso.fijarPaso(runId, p),
      });
      resultado.urlSolicitada = url;
      await registrarEjecucion(resultado, { proyectoId, usuarioId: req.usuario.id });
      res.json(resultado);
    } catch (e) {
      if (ejecucionesActivas.estaCancelado(runId)) res.json({ ok: false, cancelado: true, error: 'Cancelado por el usuario', log });
      else res.json({ ok: false, error: e.message, log });
    } finally {
      progreso.terminar(runId);
      ejecucionesActivas.liberar(runId);
      if (browser) await browser.close();
    }
  });

  // Progreso EN VIVO de una corrida del agente (lo que está haciendo ahora mismo): el cliente
  // manda el mismo runId del POST y sondea este endpoint cada segundo mientras analiza.
  app.get('/api/agente/progreso/:runId', requiereDb, auth.requiereLogin, (req, res) => {
    const p = progreso.leer(req.params.runId);
    res.json(p ? { ok: true, ...p } : { ok: true, log: [], paso: null, terminado: false });
  });

  // ============================================================
  // Historial: lista rápida desde MariaDB (indexada) + detalle completo desde disco (ver almacen.js)
  // ============================================================
  app.get('/api/historial', requiereDb, auth.requiereLogin, async (req, res) => {
    const limite = Math.max(1, Math.min(500, Number(req.query.limite) || LIMITE_LISTA));
    const condiciones = [];
    const params = [];
    if (req.query.proyecto) { condiciones.push('e.proyecto_id = ?'); params.push(req.query.proyecto); }
    const donde = condiciones.length ? 'WHERE ' + condiciones.join(' AND ') : '';
    params.push(limite);
    try {
      const filas = await db.query(
        `SELECT e.id, e.tipo, e.url_solicitada, e.titulo, e.ok, e.completo, e.pasos_ok, e.pasos_total,
                e.hallazgos_total, e.hallazgos_altos, e.creado_en, e.flujo_id, e.proyecto_id
         FROM ejecuciones e ${donde} ORDER BY e.creado_en DESC, e.id DESC LIMIT ?`, params);
      res.json(filas.map(h => ({
        id: h.id, timestamp: h.creado_en, tipo: h.tipo, urlSolicitada: h.url_solicitada, titulo: h.titulo,
        flujoId: h.flujo_id, flujoNombre: h.tipo === 'flujo' ? h.titulo : undefined, proyectoId: h.proyecto_id,
        pasosOk: h.pasos_ok, totalPasos: h.pasos_total, completo: !!h.completo,
        hallazgos: h.hallazgos_total, altos: h.hallazgos_altos,
      })));
    } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  // link público de un informe: sin login (ver nota al principio del archivo)
  app.get('/api/historial/:id', (req, res) => {
    const item = almacen.obtener(req.params.id);
    if (!item) return res.status(404).json({ ok: false, error: 'No encontrado' });
    res.json(item);
  });
}

module.exports = registrarRutas;
