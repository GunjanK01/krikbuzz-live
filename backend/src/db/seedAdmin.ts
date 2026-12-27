import "dotenv/config";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { Pool } from "pg";
import { normalizeEmail, validPassword } from "../auth/credentials.ts";

const email = normalizeEmail(process.env.ADMIN_EMAIL);
const password = process.env.ADMIN_PASSWORD;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
if (!email || !validPassword(password)) {
  throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (up to 72 UTF-8 bytes).");
}

const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
try {
  await pool.query(
    `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, $3, 'Admin', 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash, updated_at = now()`,
    [randomUUID(), email, await bcrypt.hash(password, 12)],
  );
  console.log("Admin account is ready.");
} finally {
  await pool.end();
}
