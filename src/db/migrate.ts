import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

const dbName = process.env.SQL_DB_NAME;
const adminUser = process.env.SQL_ADMIN_USER;
const appUser = process.env.SQL_USER;
const appPassword = process.env.SQL_PASSWORD;

const pool = new Pool({
  host: process.env.SQL_HOST,
  port: Number(process.env.SQL_PORT || 5432),
  user: adminUser,
  password: process.env.SQL_ADMIN_PASSWORD,
  database: dbName,
});

const IDENT_RE = /^[a-z_][a-z0-9_]{0,62}$/;

// Crea (o actualiza) el usuario de la aplicación: solo lee y escribe datos.
async function ensureAppRole(): Promise<void> {
  if (!appUser || !appPassword || appUser === adminUser) {
    console.warn(
      'ADVERTENCIA: la aplicación usa el usuario administrador de la base de datos. ' +
        'Define SQL_USER y SQL_PASSWORD distintos de SQL_ADMIN_*.'
    );
    return;
  }
  if (!IDENT_RE.test(appUser) || !dbName || !IDENT_RE.test(dbName)) {
    throw new Error('SQL_USER y SQL_DB_NAME deben ser minúsculas, números o guion bajo.');
  }

  const client = await pool.connect();
  try {
    const pw = client.escapeLiteral(appPassword);
    const exists = await client.query('select 1 from pg_roles where rolname = $1', [appUser]);
    await client.query(
      exists.rowCount
        ? `ALTER ROLE ${appUser} LOGIN PASSWORD ${pw}`
        : `CREATE ROLE ${appUser} LOGIN PASSWORD ${pw} NOSUPERUSER NOCREATEDB NOCREATEROLE`
    );
    await client.query(`GRANT CONNECT ON DATABASE ${dbName} TO ${appUser}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${appUser}`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${appUser}`
    );
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${appUser}`);
    // Tablas futuras creadas por migraciones del administrador
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${appUser}`
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${appUser}`
    );
    console.log(`Usuario de aplicación "${appUser}" listo (solo lectura/escritura de datos).`);
  } finally {
    client.release();
  }
}

try {
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  console.log('Migraciones aplicadas.');
  await ensureAppRole();
} finally {
  await pool.end();
}
