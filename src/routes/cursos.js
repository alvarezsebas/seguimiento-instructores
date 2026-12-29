const express = require('express');
const db = require('../db');
const { requiereSesion } = require('../auth');
const { validarCurso, proyeccionMensual } = require('../validacion');
const { ESTADOS } = require('../catalogos');
const h = require('../async');

const router = express.Router();
router.use(requiereSesion);

const esAdmin = (req) => req.usuario.rol === 'admin';

// Arma el WHERE según el rol y los filtros (equivale a los filtros de la tabla del Excel).
// Regla de visibilidad: el docente SOLO ve sus filas; el admin ve todas.
function construirFiltro(req) {
  const w = [];
  const p = [];
  const q = req.query;

  if (!esAdmin(req)) {
    w.push('c.usuario_id = ?'); p.push(req.usuario.id);
  } else if (q.instructor) {
    w.push('c.usuario_id = ?'); p.push(Number(q.instructor) || 0);
  }
  if (q.municipio) { w.push('c.municipio ILIKE ?'); p.push(`%${q.municipio}%`); }
  if (q.estado && ESTADOS.includes(q.estado)) { w.push('c.estado = ?'); p.push(q.estado); }
  if (q.buscar) {
    w.push('(c.programa ILIKE ? OR u.nombre ILIKE ? OR c.novedades ILIKE ?)');
    p.push(`%${q.buscar}%`, `%${q.buscar}%`, `%${q.buscar}%`);
  }
  // Rango de fechas: cursos cuyo periodo se cruza con [desde, hasta]
  if (q.desde) { w.push('(c.fecha_fin IS NULL OR c.fecha_fin >= ?)'); p.push(q.desde); }
  if (q.hasta) { w.push('(c.fecha_inicio IS NULL OR c.fecha_inicio <= ?)'); p.push(q.hasta); }

  return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', params: p };
}

const SELECT_BASE = `
  SELECT c.*, u.nombre AS instructor
  FROM cursos c JOIN usuarios u ON u.id = c.usuario_id`;

function conProyeccion(fila) {
  return { ...fila, proyeccion_mensual: proyeccionMensual(fila.desplazamientos_mes) };
}

// Busca un curso respetando el alcance del usuario (un docente no puede
// ni siquiera saber que existe un curso ajeno: recibe 404).
async function obtenerCurso(req, id) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const fila = await db.get(`${SELECT_BASE} WHERE c.id = ?`, [id]);
  if (!fila) return null;
  if (!esAdmin(req) && fila.usuario_id !== req.usuario.id) return null;
  return fila;
}

router.get('/', h(async (req, res) => {
  const { where, params } = construirFiltro(req);
  const filas = await db.all(`${SELECT_BASE} ${where} ORDER BY u.nombre, c.fecha_inicio`, params);
  res.json({ cursos: filas.map(conProyeccion) });
}));

