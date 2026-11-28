# Sistema de reservas para centro médico

Aplicación web en español para una clínica en Bolivia: landing editable, reserva de citas por especialidad, pago por QR bancario con validación manual y panel administrativo.

## Qué incluye

- **Landing pública**: especialidades, doctores, galería, consulta de cita por código y correo.
- **Reserva en 3 pasos**: el paciente elige especialidad, fecha y hora; el pago es opcional al reservar. Sin comprobante la cita queda "pendiente de pago" y puede adjuntarlo después con su código.
- **Cancelación automática** de reservas sin pago pasado un plazo configurable (por defecto 24 h; 0 la desactiva).
- **Panel administrativo** (login con Google): citas y comprobantes, especialidades y horarios, doctores, galería, nombre, logo, paleta y datos de pago.
- **Notificaciones**: correo automático por SMTP al reservar, al confirmar y al cancelar; botón de WhatsApp (`wa.me`) para avisar al paciente.
- Zona horaria `America/La_Paz`, moneda BOB, teléfonos bolivianos (8 dígitos).

## Stack

React 19 + Vite + Tailwind 4 · Express · PostgreSQL 16 con Drizzle ORM · Firebase Auth (solo inicio de sesión) · Nodemailer · Docker.

## Requisitos

Node.js 22 o superior, Docker con Docker Compose.

## Desarrollo local

```bash
npm install
cp .env.example .env        # completa los valores (ver tabla)
docker compose up -d postgres
npm run db:migrate          # aplica migraciones y crea el usuario de la app
npm run dev                 # http://localhost:3000
```

El panel está en `/admin`. Firebase solo permite iniciar sesión desde `localhost` o desde dominios autorizados; para ver el panel desde otra máquina usa un túnel SSH: `ssh -L 3000:localhost:3000 usuario@servidor`.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME` | Conexión a PostgreSQL |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | Administrador de la base (solo migraciones) |
| `SQL_USER`, `SQL_PASSWORD` | Usuario de la aplicación (solo lee/escribe datos); se crea solo con `db:migrate` |
| `ADMIN_EMAIL` | Correo de Google (verificado) que será administrador |
| `CLINIC_TIMEZONE` | Por defecto `America/La_Paz` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Correo saliente. Con Gmail: verificación en dos pasos y "contraseña de aplicación" |
| `TRUST_PROXY` | Número de proxies delante de la app (1 con Cloudflare/nginx) |

`.env` nunca se sube a git.

## Firebase (gratis, plan Spark)

1. Crea un proyecto en https://console.firebase.google.com
2. Authentication → Método de acceso → activa **Google**.
3. Configuración del proyecto → Tus apps → registra una app **Web** y copia su configuración en `firebase-applet-config.json` (JSON válido, con comillas dobles).
4. Authentication → Configuración → **Dominios autorizados**: agrega tu dominio (no acepta direcciones IP).

## Producción con Docker

```bash
docker compose up -d --build
curl localhost:3000/api/health
```

Al arrancar, el contenedor aplica las migraciones pendientes. Publícalo detrás de HTTPS (por ejemplo, Cloudflare Tunnel) y define `TRUST_PROXY=1`.

## Base de datos

- Cambiar el esquema: edita `src/db/schema.ts`, luego `npm run db:generate` y `npm run db:migrate`.
- Respaldo: `./scripts/backup.sh` guarda un `.sql.gz` en `backups/` (conserva 14 días). Programado con cron a diario.
- Restaurar: `zcat backups/ARCHIVO.sql.gz | docker compose exec -T postgres psql -U clinic_admin -d clinic_reservas`
- Copia los respaldos fuera del servidor periódicamente.

## Antes de abrir al público

- En Configuración: nombre, logo, dirección, teléfono, **QR y datos bancarios reales**. El seed trae datos de ejemplo.
- Revisa las especialidades, tarifas, doctores y horarios de ejemplo.
- Prueba una reserva completa y la llegada del correo.

## Seguridad

- Rutas de administración verifican el token de Firebase y el rol en el servidor; solo `ADMIN_EMAIL` con correo verificado obtiene rol admin.
- Limite de intentos en reservas y consulta de citas, cabeceras de seguridad (helmet).
- Los comprobantes se guardan en la base de datos y solo los sirve el endpoint de administración.
