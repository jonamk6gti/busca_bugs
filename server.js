// === server.js ===
// Punto de entrada. Levanta Express, conecta MariaDB, sirve la vista estática (vista/) y registra los
// endpoints de lib/rutas.js. La lógica real está repartida así:
//   lib/db.js      -> conexión a MariaDB y migraciones (lib/migraciones/*.sql)
//   lib/auth.js    -> cuentas de usuario y sesiones (login individual, tabla "usuarios")
//   lib/semilla.js -> crea el primer usuario admin y migra lib/flujos.js a la base la primera vez
//   lib/proyectos.js, lib/flujosDb.js -> proyectos (apps a probar) y sus flujos, editables desde el panel
//   lib/motor.js   -> cómo maneja el navegador (login, clicks, frames, diagnóstico de fallas)
//   lib/flujos.js  -> catálogo FIJO original; ya no se usa en runtime, solo como semilla (ver lib/semilla.js)
//   lib/rutas.js   -> los endpoints /api/... que exponen todo lo anterior por HTTP
//   vista/         -> el panel web (HTML/CSS/JS), sin lógica de negocio

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const registrarRutas = require('./lib/rutas');
const db = require('./lib/db');
const semilla = require('./lib/semilla');
const almacen = require('./lib/almacen');
const programador = require('./lib/programador');

const app = express();

// comprobación de salud para Docker / monitores: va ANTES de la contraseña a propósito (no expone nada)
app.get('/salud', (req, res) => res.json({ ok: true }));

// Contraseña opcional para todo el panel y la API (HTTP Basic). Sin ella, cualquiera con acceso a la URL puede lanzar
// análisis y leer los informes: definir PANEL_USER y PANEL_PASS al desplegar en un servidor.
const PANEL_USER = process.env.PANEL_USER || '';
const PANEL_PASS = process.env.PANEL_PASS || '';
const iguales = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb); // comparación de tiempo constante
};
if (PANEL_USER && PANEL_PASS) {
  app.use((req, res, next) => {
    const cab = req.headers.authorization || '';
    if (cab.startsWith('Basic ')) {
      const [u, ...resto] = Buffer.from(cab.slice(6), 'base64').toString('utf8').split(':');
      if (iguales(u, PANEL_USER) && iguales(resto.join(':'), PANEL_PASS)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="alc-inspector", charset="UTF-8"');
    res.status(401).send('Se necesita usuario y contraseña');
  });
}

app.use(express.json());

// CSS/JS del panel servidos como archivos estáticos (antes eran strings template dentro del .js)
app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-cache'); next(); });
app.use(express.static(path.join(__dirname, 'vista')));

registrarRutas(app);

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'vista', 'nuevo.html')));

// página de solo lectura para compartir un informe puntual sin exponer el formulario de análisis
app.get('/informe/:id', (req, res) => res.sendFile(path.join(__dirname, 'vista', 'informe.html')));

// sin el binario de Chromium todos los endpoints fallan con "Executable doesn't exist";
// avisamos al arrancar en vez de dejar que el error aparezca recién en el primer análisis
function avisarSiFaltaChromium() {
  try {
    const { chromium } = require('playwright');
    if (!fs.existsSync(chromium.executablePath())) {
      console.warn('\n[!] Falta el navegador Chromium de Playwright: los análisis van a fallar.');
      console.warn('    Instalalo con:  npx playwright install chromium\n');
    }
  } catch (e) { /* plataforma sin ruta conocida: no bloquear el arranque */ }
}

// Conexión a MariaDB: migra el esquema y siembra el primer usuario/proyecto ANTES de aceptar tráfico en las
// rutas que dependen de la base (requiereDb en rutas.js responde 503 mientras app.locals.dbListo es false,
// así que el servidor arranca igual y /salud funciona aunque la base tarde o falle).
// evita que la primera ejecución nueva reciba un id que ya existe en disco de ANTES de tener base de datos
// (ver almacen.maximoId) — sin esto, esa ejecución pisaría un informe viejo con el mismo número
async function sincronizarContadorEjecuciones() {
  const maxDisco = almacen.maximoId();
  if (!maxDisco) return;
  const filas = await db.query('SELECT COALESCE(MAX(id),0) AS m FROM ejecuciones');
  if (maxDisco > filas[0].m) {
    await db.query('ALTER TABLE ejecuciones AUTO_INCREMENT = ?', [maxDisco + 1]);
    console.log('[db] siguiente id de "ejecuciones" ajustado a ' + (maxDisco + 1) + ' (había ' + maxDisco + ' informe(s) en disco de antes de tener base de datos)');
  }
}

async function conectarBaseDeDatos() {
  try {
    await db.probar();
    await db.migrar();
    await semilla.ejecutar();
    await sincronizarContadorEjecuciones();
    app.locals.dbListo = true;
    console.log('[db] conectada (' + (process.env.DB_HOST || '127.0.0.1') + ':' + (process.env.DB_PORT || 3306) + '/' + (process.env.DB_NAME || 'qa_inspector') + ')');
  } catch (e) {
    app.locals.dbListo = false;
    console.error('[db] no se pudo conectar/migrar: ' + e.message);
    console.error('    Revisá DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME. Reintentando en 10s...');
    setTimeout(conectarBaseDeDatos, 10000);
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Inspector corriendo en puerto ' + PORT);
  if (!(PANEL_USER && PANEL_PASS)) console.warn('[!] El panel NO tiene contraseña de red (PANEL_USER/PANEL_PASS). El login individual (usuarios en la base) sigue siendo obligatorio para usar la API.');
  avisarSiFaltaChromium();
  conectarBaseDeDatos();
  programador.iniciar(app); // ejecuciones programadas por proyecto (espera sola a que la base esté lista)
});
