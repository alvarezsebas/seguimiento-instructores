'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';

const estado = { usuario: null, catalogos: null, cursos: [], cursosPanel: [], instructores: [], tarjetas: [] };
const esAdmin = () => estado.usuario?.rol === 'admin';
const dialogo = document.getElementById('dialogo-curso');

const COLOR_ESTADO = {
  'Planeado':     ['--planeado-s', '--planeado', '--planeado-t'],
  'En ejecución': ['--ejecucion-s', '--ejecucion', '--ejecucion-t'],
  'Finalizado':   ['--finalizado-s', '--finalizado', '--finalizado-t'],
  'Suspendido':   ['--suspendido-s', '--suspendido', '--suspendido-t'],
  'Cancelado':    ['--cancelado-s', '--cancelado', '--cancelado-t'],
};

/* ================= Utilidades ================= */
async function api(url, opciones = {}) {
  const res = await fetch(url, {
    method: opciones.method || 'GET',
    headers: opciones.body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    credentials: 'same-origin',
  });
  const datos = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/registro')) {
    mostrarAcceso(datos.inactivo ? datos.error : '');
  }
  if (!res.ok) throw new Error(datos.error || 'No se pudo completar la acción.');
  return datos;
}

function el(etiqueta, props = {}, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) n.append(h instanceof Node ? h : document.createTextNode(h));
  return n;
}

function icono(nombre) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(NS, 'use'); u.setAttribute('href', `#i-${nombre}`);
  s.append(u);
  return s;
}

const num = (v) => Number(v || 0).toLocaleString('es-CO');
const fechaCorta = (s) => { if (!s) return ''; const [a, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dias = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const proyeccion = (n) => (n === '' || n === null || n === undefined ? '' : `${n} desplazamiento(s)/mes`);
const plural = (n, uno, varios) => `${num(n)} ${Number(n) === 1 ? uno : varios}`;

function iniciales(nombre) {
  const p = String(nombre).replace(/-.*$/, '').trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 2 ? p[2]?.[0] || p[1]?.[0] : p[1]?.[0] || '')).toUpperCase();
}
const TONOS = ['#39a900', '#00733c', '#2f7bbf', '#7b5cc4', '#c27a1a', '#1f8a8a', '#b0477a'];
function tono(texto) { let h = 0; for (const c of String(texto)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TONOS[h % TONOS.length]; }
function avatar(nombre) { return el('span', { class: 'avatar', style: `background:${tono(nombre)}`, 'aria-hidden': 'true' }, iniciales(nombre)); }

// Porcentaje de avance del curso según sus fechas (hoy entre inicio y terminación).
function avance(c) {
  if (c.estado === 'Finalizado') return 100;
  if (!c.fecha_inicio || !c.fecha_fin) return null;
  const total = dias(c.fecha_inicio, c.fecha_fin);
  if (total <= 0) return hoyISO() >= c.fecha_fin ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((dias(c.fecha_inicio, hoyISO()) / total) * 100)));
}
function culminacion(c) {
  if (c.matriculados === null || c.terminaron === null || !c.matriculados) return null;
  return Math.round((c.terminaron / c.matriculados) * 100);
}

function carril(pct, color = 'var(--verde)') {
  const s = el('span', { style: `background:${color}` });
  requestAnimationFrame(() => requestAnimationFrame(() => { s.style.width = `${pct}%`; }));
  return el('div', { class: 'carril', role: 'img', 'aria-label': `${pct} %` }, s);
}

let avisoTimer;
function aviso(texto) {
  const a = $('#aviso');
  a.textContent = texto;
  a.classList.add('visible');
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => a.classList.remove('visible'), 2800);
}

// Copia el título de cada columna a sus celdas (data-label): en celular las tablas
// se muestran como tarjetas y cada dato lleva su etiqueta.
function etiquetarTabla(tabla) {
  const titulos = $$('thead th', tabla).map((th) => th.textContent.trim());
  $$('tbody tr', tabla).forEach((tr) => [...tr.children].forEach((td, i) => { td.dataset.label = titulos[i] || ''; }));
}

