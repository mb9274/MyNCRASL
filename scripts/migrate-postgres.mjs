import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { DatabaseSync } from "node:sqlite";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const { Client } = pg;
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) throw new Error("Set DIRECT_URL or DATABASE_URL_UNPOOLED to Neon's direct PostgreSQL connection string.");
if (!connectionString.startsWith("postgres://") && !connectionString.startsWith("postgresql://")) {
  throw new Error("DIRECT_URL must be a PostgreSQL connection string, not a Neon Data API URL.");
}
const here = path.dirname(fileURLToPath(import.meta.url));
const sql = await fs.readFile(path.join(here, "..", "src", "lib", "schema.sql"), "utf8");
const migrationsDir = path.join(here, "migrations");
const migrationFiles = (await fs.readdir(migrationsDir).catch(() => []))
  .filter((file) => file.endsWith(".sql"))
  .sort();
const sourcePath = process.env.MYNCRA_DB_PATH || path.join(process.cwd(), "data", "myncra.db");
const sourceExists = await fs.stat(sourcePath).then(() => true).catch(() => false);
const client = new Client({ connectionString });
const tables = [
  "users", "offices", "verification_codes", "sessions", "applications", "application_events",
  "documents", "appointments", "notifications", "audit_logs", "notification_outbox",
  "whatsapp_messages", "overseas_arrangements", "voice_messages",
];
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query(sql);
  for (const file of migrationFiles) {
    const migrationSql = await fs.readFile(path.join(migrationsDir, file), "utf8");
    await client.query(migrationSql);
  }
  let copied = 0;
  if (sourceExists) {
    const source = new DatabaseSync(sourcePath, { readOnly: true });
    try {
      const available = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
      for (const table of tables) {
        if (!available.has(table)) continue;
        const rows = source.prepare(`SELECT * FROM "${table}"`).all();
        if (rows.length === 0) continue;
        const columns = Object.keys(rows[0]);
        const columnSql = columns.map((column) => `"${column}"`).join(",");
        const placeholders = columns.map((_, index) => `$${index + 1}`).join(",");
        const insert = `INSERT INTO "${table}" (${columnSql}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
        for (const row of rows) {
          const values = columns.map((column) => {
            const value = row[column];
            return value instanceof Uint8Array ? Buffer.from(value) : value;
          });
          const result = await client.query(insert, values);
          copied += result.rowCount ?? 0;
        }
      }
    } finally { source.close(); }
  }
  await client.query("COMMIT");
  console.log(`Neon schema is ready. Imported ${copied} rows${sourceExists ? ` from ${path.basename(sourcePath)}` : " (no local SQLite file found)"}.`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally { await client.end(); }
