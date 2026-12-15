// Servidor local: npm start  →  http://localhost:3000
const app = require('./app');
const db = require('./db');

const PORT = process.env.PORT || 3000;
db.iniciar()
  .then(() => app.listen(PORT, () => console.log(`Seguimiento de instructores en http://localhost:${PORT}`)))
  .catch((e) => { console.error('No se pudo abrir la base de datos:', e.message); process.exit(1); });
