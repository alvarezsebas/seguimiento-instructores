const express = require('express');
const db = require('../db');
const { requiereSesion, requiereAdmin } = require('../auth');
const h = require('../async');

const router = express.Router();
router.use(requiereSesion, requiereAdmin);

router.get('/usuarios', h(async (req, res) => {
  const usuarios = await db.all(`
    SELECT u.id, u.nombre, u.email, u.rol, u.activo, u.creado_en, COUNT(c.id)::int AS cursos
    FROM usuarios u LEFT JOIN cursos c ON c.usuario_id = u.id
    GROUP BY u.id ORDER BY u.activo DESC, u.nombre`);
  res.json({ usuarios });
}));

router.patch('/usuarios/:id/rol', h(async (req, res) => {
  const id = Number(req.params.id);
  const rol = req.body.rol;
  if (!['docente', 'admin'].includes(rol)) return res.status(400).json({ error: 'Rol no válido.' });

  const u = await db.get('SELECT id, rol FROM usuarios WHERE id = ?', [id]);
  if (!u) return res.status(404).json({ error: 'El usuario no existe.' });

  if (u.rol === 'admin' && rol === 'docente') {
    const { n } = await db.get("SELECT COUNT(*)::int AS n FROM usuarios WHERE rol = 'admin' AND activo = 1");
    if (n <= 1) return res.status(400).json({ error: 'Debe quedar al menos un administrador.' });
  }
  await db.run('UPDATE usuarios SET rol = ? WHERE id = ?', [rol, id]);
  res.json({ ok: true });
}));

// Inactivar / reactivar. Los cursos del usuario se conservan y el admin los sigue viendo;
// el usuario no puede iniciar sesión y, si tenía una sesión abierta, se cierra en su siguiente acción.
router.patch('/usuarios/:id/estado', h(async (req, res) => {
  const id = Number(req.params.id);
  if (typeof req.body.activo !== 'boolean') return res.status(400).json({ error: 'Indique si el usuario queda activo o inactivo.' });
  const activo = req.body.activo;

  const u = await db.get('SELECT id, rol, activo FROM usuarios WHERE id = ?', [id]);
  if (!u) return res.status(404).json({ error: 'El usuario no existe.' });
  if (!activo && id === req.usuario.id) return res.status(400).json({ error: 'No puede inactivar su propia cuenta.' });
  if (!activo && u.rol === 'admin') {
    const { n } = await db.get("SELECT COUNT(*)::int AS n FROM usuarios WHERE rol = 'admin' AND activo = 1");
    if (n <= 1) return res.status(400).json({ error: 'Debe quedar al menos un administrador activo.' });
  }
  await db.run('UPDATE usuarios SET activo = ? WHERE id = ?', [activo ? 1 : 0, id]);
  res.json({ ok: true });
}));

module.exports = router;
