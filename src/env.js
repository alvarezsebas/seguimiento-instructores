// Carga el archivo .env de la raíz del proyecto si existe (Node 21.7+ lo trae integrado).
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* sin .env: se usan los valores por defecto */ }
