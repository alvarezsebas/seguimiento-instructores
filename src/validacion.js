const { ESTADOS, DIAS, FECHA_MIN, FECHA_MAX } = require('./catalogos');

const texto = (v, max = 300) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
const vacio = (v) => v === undefined || v === null || String(v).trim() === '';

function entero(v, campo, errores) {
  if (vacio(v)) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) {
    errores.push(`${campo} debe ser un número entero mayor o igual a 0.`);
    return null;
  }
  return n;
}

function fecha(v, campo, errores) {
  if (vacio(v)) return null;
  const s = String(v).trim();
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
  if (!valida) { errores.push(`${campo} no es una fecha válida.`); return null; }
  if (s < FECHA_MIN || s > FECHA_MAX) {
    errores.push(`${campo} debe estar entre 2020-01-01 y 2035-12-31.`);
    return null;
  }
  return s;
}

// Reglas equivalentes a las validaciones de datos del Excel,
// más dos controles de coherencia que el Excel no hacía.
function validarCurso(body) {
  const errores = [];
  const c = {
    programa: texto(body.programa, 200),
    municipio: texto(body.municipio, 100),
    horario: texto(body.horario, 100) || null,
    estado: texto(body.estado, 30),
    novedades: texto(body.novedades, 2000) || null,
  };

  if (!c.programa) errores.push('Escriba el programa o curso que orienta.');
  if (!c.municipio) errores.push('Escriba el municipio.');
  if (!ESTADOS.includes(c.estado)) errores.push(`El estado debe ser uno de: ${ESTADOS.join(', ')}.`);

  const dias = Array.isArray(body.dias) ? body.dias : (vacio(body.dias) ? [] : String(body.dias).split(','));
  const diasLimpios = [...new Set(dias.map((d) => String(d).trim()).filter(Boolean))];
  const invalidos = diasLimpios.filter((d) => !DIAS.includes(d));
  if (invalidos.length) errores.push(`Días no válidos: ${invalidos.join(', ')}.`);
  c.dias = diasLimpios.length ? DIAS.filter((d) => diasLimpios.includes(d)).join(', ') : null;

  c.fecha_inicio = fecha(body.fecha_inicio, 'La fecha de inicio', errores);
  c.fecha_fin = fecha(body.fecha_fin, 'La fecha de terminación', errores);
  c.matriculados = entero(body.matriculados, 'N.º de aprendices matriculados', errores);
  c.terminaron = entero(body.terminaron, 'N.º de aprendices que se certificaron', errores);
  c.desplazamientos_mes = entero(body.desplazamientos_mes, '¿Cuántas veces al mes se desplaza?', errores);

  if (c.fecha_inicio && c.fecha_fin && c.fecha_fin < c.fecha_inicio) {
    errores.push('La fecha de terminación no puede ser anterior a la fecha de inicio.');
  }
  if (c.matriculados !== null && c.terminaron !== null && c.terminaron > c.matriculados) {
    errores.push('Los aprendices que se certificaron no pueden superar a los matriculados.');
  }

  return { curso: c, errores };
}

// Columna M del Excel: =IF(L5="","",L5&" desplazamiento(s)/mes")
function proyeccionMensual(desplazamientos) {
  return desplazamientos === null || desplazamientos === undefined
    ? '' : `${desplazamientos} desplazamiento(s)/mes`;
}

module.exports = { validarCurso, proyeccionMensual };
