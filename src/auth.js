const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('./db');

const { leerVariable } = require('./env');

// Clave para firmar las sesiones. Se calcula la primera vez que se necesita:
//  1. JWT_SECRET si está definida;
//  2. si no, una clave estable derivada de la conexión a la base de datos (que es secreta),
//     para que las sesiones sirvan entre las distintas instancias de la función en Netlify;
//  3. si tampoco hay base en la nube (uso local), una clave temporal.
let SECRET;
function secreto() {
  if (SECRET) return SECRET;
  const definida = leerVariable('JWT_SECRET');
  const urlDb = leerVariable('NETLIFY_DB_URL') || leerVariable('DATABASE_URL');
  if (definida) SECRET = definida;
  else if (urlDb) SECRET = crypto.createHash('sha256').update(`jwt:${urlDb}`).digest('hex');
  else {
    SECRET = crypto.randomBytes(32).toString('hex');
    console.warn('[aviso] JWT_SECRET no está definido: se generó uno temporal. ' +
      'Las sesiones se cerrarán cada vez que reinicie el servidor. Defínalo para producción.');
  }
  return SECRET;
}

const COOKIE = 'sesion';
const MSG_INACTIVO = 'Su cuenta está inactiva. Comuníquese con el administrador para reactivarla.';
const DURACION_H = 12;

function emitirSesion(res, usuario) {
  const token = jwt.sign({ sub: usuario.id }, secreto(), { expiresIn: `${DURACION_H}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: leerVariable('NODE_ENV') === 'production',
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
  try { ({ sub } = jwt.verify(token, secreto())); } catch {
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
