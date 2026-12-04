// === cifrado.js ===
// Cifra/descifra secretos que hay que guardar en la base pero volver a usar en claro (las contraseñas de prueba de
// cada proyecto: el navegador de Playwright tiene que escribirlas en el login de la app, así que un hash no sirve).
// AES-256-GCM con una clave de 32 bytes derivada de CLAVE_CIFRADO; si no está definida, de DB_PASS (así funciona sin
// configurar nada más). OJO: si cambia la variable de la que sale la clave, las contraseñas ya guardadas dejan de
// poder descifrarse — hay que volver a guardarlas desde el panel.
const crypto = require('crypto');

const ORIGEN = process.env.CLAVE_CIFRADO || ('qa-inspector:' + (process.env.DB_PASS || ''));
const CLAVE = crypto.createHash('sha256').update(ORIGEN).digest();

function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', CLAVE, iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), datos].map(b => b.toString('base64')).join(':');
}

// null si no se puede descifrar (clave distinta, dato corrupto): quien llama decide qué hacer
function descifrar(guardado) {
  if (!guardado) return null;
  try {
    const [iv, tag, datos] = String(guardado).split(':').map(x => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', CLAVE, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(datos), d.final()]).toString('utf8');
  } catch (e) {
    return null;
  }
}

module.exports = { cifrar, descifrar };
