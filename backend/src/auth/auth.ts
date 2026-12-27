import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import type { Pool } from "pg";

export type Role = "fan" | "admin";
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export const userColumns = "id, email, name, role";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAuth(pool: Pool, secret: string) {
  if (!secret.trim()) throw new Error("JWT_SECRET is required.");

  function issueToken(user: User) {
    return jwt.sign({}, secret, { algorithm: "HS256", subject: user.id, expiresIn: "7d" });
  }

  function verifyToken(token: string): string | null {
    try {
      const claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
      return typeof claims === "object" && typeof claims.sub === "string" &&
        typeof claims.exp === "number" && uuid.test(claims.sub) ? claims.sub : null;
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return null;
      throw error;
    }
  }

  function verifyAuthorization(header?: string): string | null {
    const token = /^Bearer ([^\s]+)$/i.exec(header ?? "")?.[1];
    return token ? verifyToken(token) : null;
  }

  const requireAuth: RequestHandler = async (req, res, next) => {
    const id = verifyAuthorization(req.get("Authorization"));
    const user = id ? (await pool.query<User>(`SELECT ${userColumns} FROM users WHERE id = $1`, [id])).rows[0] : null;
    if (!user) {
      res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "Authentication required" });
      return;
    }
    res.locals.user = user;
    next();
  };

  return { issueToken, verifyToken, verifyAuthorization, requireAuth };
}

export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (res.locals.user?.role !== role) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  };
}
