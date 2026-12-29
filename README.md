# Seguimiento a instructores – SENA Regional Risaralda

Versión web del archivo **Formato dinámico de seguimiento de instructores (EFRA)**, con registro de usuarios y perfiles.

## Qué replica del Excel

| Excel | Web |
|---|---|
| Hoja *Seguimiento instructores*, columnas A–L | Tabla `cursos` (una fila por curso; un instructor puede tener varios) |
| Lista desplegable de **Estado** (Planeado, En ejecución, Finalizado, Suspendido, Cancelado) | Selector con los mismos valores, validado también en el servidor |
| Lista de **Días** | Casillas de selección múltiple (Lunes … Domingo, Variable / según programación) |
| Validación de fechas entre 2020-01-01 y 2035-12-31 | Igual, en cliente y servidor |
| Números enteros ≥ 0 en matriculados, certificados y desplazamientos | Igual |
| Columna M `=IF(L="","",L&" desplazamiento(s)/mes")` | Proyección mensual calculada en vivo en el formulario y en la API |
| Colores condicionales por estado | Etiquetas de estado con los mismos colores |
| Filtros de la tabla (instructor, municipio, estado, fechas) | Barra de filtros + búsqueda libre |
| Hoja *Resumen* (COUNTA, COUNTIF, SUM) | Franja de indicadores que se recalcula con los filtros activos |

Controles adicionales que el Excel no tenía: la fecha de terminación no puede ser anterior a la de inicio, y los aprendices que se certificaron no pueden superar a los matriculados.

## Interfaz

- **Panel:** saludo con resumen del día, indicadores con íconos, gráfico de dona de cursos por estado, aprendices matriculados frente a los que se certificaron con tasa de certificación (solo cursos finalizados), barras de desplazamientos por municipio y lista de cursos próximos a terminar.
- **Cursos:** tabla con filtros, avance de cada curso según sus fechas, porcentaje de certificación y exportación a CSV.
- **Instructores (admin):** tarjetas por instructor con sus cursos por estado, aprendices, desplazamientos, municipios y acceso directo a sus cursos.
- **Usuarios y perfiles (admin):** cambio de rol docente ↔ admin.
- **Modo claro y oscuro:** sigue el sistema operativo y se puede cambiar con el botón de la barra superior.
- Gráficos e íconos hechos con SVG propio: no depende de librerías externas.

## Perfiles

- **Docente** (todo registro nuevo): ve, crea, edita y elimina **solo sus cursos**. Sus indicadores y su CSV solo incluyen sus datos.
- **Admin**: ve y edita los cursos de todos, puede registrar cursos a nombre de cualquier instructor, filtra por instructor y administra perfiles en *Usuarios y perfiles*.

### Usuarios inactivos

En *Usuarios y perfiles* el admin puede **inactivar** o **activar** a cualquier usuario:

- Un usuario inactivo no puede iniciar sesión; ve el mensaje "Su cuenta está inactiva…". Si tenía la sesión abierta, se cierra en su siguiente acción.
- Sus cursos se conservan y el admin los sigue viendo y editando, pero no se le pueden asignar cursos nuevos.
- No cuenta en "Instructores registrados".
- Un admin no puede inactivarse a sí mismo y siempre debe quedar al menos un admin activo.
- Las bases de datos creadas con versiones anteriores se actualizan solas al arrancar (se agrega la columna `activo`).

La restricción se aplica en el servidor (cada consulta SQL filtra por el usuario cuando es docente); un docente que pida un curso ajeno recibe 404. El perfil se lee de la base de datos en cada petición, así que un cambio de rol aplica de inmediato.

## Publicar en Netlify

El proyecto ya trae `netlify.toml`:

- La interfaz (`public/`) la sirve la CDN de Netlify.
- La API corre como la función `netlify/functions/api.mjs` (la misma app Express, con `serverless-http`), publicada en la ruta `/api/*`.
- La base de datos es **Netlify Database** (Postgres). Se crea sola en el primer despliegue porque el proyecto incluye el paquete `@netlify/database`; Netlify pone la conexión en la variable `NETLIFY_DB_URL`. Requiere un plan de Netlify basado en créditos (el plan gratis actual lo es).
- Las tablas se crean solas en la primera petición.

