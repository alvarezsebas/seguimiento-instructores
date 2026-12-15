const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const h = require('../async');
const { leerVariable } = require('../env');
const { MSG_INACTIVO, emitirSesion, cerrarSesion, requiereSesion } = require('../auth');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Freno sencillo contra fuerza bruta: 10 intentos fallidos por IP+correo cada 15 min.
const intentos = new Map();
function bloqueado(clave) {
  const r = intentos.get(clave);
  if (!r) return false;
  if (Date.now() - r.desde > 15 * 60 * 1000) { intentos.delete(clave); return false; }
  return r.n >= 10;
}
function fallo(clave) {
  const r = intentos.get(clave) || { n: 0, desde: Date.now() };
  r.n += 1; intentos.set(clave, r);
}

// Correos que quedan como admin al registrarse o iniciar sesión (variable ADMIN_EMAILS,
// separados por coma). Sirve para crear el primer administrador donde no hay consola,
// como en Netlify. Después, los admins pueden asignar perfiles desde la web.
function esAdminInicial(email) {
  return String(leerVariable('ADMIN_EMAILS') || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean).includes(email);
}

// Todo registro nuevo queda como DOCENTE. El perfil admin solo se asigna
// manualmente (script make-admin o desde el panel de un admin existente).
router.post('/registro', h(async (req, res) => {
  const nombre = String(req.body.nombre || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (nombre.length < 5) return res.status(400).json({ error: 'Escriba su nombre completo.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Escriba un correo válido.' });
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });

  if (await db.get('SELECT 1 FROM usuarios WHERE email = ?', [email])) {
    return res.status(409).json({ error: 'Ya existe una cuenta con ese correo. Inicie sesión.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const rol = esAdminInicial(email) ? 'admin' : 'docente';
  const { id } = await db.get(
    'INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?) RETURNING id',
    [nombre, email, hash, rol]);

  const usuario = { id, nombre, email, rol };
  emitirSesion(res, usuario);
  res.status(201).json({ usuario });
}));

router.post('/login', h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const clave = `${req.ip}|${email}`;

  if (bloqueado(clave)) {
    return res.status(429).json({ error: 'Demasiados intentos. Espere 15 minutos e intente de nuevo.' });
  }
  const u = await db.get('SELECT * FROM usuarios WHERE email = ?', [email]);
  if (!u || !bcrypt.compareSync(password, u.password_hash)) {
    fallo(clave);
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  intentos.delete(clave);
  // Solo se informa la inactivación después de validar la contraseña,
  // para no revelar a terceros el estado de una cuenta.
  if (!u.activo) return res.status(403).json({ error: MSG_INACTIVO });
  if (u.rol !== 'admin' && esAdminInicial(email)) {
    await db.run("UPDATE usuarios SET rol = 'admin' WHERE id = ?", [u.id]);
    u.rol = 'admin';
  }
  emitirSesion(res, u);
  res.json({ usuario: { id: u.id, nombre: u.nombre, email: u.email, rol: u.rol } });
}));

router.post('/logout', (req, res) => {
  cerrarSesion(res);
  res.json({ ok: true });
});

router.get('/yo', requiereSesion, (req, res) => res.json({ usuario: req.usuario }));

module.exports = router;
