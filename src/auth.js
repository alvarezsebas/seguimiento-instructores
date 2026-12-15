const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('./db');

let SECRET = process.env.JWT_SECRET;
// Sin JWT_SECRET pero con base de datos en la nube: se deriva una clave estable de la
// URL de conexión (que es secreta), para que las sesiones no se pierdan entre funciones.
const URL_DB = process.env.NETLIFY_DB_URL || process.env.DATABASE_URL;
if (!SECRET && URL_DB) SECRET = crypto.createHash('sha256').update(`jwt:${URL_DB}`).digest('hex');
if (!SECRET) {
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[aviso] JWT_SECRET no está definido: se generó uno temporal. ' +
    'Las sesiones se cerrarán cada vez que reinicie el servidor. Defínalo para producción.');
}

const COOKIE = 'sesion';
const MSG_INACTIVO = 'Su cuenta está inactiva. Comuníquese con el administrador para reactivarla.';
const DURACION_H = 12;

function emitirSesion(res, usuario) {
  const token = jwt.sign({ sub: usuario.id }, SECRET, { expiresIn: `${DURACION_H}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: DURACION_H * 3600 * 1000,
  });
}

function cerrarSesion(res) {
  res.clearCookie(COOKIE);
}

// El rol se lee SIEMPRE de la base de datos en cada petición: así un cambio
// de perfil (docente ↔ admin) aplica de inmediato sin volver a iniciar sesión.
async function requiereSesion(req, res, next) {
  const token = req.cookies[COOKIE];
  if (!token) return res.status(401).json({ error: 'Inicie sesión para continuar.' });
  let sub;
  try { ({ sub } = jwt.verify(token, SECRET)); } catch {
    cerrarSesion(res);
    return res.status(401).json({ error: 'La sesión expiró. Inicie sesión de nuevo.' });
  }
  try {
    const usuario = await db.get('SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ?', [sub]);
    if (!usuario) {
      cerrarSesion(res);
      return res.status(401).json({ error: 'La sesión expiró. Inicie sesión de nuevo.' });
    }
    if (!usuario.activo) {
      cerrarSesion(res);
      return res.status(401).json({ error: MSG_INACTIVO, inactivo: true });
    }
    delete usuario.activo;
    req.usuario = usuario;
    next();
  } catch (e) { next(e); }
}

function requiereAdmin(req, res, next) {
  if (req.usuario?.rol !== 'admin') {
    return res.status(403).json({ error: 'Esta sección es solo para administradores.' });
  }
  next();
}

module.exports = { MSG_INACTIVO, emitirSesion, cerrarSesion, requiereSesion, requiereAdmin };
