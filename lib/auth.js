// === auth.js ===
// Cuentas de usuario del panel: cada persona entra con su propio usuario/contraseña (tabla "usuarios").
// Es independiente de PANEL_USER/PANEL_PASS de server.js (esa sigue siendo una capa extra opcional a nivel
// de red, con HTTP Basic; esta es la identidad "de verdad" dentro de la app — queda registrado quién hizo qué).
// Sesión = una fila en "sesiones" (con vencimiento) + una cookie httpOnly con el token, sin más dependencias.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const COOKIE = 'qa_sesion';
const DURACION_DIAS = 14;

function leerCookie(req, nombre) {
  const cab = req.headers.cookie || '';
  const partes = cab.split(/;\s*/);
  const p = partes.find(x => x.startsWith(nombre + '='));
  return p ? decodeURIComponent(p.slice(nombre.length + 1)) : null;
}

function ponerCookie(res, nombre, valor, diasMax) {
  const partes = [nombre + '=' + encodeURIComponent(valor), 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  partes.push('Max-Age=' + (diasMax != null ? diasMax * 86400 : 0));
  res.append('Set-Cookie', partes.join('; '));
}

async function crearUsuario(usuario, nombre, password, rol) {
  const hash = await bcrypt.hash(password, 10);
  await db.query('INSERT INTO usuarios (usuario, nombre, password_hash, rol) VALUES (?,?,?,?)', [usuario, nombre, hash, rol || 'editor']);
}

async function login(usuario, password) {
  const filas = await db.query('SELECT * FROM usuarios WHERE usuario=? AND activo=1', [usuario]);
  const u = filas[0];
  if (!u) return null;
  const ok = await bcrypt.compare(password, u.password_hash);
  if (!ok) return null;
  const token = crypto.randomBytes(32).toString('hex');
  const expira = new Date(Date.now() + DURACION_DIAS * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  await db.query('INSERT INTO sesiones (token, usuario_id, expira_en) VALUES (?,?,?)', [token, u.id, expira]);
  await db.query('UPDATE usuarios SET ultimo_login=NOW() WHERE id=?', [u.id]);
  return { token, usuario: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol } };
}

async function usuarioDeSesion(token) {
  if (!token) return null;
  const filas = await db.query(
    `SELECT u.id, u.usuario, u.nombre, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token=? AND s.expira_en > NOW() AND u.activo=1`, [token]);
  return filas[0] || null;
}

async function cerrarSesion(token) {
  if (token) await db.query('DELETE FROM sesiones WHERE token=?', [token]);
}

// middleware: exige sesión válida y deja req.usuario listo para el resto de la ruta
function requiereLogin(req, res, next) {
  const token = leerCookie(req, COOKIE);
  usuarioDeSesion(token)
    .then(u => {
      if (!u) return res.status(401).json({ ok: false, error: 'Sesión no válida. Iniciá sesión de nuevo.' });
      req.usuario = u;
      req.tokenSesion = token;
      next();
    })
    .catch(next);
}

// ---- administración de cuentas del panel (pantalla "Usuarios del panel", solo rol admin) ----

const ROLES = ['admin', 'editor'];

function requiereAdmin(req, res, next) {
  if (!req.usuario || req.usuario.rol !== 'admin') return res.status(403).json({ ok: false, error: 'Solo un administrador puede gestionar usuarios.' });
  next();
}

function validarPassword(p) {
  if (!p || String(p).length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
}

async function listarUsuarios() {
  return db.query('SELECT id, usuario, nombre, rol, activo, creado_en, ultimo_login FROM usuarios ORDER BY activo DESC, nombre');
}

async function altaUsuario({ usuario, nombre, password, rol }) {
  const u = String(usuario || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,60}$/.test(u)) throw new Error('El usuario debe tener 3-60 caracteres: letras, números, punto, guion o guion bajo');
  if (!String(nombre || '').trim()) throw new Error('Falta el nombre');
  validarPassword(password);
  if (rol && !ROLES.includes(rol)) throw new Error('Rol no válido');
  if ((await db.query('SELECT id FROM usuarios WHERE usuario=?', [u])).length) throw new Error('Ya existe un usuario "' + u + '"');
  await crearUsuario(u, String(nombre).trim().slice(0, 120), password, rol || 'editor');
  return (await db.query('SELECT id, usuario, nombre, rol, activo FROM usuarios WHERE usuario=?', [u]))[0];
}

// cambios de un admin sobre OTRA cuenta (o la propia): nombre, rol, activo y, opcionalmente, una contraseña nueva.
// Desactivar o bajar de rol cierra sus sesiones abiertas. Nunca deja el panel sin ningún admin activo.
async function actualizarUsuario(id, { nombre, rol, activo, password }) {
  const actual = (await db.query('SELECT * FROM usuarios WHERE id=?', [id]))[0];
  if (!actual) throw new Error('Usuario no encontrado');
  if (rol !== undefined && !ROLES.includes(rol)) throw new Error('Rol no válido');
  const nuevoRol = rol !== undefined ? rol : actual.rol;
  const nuevoActivo = activo !== undefined ? (activo ? 1 : 0) : actual.activo;
  if (actual.rol === 'admin' && (nuevoRol !== 'admin' || !nuevoActivo)) {
    const otros = await db.query("SELECT COUNT(*) AS n FROM usuarios WHERE rol='admin' AND activo=1 AND id<>?", [id]);
    if (!otros[0].n) throw new Error('No se puede: es el único administrador activo');
  }
  if (password) validarPassword(password);
  await db.query('UPDATE usuarios SET nombre=?, rol=?, activo=? WHERE id=?',
    [nombre !== undefined && String(nombre).trim() ? String(nombre).trim().slice(0, 120) : actual.nombre, nuevoRol, nuevoActivo, id]);
  if (password) await db.query('UPDATE usuarios SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 10), id]);
  if (!nuevoActivo || nuevoRol !== actual.rol || password) await db.query('DELETE FROM sesiones WHERE usuario_id=?', [id]);
  return (await db.query('SELECT id, usuario, nombre, rol, activo FROM usuarios WHERE id=?', [id]))[0];
}

// cada persona cambia SU contraseña (pide la actual); cierra sus otras sesiones y conserva la actual
async function cambiarMiPassword(usuarioId, tokenActual, actualPass, nueva) {
  const u = (await db.query('SELECT password_hash FROM usuarios WHERE id=?', [usuarioId]))[0];
  if (!u || !(await bcrypt.compare(String(actualPass || ''), u.password_hash))) throw new Error('La contraseña actual no es correcta');
  validarPassword(nueva);
  await db.query('UPDATE usuarios SET password_hash=? WHERE id=?', [await bcrypt.hash(nueva, 10), usuarioId]);
  await db.query('DELETE FROM sesiones WHERE usuario_id=? AND token<>?', [usuarioId, tokenActual || '']);
}

module.exports = {
  COOKIE, leerCookie, ponerCookie, crearUsuario, login, usuarioDeSesion, cerrarSesion, requiereLogin,
  requiereAdmin, listarUsuarios, altaUsuario, actualizarUsuario, cambiarMiPassword,
};
