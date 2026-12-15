// Función de Netlify (formato moderno) que atiende /api/* con la misma app Express.
// Las variables del proyecto (incluida NETLIFY_DB_URL, la conexión a Netlify Database)
// se leen con Netlify.env en el momento de usarlas (ver src/env.js).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverless = require('serverless-http');
const app = require('../../src/app.js');

const manejador = serverless(app);
const obtenerManejador = async () => manejador;

export default async (req) => {
  const url = new URL(req.url);
  const headers = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const multiQuery = {};
  for (const [k, v] of url.searchParams) (multiQuery[k] ||= []).push(v);
  const cuerpo = ['GET', 'HEAD'].includes(req.method) ? null : await req.text();

  const handler = await obtenerManejador();
  const r = await handler({
    httpMethod: req.method,
    path: url.pathname,
    headers,
    multiValueHeaders: {},
    queryStringParameters: Object.fromEntries(url.searchParams),
    multiValueQueryStringParameters: multiQuery,
    body: cuerpo,
    isBase64Encoded: false,
  }, {});

  const salida = new Headers();
  for (const [k, v] of Object.entries(r.headers || {})) if (v !== undefined) salida.set(k, String(v));
  for (const [k, lista] of Object.entries(r.multiValueHeaders || {})) {
    salida.delete(k);
    for (const v of [].concat(lista)) salida.append(k, String(v));
  }
  const body = r.isBase64Encoded ? Buffer.from(r.body || '', 'base64') : (r.body ?? '');
  return new Response(req.method === 'HEAD' ? null : body, { status: r.statusCode, headers: salida });
};

export const config = { path: '/api/*' };
