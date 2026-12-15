// Función de Netlify que atiende todas las rutas /api/* con la misma app Express.
const serverless = require('serverless-http');
const app = require('../../src/app');

module.exports.handler = serverless(app);