// Hoja "Resumen" del Excel, calculada sobre lo que el usuario puede ver y los filtros activos.
router.get('/resumen', h(async (req, res) => {
  const { where, params } = construirFiltro(req);
  const r = await db.get(`
    SELECT
      COUNT(DISTINCT c.usuario_id)::int                                   AS instructores_con_cursos,
      COUNT(*)::int                                                       AS total_cursos,
      COALESCE(SUM(CASE WHEN c.estado = 'En ejecución' THEN 1 ELSE 0 END), 0)::int AS en_ejecucion,
      COALESCE(SUM(CASE WHEN c.estado = 'Finalizado'   THEN 1 ELSE 0 END), 0)::int AS finalizados,
      COALESCE(SUM(CASE WHEN c.estado = 'Planeado'     THEN 1 ELSE 0 END), 0)::int AS planeados,
      COALESCE(SUM(CASE WHEN c.estado = 'Suspendido'   THEN 1 ELSE 0 END), 0)::int AS suspendidos,
      COALESCE(SUM(CASE WHEN c.estado = 'Cancelado'    THEN 1 ELSE 0 END), 0)::int AS cancelados,
      COALESCE(SUM(c.matriculados), 0)::int                               AS total_matriculados,
      COALESCE(SUM(c.terminaron), 0)::int                                 AS total_terminaron,
      COALESCE(SUM(c.desplazamientos_mes), 0)::int                        AS total_desplazamientos_mes
    FROM cursos c JOIN usuarios u ON u.id = c.usuario_id ${where}`, params);

  // "Instructores registrados" (COUNTA de la columna A): para el admin son los
  // docentes con cuenta; para el docente, él mismo.
  r.instructores_registrados = esAdmin(req)
    ? (await db.get("SELECT COUNT(*)::int AS n FROM usuarios WHERE rol = 'docente' AND activo = 1")).n
    : 1;
  for (const k of Object.keys(r)) r[k] = r[k] ?? 0;

  // Tasa de certificación: solo cursos finalizados con ambos datos diligenciados.
  const cul = await db.get(`
    SELECT COALESCE(SUM(c.matriculados), 0)::int AS m, COALESCE(SUM(c.terminaron), 0)::int AS t
    FROM cursos c JOIN usuarios u ON u.id = c.usuario_id
    ${where ? where + ' AND' : 'WHERE'} c.estado = 'Finalizado'
      AND c.matriculados IS NOT NULL AND c.terminaron IS NOT NULL`, params);
  r.culminacion = cul.m > 0 ? Math.round((cul.t / cul.m) * 1000) / 10 : null;

  const porMunicipio = await db.all(`
    SELECT MIN(c.municipio) AS municipio, COUNT(*)::int AS cursos,
           COALESCE(SUM(c.desplazamientos_mes), 0)::int AS desplazamientos,
           COALESCE(SUM(c.matriculados), 0)::int AS matriculados
    FROM cursos c JOIN usuarios u ON u.id = c.usuario_id ${where}
    GROUP BY lower(c.municipio)
    ORDER BY desplazamientos DESC, cursos DESC LIMIT 8`, params);

  res.json({ resumen: r, por_municipio: porMunicipio });
}));

// Vista de tarjetas por instructor (solo admin)
router.get('/por-instructor', h(async (req, res) => {
  if (!esAdmin(req)) return res.status(403).json({ error: 'Esta sección es solo para administradores.' });
  const filas = await db.all(`
    SELECT u.id, u.nombre, u.email, u.rol, u.activo,
      COUNT(c.id)::int                                                        AS cursos,
      COALESCE(SUM(CASE WHEN c.estado = 'En ejecución' THEN 1 ELSE 0 END), 0)::int AS en_ejecucion,
      COALESCE(SUM(CASE WHEN c.estado = 'Planeado'     THEN 1 ELSE 0 END), 0)::int AS planeados,
      COALESCE(SUM(CASE WHEN c.estado = 'Finalizado'   THEN 1 ELSE 0 END), 0)::int AS finalizados,
      COALESCE(SUM(CASE WHEN c.estado = 'Suspendido'   THEN 1 ELSE 0 END), 0)::int AS suspendidos,
      COALESCE(SUM(CASE WHEN c.estado = 'Cancelado'    THEN 1 ELSE 0 END), 0)::int AS cancelados,
      COALESCE(SUM(CASE WHEN c.estado = 'Finalizado' AND c.terminaron IS NOT NULL THEN c.matriculados END), 0)::int AS matric_finalizados,
      COALESCE(SUM(CASE WHEN c.estado = 'Finalizado' AND c.matriculados IS NOT NULL THEN c.terminaron END), 0)::int AS term_finalizados,
      COALESCE(SUM(c.matriculados), 0)::int                                   AS matriculados,
      COALESCE(SUM(c.terminaron), 0)::int                                     AS terminaron,
      COALESCE(SUM(c.desplazamientos_mes), 0)::int                            AS desplazamientos,
      string_agg(DISTINCT c.municipio, ',')                                   AS municipios
    FROM usuarios u LEFT JOIN cursos c ON c.usuario_id = u.id
    GROUP BY u.id
    HAVING u.rol = 'docente' OR COUNT(c.id) > 0
    ORDER BY u.activo DESC, u.nombre`);
  res.json({ instructores: filas });
}));