Variables de entorno en Netlify (*Project configuration → Environment variables*):

| Variable | Para qué |
|---|---|
| `ADMIN_EMAILS` | Correo(s) del primer administrador, separados por coma. Al registrarse o iniciar sesión con ese correo, la cuenta queda como admin. |
| `JWT_SECRET` | Recomendado: cadena larga y aleatoria para firmar las sesiones. Si no se define, se deriva de la conexión a la base de datos. |
| `NODE_ENV` | `production` |

Los despliegues de vista previa (*deploy previews*) trabajan sobre una copia de la base de producción, así que pueden contener datos reales.

## Instalar y ejecutar en su computador

Requisitos: Node.js 20.12 o superior.

```bash
npm install
cp .env.example .env        # en Windows: copy .env.example .env
npm start                   # http://localhost:3000
```

Sin configurar nada, los datos se guardan en `data/pglite` con un Postgres embebido (PGlite), sin instalar ni compilar nada. Para usar un Postgres propio, defina `DATABASE_URL` en `.env`.

## Asignar el primer administrador

- **Opción 1 (recomendada, sirve en Netlify y en local):** ponga su correo en `ADMIN_EMAILS` y regístrese o inicie sesión con él.
- **Opción 2 (solo local):** regístrese y ejecute `npm run make-admin -- correo@sena.edu.co` con el servidor **detenido** (Ctrl+C), porque la base embebida no admite dos programas a la vez.

Desde ahí, ese admin puede cambiar perfiles desde la web. El sistema no permite quitar el último administrador.

## Estructura

```
src/
  app.js           App Express: cabeceras de seguridad y rutas
  server.js        Servidor local (npm start)
  db.js            Conexión a Postgres (Netlify Database, DATABASE_URL o PGlite) y esquema
  auth.js          Sesión con cookie httpOnly + JWT, middlewares de rol
  validacion.js    Reglas del Excel y cálculo de la proyección mensual
  catalogos.js     Estados, días y rango de fechas del Excel
  routes/
    auth.js        /api/auth   registro, login, logout, yo
    cursos.js      /api/cursos CRUD, resumen, exportar.csv
    admin.js       /api/admin  usuarios y cambio de perfil
public/            Interfaz (HTML, CSS y JS sin frameworks)
netlify/functions/api.mjs  Función de Netlify (formato moderno, ruta /api/*) que envuelve la app Express
netlify.toml       Configuración de Netlify (publicación, función y redirecciones)
scripts/make-admin.js
```

## API

| Método | Ruta | Quién |
|---|---|---|
| POST | `/api/auth/registro` | Público (crea docente) |
| POST | `/api/auth/login` · `/api/auth/logout` | Público |
| GET | `/api/auth/yo` | Con sesión |
| GET | `/api/cursos?instructor=&buscar=&municipio=&estado=&desde=&hasta=` | Docente: los suyos · Admin: todos |
| GET | `/api/cursos/resumen` (mismos filtros) | Igual |
| GET | `/api/cursos/exportar.csv` (mismos filtros) | Igual |
| POST · PUT · DELETE | `/api/cursos[/:id]` | Docente: los suyos · Admin: todos |
| GET | `/api/admin/usuarios` | Admin |
| PATCH | `/api/admin/usuarios/:id/rol` `{ "rol": "admin" \| "docente" }` | Admin |
| PATCH | `/api/admin/usuarios/:id/estado` `{ "activo": true \| false }` | Admin |

## Despliegue en otros servidores

Funciona en cualquier servidor con Node (VPS, Render, Railway): defina `DATABASE_URL` con un Postgres y ejecute `npm start`. Use HTTPS y `NODE_ENV=production` para que la cookie de sesión viaje solo por conexión segura.
