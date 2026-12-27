import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { json, Router } from "express";
import type { Pool } from "pg";
import { type User, userColumns } from "../auth/auth.ts";
import { normalizeEmail, validPassword, validSignupPassword } from "../auth/credentials.ts";

const COST = 12;
// A missing account still goes through a bcrypt comparison.
const dummyHash = "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5DsGMlY1VKhO50fZ8f8cy9k9.EiXOsK";

export function authRouter(pool: Pool, issueToken: (user: User) => string) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.use(json());

  router.post("/signup", async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password: unknown = req.body?.password;
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!email || !validSignupPassword(password) || !name || name.length > 100) {
      res.status(400).json({ error: "Enter a valid email, name (up to 100 characters), and password (at least 8 characters and up to 72 UTF-8 bytes)." });
      return;
    }
    const { rows: [user] } = await pool.query<User>(
      `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, $3, $4, 'fan')
       ON CONFLICT (email) DO NOTHING RETURNING ${userColumns}`,
      [randomUUID(), email, await bcrypt.hash(password, COST), name],
    );
    if (!user) {
      res.status(409).json({ error: "An account already exists for that email" });
      return;
    }
    res.status(201).json({ token: issueToken(user), user });
  });

  router.post("/login", async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password: unknown = req.body?.password;
    if (!email || !validPassword(password)) {
      res.status(400).json({ error: "Enter a valid email and password (up to 72 UTF-8 bytes)." });
      return;
    }
    const { rows: [account] } = await pool.query<User & { password_hash: string }>(
      `SELECT ${userColumns}, password_hash FROM users WHERE email = $1`, [email],
    );
    const matches = await bcrypt.compare(password, account?.password_hash ?? dummyHash);
    if (!account || !matches) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const { password_hash: _hash, ...user } = account;
    res.json({ token: issueToken(user), user });
  });
  return router;
}
