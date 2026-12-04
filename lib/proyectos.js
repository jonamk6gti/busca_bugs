// === proyectos.js ===
// CRUD de proyectos (aplicaciones que se prueban). Cada proyecto tiene su URL base, su URL de login y su
// propio catálogo de flujos (ver flujosDb.js).
const db = require('./db');
const cifrado = require('./cifrado');

function aSlug(texto) {
  return String(texto).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proyecto';
}

async function slugUnico(texto) {
  const base = aSlug(texto);
  let slug = base, n = 2;
  while ((await db.query('SELECT id FROM proyectos WHERE slug=?', [slug])).length) slug = base + '-' + n++;
  return slug;
}

async function listar() {
  return db.query('SELECT * FROM proyectos WHERE activo=1 ORDER BY nombre');
}

async function obtener(id) {
  const filas = await db.query('SELECT * FROM proyectos WHERE id=? AND activo=1', [id]);
  return filas[0] || null;
}

// selectoresLogin: {usuario:[...], password:[...], submit:[...]}, todas las claves opcionales y cada una una
// lista de selectores CSS no vacía si está presente — ver motor.js resolverSelectoresLogin
function validarSelectoresLogin(s) {
  if (s == null) return null;
  if (typeof s !== 'object' || Array.isArray(s)) throw new Error('"selectoresLogin" debe ser un objeto con usuario/password/submit');
  for (const clave of ['usuario', 'password', 'submit']) {
    if (s[clave] === undefined) continue;
    if (!Array.isArray(s[clave]) || !s[clave].length || !s[clave].every(x => typeof x === 'string' && x.trim())) {
      throw new Error('"selectoresLogin.' + clave + '" debe ser una lista de selectores (texto) no vacía');
    }
  }
  return s;
}

async function crear({ nombre, urlBase, loginUrl, descripcion, iframeContenido, selectoresLogin }, usuarioId) {
  if (!nombre || !nombre.trim()) throw new Error('Falta el nombre del proyecto');
  if (!urlBase || !urlBase.trim()) throw new Error('Falta la URL base del proyecto');
  try { new URL(urlBase); } catch (e) { throw new Error('La URL base no es válida: ' + e.message); }
  if (loginUrl) { try { new URL(loginUrl); } catch (e) { throw new Error('La URL de login no es válida: ' + e.message); } }
  const sl = validarSelectoresLogin(selectoresLogin);
  const slug = await slugUnico(nombre);
  const r = await db.query(
    'INSERT INTO proyectos (slug, nombre, url_base, login_url, descripcion, iframe_contenido, selectores_login, creado_por) VALUES (?,?,?,?,?,?,?,?)',
    [slug, nombre.trim(), urlBase.trim(), loginUrl ? loginUrl.trim() : null, descripcion || null,
      iframeContenido ? iframeContenido.trim() : null, sl ? JSON.stringify(sl) : null, usuarioId || null]);
  return obtener(r.insertId);
}

async function actualizar(id, { nombre, urlBase, loginUrl, descripcion, iframeContenido, selectoresLogin }) {
  const p = await obtener(id);
  if (!p) throw new Error('Proyecto no encontrado');
  if (urlBase) { try { new URL(urlBase); } catch (e) { throw new Error('La URL base no es válida: ' + e.message); } }
  if (loginUrl) { try { new URL(loginUrl); } catch (e) { throw new Error('La URL de login no es válida: ' + e.message); } }
  // ¡OJO! mysql2 devuelve las columnas JSON ya parseadas como objeto JS (p.selectores_login es un objeto, no
  // texto) — si ese objeto se reenvía tal cual como parámetro, mysql2 lo trata como el shorthand de un SET y
  // NO produce JSON válido (la base lo rechaza por el CHECK de la columna). Por eso acá SIEMPRE se hace
  // JSON.stringify sobre el valor final, sea el nuevo o el que ya había.
  const slFinal = selectoresLogin !== undefined ? validarSelectoresLogin(selectoresLogin) : p.selectores_login;
  await db.query(
    'UPDATE proyectos SET nombre=?, url_base=?, login_url=?, descripcion=?, iframe_contenido=?, selectores_login=? WHERE id=?',
    [nombre ? nombre.trim() : p.nombre, urlBase ? urlBase.trim() : p.url_base,
      loginUrl !== undefined ? (loginUrl ? loginUrl.trim() : null) : p.login_url,
      descripcion !== undefined ? descripcion : p.descripcion,
      iframeContenido !== undefined ? (iframeContenido ? iframeContenido.trim() : null) : p.iframe_contenido,
      slFinal ? JSON.stringify(slFinal) : null, id]);
  return obtener(id);
}

async function archivar(id) {
  await db.query('UPDATE proyectos SET activo=0 WHERE id=?', [id]);
}

// --- usuarios de prueba del proyecto (los de la app que se prueba; varios por proyecto, tabla proyecto_usuarios) ---

// lo que sale por la API: el proyecto SIN las columnas viejas de login (los usuarios van aparte, sin contraseñas)
function publico(p) {
  if (!p) return p;
  const { login_password_cifrada, login_usuario, ...resto } = p;
  return resto;
}

// lista de usuarios de prueba de un proyecto: nunca incluye la contraseña, solo si hay una guardada
async function usuariosDe(pid) {
  const filas = await db.query(
    'SELECT id, etiqueta, usuario, por_defecto, password_cifrada IS NOT NULL AS tiene_password FROM proyecto_usuarios WHERE proyecto_id=? ORDER BY por_defecto DESC, etiqueta, id', [pid]);
  return filas.map(f => ({ id: f.id, etiqueta: f.etiqueta, usuario: f.usuario, porDefecto: !!f.por_defecto, tienePassword: !!f.tiene_password }));
}