router.get('/exportar.csv', h(async (req, res) => {
  const { where, params } = construirFiltro(req);
  const filas = await db.all(`${SELECT_BASE} ${where} ORDER BY u.nombre, c.fecha_inicio`, params);
  const cols = [
    ['Nombre del instructor', 'instructor'], ['Programa o curso que orienta', 'programa'],
    ['Municipio', 'municipio'], ['Horario', 'horario'], ['Día de la semana que imparte la formación', 'dias'],
    ['Estado del curso', 'estado'], ['Fecha de inicio', 'fecha_inicio'], ['Fecha de terminación', 'fecha_fin'],
    ['N.º de aprendices matriculados', 'matriculados'], ['N.º de aprendices que se certificaron', 'terminaron'],
    ['Novedades de aprendices', 'novedades'], ['¿Cuántas veces al mes se desplaza?', 'desplazamientos_mes'],
    ['Proyección mensual', 'proyeccion_mensual'],
  ];
  const celda = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // evita inyección de fórmulas al abrir en Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lineas = [cols.map((c) => celda(c[0])).join(';')];
  for (const f of filas.map(conProyeccion)) lineas.push(cols.map((c) => celda(f[c[1]])).join(';'));

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="seguimiento_instructores.csv"');
  res.send('\uFEFF' + lineas.join('\r\n')); // BOM para que Excel respete tildes y ñ
}));

// Docente: el curso queda siempre a su nombre. Admin: puede asignarlo a cualquier docente.
async function resolverDueno(req) {
  if (!esAdmin(req)) return req.usuario.id;
  const id = Number(req.body.usuario_id) || req.usuario.id;
  return (await db.get('SELECT id FROM usuarios WHERE id = ? AND activo = 1', [id])) ? id : null;
}

router.post('/', h(async (req, res) => {
  const { curso, errores } = validarCurso(req.body);
  if (errores.length) return res.status(400).json({ error: errores.join(' '), errores });
  const usuarioId = await resolverDueno(req);
  if (!usuarioId) return res.status(400).json({ error: 'El instructor seleccionado no existe o está inactivo.' });

  const { id } = await db.get(`
    INSERT INTO cursos (usuario_id, programa, municipio, horario, dias, estado, fecha_inicio, fecha_fin,
                        matriculados, terminaron, novedades, desplazamientos_mes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  [usuarioId, curso.programa, curso.municipio, curso.horario, curso.dias, curso.estado, curso.fecha_inicio,
    curso.fecha_fin, curso.matriculados, curso.terminaron, curso.novedades, curso.desplazamientos_mes]);

  res.status(201).json({ curso: conProyeccion(await obtenerCurso(req, id)) });
}));

router.put('/:id', h(async (req, res) => {
  const actual = await obtenerCurso(req, Number(req.params.id));
  if (!actual) return res.status(404).json({ error: 'El curso no existe o no tiene permiso para verlo.' });

  const { curso, errores } = validarCurso(req.body);
  if (errores.length) return res.status(400).json({ error: errores.join(' '), errores });
  const cambiaDueno = esAdmin(req) && req.body.usuario_id && Number(req.body.usuario_id) !== actual.usuario_id;
  const usuarioId = cambiaDueno ? await resolverDueno(req) : actual.usuario_id;
  if (!usuarioId) return res.status(400).json({ error: 'El instructor seleccionado no existe o está inactivo.' });

  await db.run(`
    UPDATE cursos SET usuario_id = ?, programa = ?, municipio = ?, horario = ?, dias = ?, estado = ?,
      fecha_inicio = ?, fecha_fin = ?, matriculados = ?, terminaron = ?, novedades = ?, desplazamientos_mes = ?,
      actualizado_en = to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI:SS')
    WHERE id = ?`,
  [usuarioId, curso.programa, curso.municipio, curso.horario, curso.dias, curso.estado, curso.fecha_inicio,
    curso.fecha_fin, curso.matriculados, curso.terminaron, curso.novedades, curso.desplazamientos_mes, actual.id]);

  res.json({ curso: conProyeccion(await obtenerCurso(req, actual.id)) });
}));

router.delete('/:id', h(async (req, res) => {
  const actual = await obtenerCurso(req, Number(req.params.id));
  if (!actual) return res.status(404).json({ error: 'El curso no existe o no tiene permiso para verlo.' });
  await db.run('DELETE FROM cursos WHERE id = ?', [actual.id]);
  res.json({ ok: true });
}));

module.exports = router;
