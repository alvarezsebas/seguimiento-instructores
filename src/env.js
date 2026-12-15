// Variables de configuración.
//  - En el computador: se cargan del archivo .env de la raíz del proyecto (si existe).
//  - En Netlify: las funciones modernas las reciben por Netlify.env; se leen de ahí
//    cuando no están en process.env.
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* sin .env: valores por defecto */ }

function leerVariable(nombre) {
  if (process.env[nombre]) return process.env[nombre];
  try { return globalThis.Netlify?.env?.get(nombre) || undefined; } catch { return undefined; }
}

module.exports = { leerVariable };