async function usuarioDe(pid, uid) {
  return (await db.query('SELECT * FROM proyecto_usuarios WHERE proyecto_id=? AND id=?', [pid, uid]))[0] || null;
}

async function predeterminadoDe(pid) {
  return (await db.query('SELECT * FROM proyecto_usuarios WHERE proyecto_id=? ORDER BY por_defecto DESC, id LIMIT 1', [pid]))[0] || null;
}

// crea o edita un usuario de prueba. uid null = nuevo. password undefined o '' en una edición = conservar la guardada
async function guardarUsuario(pid, uid, { etiqueta, usuario, password, porDefecto } = {}) {
  const p = await obtener(pid);
  if (!p) throw new Error('Proyecto no encontrado');
  const u = (usuario || '').trim().slice(0, 150);
  if (!u) throw new Error('Falta el usuario de prueba');
  const et = (etiqueta || '').trim().slice(0, 80) || u;
  const repetido = await db.query('SELECT id FROM proyecto_usuarios WHERE proyecto_id=? AND usuario=? AND id<>?', [pid, u, uid || 0]);
  if (repetido.length) throw new Error('Ya hay un usuario "' + u + '" en este proyecto');
  let id = uid;
  if (uid) {
    const actual = await usuarioDe(pid, uid);
    if (!actual) throw new Error('Ese usuario de prueba no existe en este proyecto');
    const cifrada = password ? cifrado.cifrar(password) : actual.password_cifrada;
    await db.query('UPDATE proyecto_usuarios SET etiqueta=?, usuario=?, password_cifrada=? WHERE id=?', [et, u, cifrada, uid]);
  } else {
    const hayAlguno = (await db.query('SELECT id FROM proyecto_usuarios WHERE proyecto_id=? LIMIT 1', [pid])).length > 0;
    const r = await db.query('INSERT INTO proyecto_usuarios (proyecto_id, etiqueta, usuario, password_cifrada, por_defecto) VALUES (?,?,?,?,?)',
      [pid, et, u, password ? cifrado.cifrar(password) : null, hayAlguno ? 0 : 1]);
    id = r.insertId;
  }
  if (porDefecto || (!uid && !(await usuariosDe(pid)).some(x => x.porDefecto))) {
    await db.query('UPDATE proyecto_usuarios SET por_defecto=0 WHERE proyecto_id=?', [pid]);
    await db.query('UPDATE proyecto_usuarios SET por_defecto=1 WHERE id=?', [id]);
  }
  return usuariosDe(pid);
}

// borra un usuario de prueba; si era el predeterminado, el primero que quede pasa a serlo
async function borrarUsuario(pid, uid) {
  const actual = await usuarioDe(pid, uid);
  if (!actual) throw new Error('Ese usuario de prueba no existe en este proyecto');
  await db.query('DELETE FROM proyecto_usuarios WHERE id=?', [uid]);
  if (actual.por_defecto) {
    const siguiente = await predeterminadoDe(pid);
    if (siguiente) await db.query('UPDATE proyecto_usuarios SET por_defecto=1 WHERE id=?', [siguiente.id]);
  }
  return usuariosDe(pid);
}

// compatibilidad con PUT /api/proyectos/:pid/login: opera sobre el usuario predeterminado.
// usuario vacío = borrar el predeterminado; password undefined/'' = cambiar solo el usuario y conservar la clave
async function guardarLogin(id, usuario, password) {
  const u = (usuario || '').trim();
  const predeterminado = await predeterminadoDe(id);
  if (!u) {
    if (predeterminado) await borrarUsuario(id, predeterminado.id);
  } else {
    await guardarUsuario(id, predeterminado ? predeterminado.id : null, { etiqueta: predeterminado ? predeterminado.etiqueta : u, usuario: u, password, porDefecto: true });
  }
  return obtener(id);
}

// credenciales para loguearse en la app. Orden de prioridad:
//   1) usuarioId: el usuario de prueba elegido en el panel (su contraseña guardada, salvo que venga otra en el formulario)
//   2) usuario + contraseña escritos en el formulario
//   3) usuario escrito sin contraseña: la guardada de ese usuario
//   4) sin usuario y "exigir": el predeterminado del proyecto
async function resolverCredenciales(p, { usuarioId, user, password } = {}, exigir = false) {
  const u = (user || '').trim();
  if (!p) return { user: u, password: password || '' };
  const descifrar = (fila) => {
    if (!fila.password_cifrada) return '';
    const guardada = cifrado.descifrar(fila.password_cifrada);
    if (guardada === null) throw new Error('La contraseña guardada de "' + fila.usuario + '" no se puede descifrar (¿cambió CLAVE_CIFRADO o DB_PASS?). Volvé a guardarla desde el panel.');
    return guardada;
  };
  if (usuarioId) {
    const fila = await usuarioDe(p.id, usuarioId);
    if (!fila) throw new Error('Ese usuario de prueba no existe en este proyecto');
    return { user: fila.usuario, password: password || descifrar(fila) };
  }
  if (password) return { user: u, password };
  if (u || exigir) {
    const fila = u ? (await db.query('SELECT * FROM proyecto_usuarios WHERE proyecto_id=? AND usuario=?', [p.id, u]))[0] : await predeterminadoDe(p.id);
    if (fila) return { user: fila.usuario, password: descifrar(fila) };
  }
  return { user: u, password: '' };
}

module.exports = { aSlug, slugUnico, listar, obtener, crear, actualizar, archivar, publico, usuariosDe, guardarUsuario, borrarUsuario, guardarLogin, resolverCredenciales };