/* ================= Tema claro / oscuro ================= */
function temaActual() {
  return document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function pintarBotonTema() {
  const oscuro = temaActual() === 'dark';
  const b = $('#btn-tema');
  b.replaceChildren(icono(oscuro ? 'sun' : 'moon'));
  b.setAttribute('aria-label', oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
}
$('#btn-tema').addEventListener('click', () => {
  const nuevo = temaActual() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = nuevo;
  try { localStorage.setItem('tema', nuevo); } catch {}
  pintarBotonTema();
});

/* ================= Acceso ================= */
function mostrarAcceso(mensaje = '') {
  estado.usuario = null;
  if (dialogo.open) dialogo.close();
  $('#vista-app').hidden = true;
  $('#vista-acceso').hidden = false;
  cambiarModo('login');
  $('#form-login .error').textContent = mensaje;
}
function cambiarModo(modo) {
  $$('.pestanas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.modo === modo)));
  $('#form-login').hidden = modo !== 'login';
  $('#form-registro').hidden = modo !== 'registro';
}
$$('.pestanas button').forEach((b) => b.addEventListener('click', () => cambiarModo(b.dataset.modo)));

async function enviarAcceso(e, url) {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $('.error', form);
  const boton = $('button[type=submit]', form);
  err.textContent = '';
  boton.disabled = true;
  try {
    const { usuario } = await api(url, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
    form.reset();
    await entrar(usuario);
  } catch (ex) { err.textContent = ex.message; } finally { boton.disabled = false; }
}
$('#form-login').addEventListener('submit', (e) => enviarAcceso(e, '/api/auth/login'));
$('#form-registro').addEventListener('submit', (e) => enviarAcceso(e, '/api/auth/registro'));
$('#btn-salir').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
  mostrarAcceso();
});

/* ================= Entrada ================= */
async function entrar(usuario) {
  estado.usuario = usuario;
  const admin = esAdmin();
  $('#vista-acceso').hidden = true;
  $('#vista-app').hidden = false;
  $('#usuario-nombre').textContent = usuario.nombre;
  $('#usuario-avatar').textContent = iniciales(usuario.nombre);
  $('#usuario-avatar').style.background = tono(usuario.nombre);
  const rol = $('#usuario-rol');
  rol.textContent = admin ? 'Administrador' : 'Docente';
  rol.classList.toggle('admin', admin);

  $$('[data-solo-admin]').forEach((n) => { n.hidden = !admin; });
  $('#filtro-instructor-wrap').hidden = !admin;
  $('#campo-instructor').hidden = !admin;
  $('#nav-cursos').textContent = admin ? 'Cursos' : 'Mis cursos';
  $('#titulo-tabla').textContent = admin ? 'Cursos de todos los instructores' : 'Mis cursos';
  $('#tabla-cursos').classList.toggle('sin-instructor', !admin);

  await cargarInstructores();
  irASeccion('panel');
}

async function cargarInstructores() {
  const { instructores } = await api('/api/instructores');
  estado.instructores = instructores;
  const selFiltro = $('#filtros [name=instructor]');
  const selForm = $('#form-curso [name=usuario_id]');
  selFiltro.replaceChildren(el('option', { value: '' }, 'Todos'));
  selForm.replaceChildren();
  for (const i of instructores) {
    const inactivo = i.activo === 0;
    selFiltro.append(el('option', { value: i.id }, i.nombre + (inactivo ? ' (inactivo)' : '')));
    // No se pueden asignar cursos nuevos a usuarios inactivos
    selForm.append(el('option', { value: i.id, disabled: inactivo ? 'disabled' : null },
      i.nombre + (i.rol === 'admin' ? ' (admin)' : '') + (inactivo ? ' (inactivo)' : '')));
  }
}

/* ================= Secciones ================= */
function irASeccion(nombre) {
  $$('#secciones button').forEach((b) =>
    b.dataset.seccion === nombre ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  for (const s of ['panel', 'cursos', 'instructores', 'usuarios']) $(`#seccion-${s}`).hidden = s !== nombre;
  if (nombre === 'panel') cargarPanel();
  if (nombre === 'cursos') cargarCursos();
  if (nombre === 'instructores') cargarTarjetas();
  if (nombre === 'usuarios') cargarUsuarios();
}
$$('#secciones button').forEach((b) => b.addEventListener('click', () => irASeccion(b.dataset.seccion)));

async function recargarVista() {
  const actual = $('#secciones [aria-current]')?.dataset.seccion || 'panel';
  irASeccion(actual);
}

/* ================= Panel ================= */
async function cargarPanel() {
  try {
    const [{ resumen, por_municipio }, { cursos }] = await Promise.all([api('/api/cursos/resumen'), api('/api/cursos')]);
    estado.cursosPanel = cursos;
    pintarSaludo(resumen);
    pintarKpis(resumen);
    pintarDona(resumen);
    pintarAprendices(resumen);
    pintarMunicipios(por_municipio);
    pintarProximos(cursos);
  } catch (ex) { aviso(ex.message); }
}

function pintarSaludo(r) {
  const nombre = estado.usuario.nombre.split(/\s+/)[0];
  const nombreBonito = nombre.charAt(0) + nombre.slice(1).toLowerCase();
  $('#saludo-fecha').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#saludo-titulo').textContent = `Hola, ${nombreBonito}`;
  let texto;
  if (!r.total_cursos) {
    texto = esAdmin()
      ? 'Aún no hay cursos registrados. Cuando los instructores registren los suyos, aquí verá el panorama completo.'
      : 'Aún no ha registrado cursos. Empiece con “Registrar curso” y aquí verá su avance.';
  } else if (esAdmin()) {
    texto = `${plural(r.instructores_registrados, 'instructor registrado', 'instructores registrados')}, ${plural(r.en_ejecucion, 'curso en ejecución', 'cursos en ejecución')} y ${plural(r.total_desplazamientos_mes, 'desplazamiento proyectado', 'desplazamientos proyectados')} al mes.`;
  } else {
    texto = `Tiene ${plural(r.en_ejecucion, 'curso en ejecución', 'cursos en ejecución')} y ${plural(r.total_desplazamientos_mes, 'desplazamiento proyectado', 'desplazamientos proyectados')} al mes.`;
  }
  $('#saludo-texto').textContent = texto;
}

function pintarKpis(r) {
  const kpi = (ico, valor, etiqueta, extra = {}) =>
    el('dl', { class: `kpi${extra.destacado ? ' destacado' : ''}`, style: extra.style },
      icono(ico), el('dd', {}, valor), el('dt', {}, etiqueta));
  const items = [
    esAdmin() && kpi('users', num(r.instructores_registrados), 'Instructores registrados', { destacado: true }),
    kpi('play', num(r.en_ejecucion), 'Cursos en ejecución', { destacado: !esAdmin() }),
    kpi('calendar', num(r.planeados), 'Cursos planeados', { style: '--kpi-bg:var(--planeado);--kpi-c:var(--planeado-t)' }),
    kpi('check', num(r.finalizados), 'Cursos finalizados', { style: '--kpi-bg:var(--finalizado);--kpi-c:var(--finalizado-t)' }),
    kpi('cap', num(r.total_matriculados), 'Aprendices matriculados'),
    kpi('route', num(r.total_desplazamientos_mes), 'Desplazamientos al mes', { style: '--kpi-bg:var(--suspendido);--kpi-c:var(--suspendido-t)' }),
  ].filter(Boolean);
  $('#kpis').replaceChildren(...items);
}

function pintarDona(r) {
  const datos = [
    ['Planeado', r.planeados], ['En ejecución', r.en_ejecucion], ['Finalizado', r.finalizados],
    ['Suspendido', r.suspendidos], ['Cancelado', r.cancelados],
  ];
  const total = r.total_cursos || 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 42 42'); svg.setAttribute('class', 'dona');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Cursos por estado: ${datos.map(([e, n]) => `${e} ${n}`).join(', ')}`);
  const circ = (cls, color) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 21); c.setAttribute('cy', 21); c.setAttribute('r', 15.915);
    if (cls) c.setAttribute('class', cls);
    if (color) c.style.stroke = color;
    return c;
  };
  svg.append(circ('pista'));
  let acumulado = 0;
  for (const [e, n] of datos) {
    if (!n || !total) continue;
    const pct = (n / total) * 100;
    const c = circ(null, `var(${COLOR_ESTADO[e][0]})`);
    c.setAttribute('stroke-dasharray', '0 100');
    c.setAttribute('stroke-dashoffset', String(25 - acumulado));
    svg.append(c);
    requestAnimationFrame(() => requestAnimationFrame(() => c.setAttribute('stroke-dasharray', `${Math.max(pct - 0.6, 0.1)} ${100 - pct + 0.6}`)));
    acumulado += pct;
  }
  const t1 = document.createElementNS(NS, 'text'); t1.setAttribute('x', 21); t1.setAttribute('y', 22.5); t1.setAttribute('class', 'total'); t1.textContent = num(total);
  const t2 = document.createElementNS(NS, 'text'); t2.setAttribute('x', 21); t2.setAttribute('y', 27); t2.setAttribute('class', 'lbl'); t2.textContent = total === 1 ? 'curso' : 'cursos';
  svg.append(t1, t2);

  const leyenda = el('ul', { class: 'leyenda' }, datos.map(([e, n]) =>
    el('li', {}, el('i', { style: `background:var(${COLOR_ESTADO[e][0]})` }), e, el('b', {}, num(n)))));
  $('#grafico-estados').replaceChildren(svg, leyenda);
}

function pintarAprendices(r) {
  const cont = $('#grafico-aprendices');
  const max = Math.max(r.total_matriculados, 1);
  const cul = r.culminacion;
  cont.replaceChildren(el('div', { class: 'aprendices' },
    el('div', { class: 'cifras' },
      el('div', {}, el('b', {}, num(r.total_matriculados)), el('span', {}, 'Matriculados')),
      el('div', {}, el('b', {}, num(r.total_terminaron)), el('span', {}, 'Se certificaron')),
      el('div', {}, el('b', {}, cul === null ? '—' : `${cul.toLocaleString('es-CO')} %`), el('span', {}, 'Tasa de certificación'))),
    el('div', { class: 'barras' },
      el('div', { class: 'barra-fila' }, el('span', { class: 'nombre' }, 'Matriculados'), carril(100 * r.total_matriculados / max, 'var(--planeado-s)'), el('span', { class: 'valor' }, num(r.total_matriculados))),
      el('div', { class: 'barra-fila' }, el('span', { class: 'nombre' }, 'Certificados'), carril(100 * r.total_terminaron / max, 'var(--verde)'), el('span', { class: 'valor' }, num(r.total_terminaron)))),
    el('div', { class: 'medidor' },
      el('p', {}, cul === null
        ? 'La tasa de certificación aparece cuando haya cursos finalizados con matriculados y certificados diligenciados.'
        : el('span', {}, 'De cada 100 aprendices en cursos finalizados, ', el('strong', {}, `${Math.round(cul)} se certificaron`), '.'))),
  ));
}

function pintarMunicipios(lista) {
  const cont = $('#grafico-municipios');
  if (!lista.length) { cont.replaceChildren(el('p', { class: 'vacio-mini' }, 'Aparecerá cuando registre cursos con municipio y desplazamientos.')); return; }
  const max = Math.max(...lista.map((m) => m.desplazamientos), 1);
  cont.replaceChildren(el('div', { class: 'barras' }, lista.map((m) =>
    el('div', { class: 'barra-fila', title: `${m.municipio}: ${plural(m.cursos, 'curso', 'cursos')}` },
      el('span', { class: 'nombre' }, m.municipio),
      carril(100 * m.desplazamientos / max, 'var(--verde-hondo)'),
      el('span', { class: 'valor' }, num(m.desplazamientos))))));
}

function pintarProximos(cursos) {
  const hoy = hoyISO();
  const lista = cursos
    .filter((c) => c.estado === 'En ejecución' && c.fecha_fin && c.fecha_fin >= hoy)
    .sort((a, b) => a.fecha_fin.localeCompare(b.fecha_fin))
    .slice(0, 5);
  const cont = $('#proximos');
  if (!lista.length) { cont.replaceChildren(el('p', { class: 'vacio-mini' }, 'No hay cursos en ejecución con fecha de terminación pendiente.')); return; }
  cont.replaceChildren(el('ul', { class: 'proximos' }, lista.map((c) => {
    const faltan = dias(hoy, c.fecha_fin);
    const pct = avance(c) ?? 0;
    return el('li', {},
      el('div', { class: 'fila' },
        el('strong', {}, c.programa),
        el('span', {}, icono('clock'), faltan === 0 ? 'Termina hoy' : `Faltan ${plural(faltan, 'día', 'días')}`)),
      carril(pct, faltan <= 7 ? 'var(--suspendido-s)' : 'var(--verde)'),
      el('small', {}, `${esAdmin() ? c.instructor + ' · ' : ''}${c.municipio} · ${pct} % del periodo`));
  })));
}

/* ================= Cursos ================= */
function parametrosFiltro() {
  const p = new URLSearchParams();
  for (const [k, v] of new FormData($('#filtros'))) if (v) p.set(k, v);
  return p.toString();
}

async function cargarCursos() {
  const qs = parametrosFiltro();
  const sufijo = qs ? `?${qs}` : '';
  $('#btn-exportar').href = '/api/cursos/exportar.csv' + sufijo;
  try {
    const [{ cursos }, { resumen }] = await Promise.all([api('/api/cursos' + sufijo), api('/api/cursos/resumen' + sufijo)]);
    estado.cursos = cursos;
    pintarResumenFiltro(resumen);
    pintarCursos();
  } catch (ex) { aviso(ex.message); }
}

function pintarResumenFiltro(r) {
  const items = [
    ['Cursos', r.total_cursos], ['En ejecución', r.en_ejecucion], ['Finalizados', r.finalizados],
    ['Planeados', r.planeados], ['Matriculados', r.total_matriculados], ['Certificados', r.total_terminaron],
    ['Desplaz./mes', r.total_desplazamientos_mes],
  ];
  $('#resumen').replaceChildren(...items.map(([t, v]) => el('div', {}, el('dt', {}, t), el('dd', {}, num(v)))));
}

function pintarCursos() {
  const tbody = $('#tabla-cursos tbody');
  const vacio = $('#tabla-vacia');
  tbody.replaceChildren();
  if (!estado.cursos.length) {
    const filtrado = parametrosFiltro() !== '';
    vacio.hidden = false;
    vacio.replaceChildren(icono(filtrado ? 'search' : 'book'), el('p', {}, filtrado
      ? 'Ningún curso coincide con los filtros. Pruebe con otros o límpielos.'
      : 'Todavía no hay cursos registrados. Use “Registrar curso” para agregar el primero.'));
    return;
  }
  vacio.hidden = true;

  for (const c of estado.cursos) {
    const pct = avance(c);
    const cul = culminacion(c);
    const colorAvance = c.estado === 'Suspendido' || c.estado === 'Cancelado'
      ? `var(${COLOR_ESTADO[c.estado][0]})` : 'var(--verde)';
    tbody.append(el('tr', {},
      el('td', {}, c.instructor),
      el('td', { class: 'programa' }, c.programa),
      el('td', { class: 'municipio' }, c.municipio),
      el('td', { class: 'horario' }, c.horario || ''),
      el('td', { class: 'dias' }, c.dias || ''),
      el('td', { class: 'col-estado' }, el('span', { class: 'estado', dataset: { e: c.estado } }, c.estado)),
      el('td', {}, fechaCorta(c.fecha_inicio)),
      el('td', {}, fechaCorta(c.fecha_fin)),
      el('td', { class: 'col-avance' }, pct === null ? el('small', { style: 'color:var(--tinta-suave)' }, 'Sin fechas')
        : el('div', { class: 'avance' }, carril(pct, colorAvance), el('small', {}, `${pct} %`))),
      el('td', { class: 'num' }, c.matriculados ?? ''),
      el('td', { class: 'num' }, c.terminaron ?? ''),
      el('td', { class: 'num' }, cul === null ? '' : `${cul} %`),
      el('td', { class: 'novedad' }, c.novedades || ''),
      el('td', { class: 'num' }, c.desplazamientos_mes ?? ''),
      el('td', { class: 'proy' }, c.proyeccion_mensual),
      el('td', { class: 'acciones-fila' },
        el('button', { class: 'btn-icono', title: 'Editar', 'aria-label': `Editar ${c.programa}`, onclick: () => abrirCurso(c) }, icono('edit')),
        el('button', { class: 'btn-icono peligro', title: 'Eliminar', 'aria-label': `Eliminar ${c.programa}`, onclick: () => eliminarCurso(c) }, icono('trash'))),
    ));
  }
  etiquetarTabla($('#tabla-cursos'));
}

let filtroTimer;
$('#filtros').addEventListener('input', () => { clearTimeout(filtroTimer); filtroTimer = setTimeout(cargarCursos, 300); });
$('#filtros').addEventListener('reset', () => setTimeout(cargarCursos, 0));
$('#filtros').addEventListener('submit', (e) => e.preventDefault());

/* ================= Instructores (admin) ================= */
async function cargarTarjetas() {
  try {
    const { instructores } = await api('/api/cursos/por-instructor');
    estado.tarjetas = instructores;
    pintarTarjetas();
  } catch (ex) { aviso(ex.message); }
}

function pintarTarjetas() {
  const q = $('#buscar-instructor').value.trim().toLowerCase();
  const lista = estado.tarjetas.filter((i) => !q || i.nombre.toLowerCase().includes(q) || (i.municipios || '').toLowerCase().includes(q));
  const cont = $('#tarjetas-instructores');
  if (!lista.length) {
    cont.replaceChildren(el('div', { class: 'vacio' }, icono('users'), el('p', {}, q
      ? 'Ningún instructor coincide con la búsqueda.'
      : 'Todavía no hay instructores registrados. Comparta el enlace de la web para que creen su cuenta.')));
    return;
  }
  cont.replaceChildren(...lista.map((i) => {
    const pct = i.matric_finalizados ? Math.round((i.term_finalizados / i.matric_finalizados) * 100) : null;
    const chip = (n, e, uno, varios) => (n ? el('span', { class: 'estado', dataset: { e } }, `${n} ${n > 1 ? varios : uno}`) : null);
    return el('article', { class: `tarjeta${i.activo === 0 ? ' tarjeta-inactiva' : ''}` },
      el('header', {}, avatar(i.nombre), el('div', {}, el('strong', {}, i.nombre), el('span', {}, i.email)),
        i.activo === 0 ? el('span', { class: 'insignia inactivo' }, 'Inactivo') : null),
      i.cursos
        ? el('div', { class: 'chips' },
            chip(i.en_ejecucion, 'En ejecución', 'en ejecución', 'en ejecución'),
            chip(i.planeados, 'Planeado', 'planeado', 'planeados'),
            chip(i.finalizados, 'Finalizado', 'finalizado', 'finalizados'),
            chip(i.suspendidos, 'Suspendido', 'suspendido', 'suspendidos'),
            chip(i.cancelados, 'Cancelado', 'cancelado', 'cancelados'))
        : el('p', { class: 'sin-cursos' }, 'Aún no registra cursos.'),
      el('div', { class: 'datos' },
        el('div', {}, el('b', {}, num(i.cursos)), el('span', {}, 'Cursos')),
        el('div', {}, el('b', {}, num(i.matriculados)), el('span', {}, 'Aprendices')),
        el('div', {}, el('b', {}, num(i.desplazamientos)), el('span', {}, 'Despl./mes'))),
      pct !== null ? el('div', { class: 'avance' }, carril(pct), el('small', {}, `Cursos finalizados: ${num(i.term_finalizados)} de ${num(i.matric_finalizados)} aprendices se certificaron (${pct} %)`)) : null,
      i.municipios ? el('p', { class: 'municipios' }, icono('pin'), i.municipios.split(',').join(', ')) : null,
      i.cursos ? el('button', { class: 'btn btn-secundario', onclick: () => verCursosDe(i.id) }, icono('list'), 'Ver cursos') : null,
    );
  }));
}
$('#buscar-instructor').addEventListener('input', pintarTarjetas);

function verCursosDe(id) {
  $('#filtros').reset();
  $('#filtros [name=instructor]').value = id;
  irASeccion('cursos');
}

/* ================= Formulario de curso ================= */
const formCurso = $('#form-curso');
let cursoEditando = null;

function abrirCurso(curso = null) {
  cursoEditando = curso;
  formCurso.reset();
  $('.error', formCurso).textContent = '';
  $('#dialogo-titulo').textContent = curso ? 'Editar curso' : 'Registrar curso';
  $('#btn-guardar').textContent = curso ? 'Guardar cambios' : 'Guardar curso';

  const f = formCurso.elements;
  $$('option', f.usuario_id).forEach((o) => {
    const inst = estado.instructores.find((i) => String(i.id) === o.value);
    o.disabled = inst?.activo === 0 && !(curso && curso.usuario_id === inst.id);
  });
  f.usuario_id.value = curso ? curso.usuario_id : (Number($('#filtros [name=instructor]').value) || estado.usuario.id);
  for (const k of ['programa', 'municipio', 'horario', 'fecha_inicio', 'fecha_fin', 'matriculados', 'terminaron', 'novedades', 'desplazamientos_mes']) {
    f[k].value = curso?.[k] ?? '';
  }
  const est = curso?.estado || 'Planeado';
  $$('#estados input').forEach((i) => { i.checked = i.value === est; });
  const diasCurso = (curso?.dias || '').split(',').map((d) => d.trim());
  $$('#dias input').forEach((i) => { i.checked = diasCurso.includes(i.value); });
  actualizarProyeccion();
  dialogo.showModal();
  f.programa.focus();
}

function actualizarProyeccion() {
  const v = proyeccion(formCurso.elements.desplazamientos_mes.value);
  $('#proyeccion').replaceChildren(...(v ? [icono('route'), v] : ['—']));
}
formCurso.elements.desplazamientos_mes.addEventListener('input', actualizarProyeccion);

function validarEnCliente(d) {
  if (!d.programa.trim()) return 'Escriba el programa o curso que orienta.';
  if (!d.municipio.trim()) return 'Escriba el municipio.';
  if (!d.estado) return 'Seleccione el estado del curso.';
  if (d.fecha_inicio && d.fecha_fin && d.fecha_fin < d.fecha_inicio) return 'La fecha de terminación no puede ser anterior a la fecha de inicio.';
  if (d.matriculados !== '' && d.terminaron !== '' && Number(d.terminaron) > Number(d.matriculados))
    return 'Los aprendices que se certificaron no pueden superar a los matriculados.';
  return '';
}

formCurso.addEventListener('submit', async (e) => {
  e.preventDefault();
  const datos = Object.fromEntries(new FormData(formCurso));
  datos.dias = $$('#dias input:checked').map((i) => i.value);
  datos.estado = $('#estados input:checked')?.value || '';
  const err = $('.error', formCurso);
  const msg = validarEnCliente(datos);
  if (msg) { err.textContent = msg; return; }

  const boton = $('#btn-guardar');
  boton.disabled = true;
  try {
    if (cursoEditando) await api(`/api/cursos/${cursoEditando.id}`, { method: 'PUT', body: datos });
    else await api('/api/cursos', { method: 'POST', body: datos });
    dialogo.close();
    aviso(cursoEditando ? 'Cambios guardados.' : 'Curso guardado.');
    await recargarVista();
  } catch (ex) { err.textContent = ex.message; } finally { boton.disabled = false; }
});
$$('[data-cerrar]', dialogo).forEach((b) => b.addEventListener('click', () => dialogo.close()));
$$('[data-nuevo-curso]').forEach((b) => b.addEventListener('click', () => abrirCurso()));

async function eliminarCurso(c) {
  if (!confirm(`¿Eliminar el curso “${c.programa}” de ${c.instructor}? Esta acción no se puede deshacer.`)) return;
  try {
    await api(`/api/cursos/${c.id}`, { method: 'DELETE', body: {} });
    aviso('Curso eliminado.');
    await recargarVista();
  } catch (ex) { aviso(ex.message); }
}

/* ================= Usuarios (admin) ================= */
async function cargarUsuarios() {
  const tbody = $('#tabla-usuarios tbody');
  try {
    const { usuarios } = await api('/api/admin/usuarios');
    tbody.replaceChildren(...usuarios.map((u) => {
      const sel = el('select', { 'aria-label': `Perfil de ${u.nombre}` },
        el('option', { value: 'docente' }, 'Docente'), el('option', { value: 'admin' }, 'Admin'));
      sel.value = u.rol;
      sel.addEventListener('change', async () => {
        try {
          await api(`/api/admin/usuarios/${u.id}/rol`, { method: 'PATCH', body: { rol: sel.value } });
          aviso(`${u.nombre} ahora es ${sel.value === 'admin' ? 'admin' : 'docente'}.`);
          u.rol = sel.value;
          if (u.id === estado.usuario.id) location.reload();
          else cargarInstructores();
        } catch (ex) { sel.value = u.rol; aviso(ex.message); }
      });
      const soyYo = u.id === estado.usuario.id;
      const activo = u.activo !== 0;
      const boton = el('button', {
        class: `btn btn-secundario btn-chico${activo ? ' peligro' : ''}`,
        disabled: soyYo ? 'disabled' : null,
        title: soyYo ? 'No puede inactivar su propia cuenta' : null,
        onclick: () => cambiarEstado(u, !activo),
      }, activo ? 'Inactivar' : 'Activar');
      return el('tr', { class: activo ? '' : 'fila-inactiva' },
        el('td', { class: 'u-nombre' }, el('span', { style: 'display:inline-flex;align-items:center;gap:.6rem' }, avatar(u.nombre), u.nombre)),
        el('td', { class: 'u-email' }, u.email), el('td', { class: 'num' }, u.cursos),
        el('td', {}, fechaCorta(u.creado_en)), el('td', {}, sel),
        el('td', { class: 'celda-estado' },
          el('span', { class: `insignia ${activo ? 'activo' : 'inactivo'}` }, activo ? 'Activo' : 'Inactivo'),
          boton));
    }));
    etiquetarTabla($('#tabla-usuarios'));
  } catch (ex) { aviso(ex.message); }
}

async function cambiarEstado(u, activo) {
  if (!activo && !confirm(`¿Inactivar a ${u.nombre}? No podrá ingresar a la web hasta que lo reactive. Sus cursos se conservan.`)) return;
  try {
    await api(`/api/admin/usuarios/${u.id}/estado`, { method: 'PATCH', body: { activo } });
    aviso(activo ? `${u.nombre} fue activado.` : `${u.nombre} fue inactivado.`);
    await Promise.all([cargarUsuarios(), cargarInstructores()]);
  } catch (ex) { aviso(ex.message); }
}

/* ================= Arranque ================= */
(async function iniciar() {
  pintarBotonTema();
  const cat = await api('/api/catalogos');
  estado.catalogos = cat;
  const selEstadoF = $('#filtros [name=estado]');
  for (const e of cat.estados) selEstadoF.append(el('option', { value: e }, e));
  $('#estados').replaceChildren(...cat.estados.map((e) => {
    const [s, bg, t] = COLOR_ESTADO[e];
    return el('label', { style: `--c:var(${s});--bg:var(${bg});--t:var(${t})` }, el('input', { type: 'radio', name: 'estado_radio', value: e }), e);
  }));
  $('#dias').replaceChildren(...cat.dias.map((d) => el('label', {}, el('input', { type: 'checkbox', value: d }), d)));
  for (const n of ['fecha_inicio', 'fecha_fin']) { formCurso.elements[n].min = cat.fechaMin; formCurso.elements[n].max = cat.fechaMax; }

  try {
    const { usuario } = await api('/api/auth/yo');
    await entrar(usuario);
  } catch { mostrarAcceso(); }
})();
