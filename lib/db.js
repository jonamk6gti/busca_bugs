// === db.js ===
// Conexión a MariaDB (pool) y migraciones. Todo lo que habla con la base pasa por acá — nadie más abre
// una conexión aparte. Variables de entorno: DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'qa_inspector',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true, // fechas como string "YYYY-MM-DD HH:mm:ss", no objetos Date (más simple para JSON.stringify)
});

async function query(sql, params) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function probar() {
  await pool.query('SELECT 1');
}

// separa un archivo .sql en statements por ";", pero IGNORANDO los ";" que aparezcan dentro de comentarios
// (-- ... o /* ... */) o de literales de texto ('...'); un split() ingenuo rompe si un comentario menciona
// un punto y coma (como los de este mismo proyecto, que documentan en español dentro del .sql)
function separarStatements(sql) {
  const statements = [];
  let actual = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i], c2 = sql[i + 1];
    if (c === '-' && c2 === '-') {
      const fin = sql.indexOf('\n', i);
      actual += sql.slice(i, fin === -1 ? sql.length : fin + 1);
      i = fin === -1 ? sql.length : fin + 1;
    } else if (c === '/' && c2 === '*') {
      const fin = sql.indexOf('*/', i + 2);
      actual += sql.slice(i, fin === -1 ? sql.length : fin + 2);
      i = fin === -1 ? sql.length : fin + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < sql.length && sql[j] !== c) { if (sql[j] === '\\') j++; j++; }
      actual += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === ';') {
      statements.push(actual);
      actual = '';
      i++;
    } else {
      actual += c;
      i++;
    }
  }
  if (actual.trim()) statements.push(actual);
  return statements.map(s => s.trim()).filter(Boolean);
}

// migraciones/*.sql se aplican una sola vez cada una, en orden alfabético, registradas en _migraciones.
// Cada archivo corre dentro de una transacción: si un statement falla, ninguno de ese archivo queda aplicado.
async function migrar() {
  await pool.query(`CREATE TABLE IF NOT EXISTS _migraciones (
    archivo VARCHAR(200) PRIMARY KEY,
    aplicada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  const dir = path.join(__dirname, 'migraciones');
  const archivos = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const aplicadas = new Set((await query('SELECT archivo FROM _migraciones')).map(r => r.archivo));

  for (const archivo of archivos) {
    if (aplicadas.has(archivo)) continue;
    const sql = fs.readFileSync(path.join(dir, archivo), 'utf8');
    const statements = separarStatements(sql);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const stmt of statements) await conn.query(stmt);
      await conn.query('INSERT INTO _migraciones (archivo) VALUES (?)', [archivo]);
      await conn.commit();
      console.log('[db] migración aplicada: ' + archivo);
    } catch (e) {
      await conn.rollback();
      throw new Error('la migración "' + archivo + '" falló: ' + e.message);
    } finally {
      conn.release();
    }
  }
}

module.exports = { pool, query, migrar, probar };
