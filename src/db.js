// Capa de base de datos (PostgreSQL).
//  - En Netlify: usa Netlify Database (variable NETLIFY_DB_URL, se crea sola al desplegar).
//  - En cualquier otro servidor: DATABASE_URL con un Postgres propio.
//  - Sin ninguna de las dos (por ejemplo, en su computador): PGlite, un Postgres
//    embebido que guarda los datos en la carpeta data/ y no requiere instalar nada.
const path = require('path');
const fs = require('fs');
const { leerVariable } = require('./env');

let motor; // { query(text, params) -> { rows }, transaccion(fn) }
let listo; // promesa de inicialización (una vez por proceso)

function urlConexion() {
  const url = leerVariable('NETLIFY_DB_URL') || leerVariable('DATABASE_URL');
  if (url) return url;
  try { return require('@netlify/database').getConnectionString(); } catch { return null; }
}

async function crearMotor() {
  const url = urlConexion();
  if (url) {
    const { getDatabase } = require('@netlify/database');
    const { pool } = getDatabase({ connectionString: url });
    return {
      tipo: 'postgres',
      query: (text, params) => pool.query(text, params),
      async transaccion(fn) {
        const cliente = await pool.connect();
        try {
          await cliente.query('BEGIN');
          const r = await fn((t, p) => cliente.query(t, p));
          await cliente.query('COMMIT');
          return r;
        } catch (e) {
          await cliente.query('ROLLBACK').catch(() => {});
          throw e;
        } finally { cliente.release(); }
      },
    };
  }
  // Postgres embebido para uso local. Se carga con import dinámico para que
  // no forme parte del paquete que se sube a Netlify.
  const paquete = '@electric-sql/pglite'; // en variable: así el empaquetador de Netlify no lo incluye
  const { PGlite } = await import(paquete);
  const dir = process.env.PGLITE_DIR || path.join(__dirname, '..', 'data', 'pglite');
  fs.mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  return {
    tipo: 'pglite',
    query: (text, params) => pg.query(text, params),
    transaccion: (fn) => pg.transaction((tx) => fn((t, p) => tx.query(t, p))),
  };
}

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (
     id            SERIAL PRIMARY KEY,
     nombre        TEXT    NOT NULL,
     email         TEXT    NOT NULL UNIQUE,          -- siempre en minúsculas
     password_hash TEXT    NOT NULL,
     rol           TEXT    NOT NULL DEFAULT 'docente' CHECK (rol IN ('docente', 'admin')),
     activo        INTEGER NOT NULL DEFAULT 1,
     creado_en     TEXT    NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI:SS')
   )`,
  // Una fila = un curso de un instructor (equivale a una fila de la matriz del Excel).
  `CREATE TABLE IF NOT EXISTS cursos (
     id                  SERIAL PRIMARY KEY,
     usuario_id          INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
     programa            TEXT    NOT NULL,   -- B
     municipio           TEXT    NOT NULL,   -- C
     horario             TEXT,               -- D
     dias                TEXT,               -- E
     estado              TEXT    NOT NULL,   -- F
     fecha_inicio        TEXT,               -- G (YYYY-MM-DD)
     fecha_fin           TEXT,               -- H
     matriculados        INTEGER CHECK (matriculados IS NULL OR matriculados >= 0),               -- I
     terminaron          INTEGER CHECK (terminaron IS NULL OR terminaron >= 0),                   -- J (aprendices que se certificaron)
     novedades           TEXT,               -- K
     desplazamientos_mes INTEGER CHECK (desplazamientos_mes IS NULL OR desplazamientos_mes >= 0), -- L
     creado_en           TEXT    NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI:SS'),
     actualizado_en      TEXT    NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI:SS')
   )`,
  'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS activo INTEGER NOT NULL DEFAULT 1',
  'CREATE INDEX IF NOT EXISTS idx_cursos_usuario ON cursos(usuario_id)',
  'CREATE INDEX IF NOT EXISTS idx_cursos_estado  ON cursos(estado)',
];

function iniciar() {
  if (!listo) {
    listo = (async () => {
      motor = await crearMotor();
      // El bloqueo evita choques si varias funciones arrancan a la vez.
      await motor.transaccion(async (q) => {
        if (motor.tipo === 'postgres') await q('SELECT pg_advisory_xact_lock(727001)');
        for (const sql of ESQUEMA) await q(sql);
      });
    })().catch((e) => { listo = null; throw e; });
  }
  return listo;
}

// Permite escribir las consultas con "?" y las convierte a $1, $2… de Postgres.
function posicional(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

async function query(sql, params = []) {
  await iniciar();
  return motor.query(posicional(sql), params);
}

module.exports = {
  iniciar,
  all: async (sql, params) => (await query(sql, params)).rows,
  get: async (sql, params) => (await query(sql, params)).rows[0],
  run: async (sql, params) => query(sql, params),
};
