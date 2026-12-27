import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { withTransaction } from "../config/db.ts";
import { getTestDatabaseUrl } from "../config/testDatabase.ts";

export async function setupDatabase(pool: Pool) {
  const sql = await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8");
  await withTransaction(pool, async (client) => {
    await client.query(sql);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import("dotenv/config");
  const test = process.argv.includes("--test");
  const connectionString = test ? getTestDatabaseUrl() : process.env.DIRECT_URL ?? process.env.DATABASE_URL_UNPOOLED;
  if (!connectionString) throw new Error("Set DIRECT_URL to the Neon connection string without pooling.");
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
  try {
    await setupDatabase(pool);
    console.log("Database schema and demo match are ready.");
  } finally {
    await pool.end();
  }
}
