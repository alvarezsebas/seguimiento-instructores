// Uso: npm run make-admin -- correo@sena.edu.co
// Asigna manualmente el perfil de administrador a un usuario ya registrado.
// (En Netlify use la variable ADMIN_EMAILS; ver README.)
require('../src/env');
const db = require('../src/db');

(async () => {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) {
    console.error('Indique el correo: npm run make-admin -- correo@sena.edu.co');
    process.exit(1);
  }
  const u = await db.get('SELECT id, nombre, rol FROM usuarios WHERE email = ?', [email]);
  if (!u) {
    console.error(`No hay ningún usuario registrado con ${email}. Primero debe registrarse en la web.`);
    process.exit(1);
  }
  if (u.rol === 'admin') {
    console.log(`${u.nombre} ya es administrador.`);
  } else {
    await db.run("UPDATE usuarios SET rol = 'admin' WHERE id = ?", [u.id]);
    console.log(`Listo: ${u.nombre} (${email}) ahora es administrador.`);
  }
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
