import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";

const { Pool } = pg;

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("Missing DATABASE_URL environment variable.");
    process.exit(1);
  }

  const useSsl =
    process.env.DATABASE_SSL === "true" ||
    /sslmode=require/i.test(connectionString);

  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const sqlPath = resolve(import.meta.dirname, "..", "sql", "001_init.sql");
    const sql = await readFile(sqlPath, "utf8");
    await pool.query(sql);
    console.log("Migration complete: applied sql/001_init.sql");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
