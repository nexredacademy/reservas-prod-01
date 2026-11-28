import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

function need(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} debe estar definido en el entorno.`);
  return value;
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    host: need('SQL_HOST'),
    port: Number(process.env.SQL_PORT || 5432),
    user: need('SQL_ADMIN_USER'),
    password: need('SQL_ADMIN_PASSWORD'),
    database: need('SQL_DB_NAME'),
    ssl: false,
  },
});
