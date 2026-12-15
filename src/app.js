// Aplicación Express (sin "listen"): la usan el servidor local (src/server.js)
// y la función de Netlify (netlify/functions/api.js).
require('./env');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const h = require('./async');
const { ESTADOS, DIAS, FECHA_MIN, FECHA_MAX } = require('./catalogos');
const { requiereSesion } = require('./auth');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// Protección CSRF: toda operación que modifica datos debe llegar como JSON
// (un formulario de otro sitio no puede enviar application/json sin CORS).
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Las solicitudes deben enviarse como JSON.' });
  }
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/cursos', require('./routes/cursos'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/catalogos', (req, res) => res.json({ estados: ESTADOS, dias: DIAS, fechaMin: FECHA_MIN, fechaMax: FECHA_MAX }));

// Lista de docentes para el filtro/selector del admin
app.get('/api/instructores', requiereSesion, h(async (req, res) => {
  if (req.usuario.rol !== 'admin') return res.json({ instructores: [{ id: req.usuario.id, nombre: req.usuario.nombre }] });
  res.json({ instructores: await db.all('SELECT id, nombre, rol, activo FROM usuarios ORDER BY activo DESC, nombre') });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

// Archivos de la interfaz (en Netlify los sirve la CDN; aquí es para el servidor local).
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

module.exports = app;
