// Listas tomadas de las validaciones de datos del Excel original
// (hoja "Seguimiento instructores", columnas E y F).
const ESTADOS = ['Planeado', 'En ejecución', 'Finalizado', 'Suspendido', 'Cancelado'];

const DIAS = [
  'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo',
  'Variable / según programación',
];

// Rango de fechas permitido por la validación del Excel (G5:H80).
const FECHA_MIN = '2020-01-01';
const FECHA_MAX = '2035-12-31';


module.exports = { ESTADOS, DIAS, FECHA_MIN, FECHA_MAX };
