import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import type { Pool } from "pg";
import type { Request, Response } from "express";
import { createAuth, requireRole, type User } from "../src/auth/auth.ts";
import { normalizeEmail, validPassword, validSignupPassword } from "../src/auth/credentials.ts";
import { parseDelivery } from "../src/services/deliveryInput.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";

test("normalizes email and bounds bcrypt passwords by UTF-8 bytes", () => {
  assert.equal(normalizeEmail("  FAN@Example.COM "), "fan@example.com");
  assert.equal(normalizeEmail("broken@"), null);
  assert.equal(validPassword("é".repeat(36)), true);
  assert.equal(validPassword("é".repeat(37)), false);
  assert.equal(validPassword("short"), true);
  assert.equal(validSignupPassword(""), false);
  assert.equal(validSignupPassword("1234567"), false);
  assert.equal(validSignupPassword("12345678"), true);
  assert.equal(validSignupPassword("🔒".repeat(7)), false);
  assert.equal(validSignupPassword("é".repeat(36)), true);
  assert.equal(validSignupPassword("é".repeat(37)), false);
});

test("Bearer token verification requires an HS256 signature, UUID subject, and unexpired expiry", () => {
  const secret = "unit-test-signing-secret";
  const pool = {} as Pool;
  assert.throws(() => createAuth(pool, ""), /JWT_SECRET/);
  const auth = createAuth(pool, secret);
  const user = { id: randomUUID(), email: "fan@example.com", name: "Fan", role: "fan" as const };
  const token = auth.issueToken(user);
  assert.equal(auth.verifyToken(token), user.id);
  const payload = jwt.decode(token);
  assert.ok(payload && typeof payload === "object");
  assert.equal(payload.role, undefined);
  assert.equal(payload.exp! - payload.iat!, 7 * 86_400);
  for (const invalid of [
    jwt.sign({}, secret, { subject: user.id, expiresIn: "7d", algorithm: "HS384" }),
    jwt.sign({}, secret, { subject: user.id, expiresIn: -1 }),
    jwt.sign({}, secret, { subject: user.id }),
    jwt.sign({}, "different-test-secret", { subject: user.id, expiresIn: "7d" }),
  ]) assert.equal(auth.verifyToken(invalid), null);
});

test("admin simulation accepts omitted or valid deliveries and rejects invalid values", () => {
  assert.equal(parseDelivery(undefined), undefined);
  assert.equal(parseDelivery({}), undefined);
  assert.deepEqual(parseDelivery({ batRuns: 4, extras: 1, extraType: "no_ball" }),
    { batRuns: 4, extras: 1, extraType: "no_ball", dismissal: null });
  for (const invalid of [
    [], null, { seq: 1 }, { batRuns: 2, extras: -1 },
    { batRuns: 1, extras: 1, extraType: "wide" },
    { batRuns: 0, extras: 1, extraType: "no_ball", dismissal: "caught" },
  ]) assert.equal(parseDelivery(invalid), null);
});

test("test migration rejects pooled and direct URLs targeting the same branch", () => {
  const env = { TEST_DATABASE_URL: "postgres://test@ep-test-pooler.example/db", DIRECT_URL: "postgres://app@ep-other.example/db" };
  assert.equal(getTestDatabaseUrl(env), env.TEST_DATABASE_URL);
  assert.throws(() => getTestDatabaseUrl({ ...env, DIRECT_URL: "postgres://app@ep-test.example/another" }), /separate Neon branch/);
});

test("authorization uses the current database role and rejects deleted users", async () => {
  const user: User = { id: randomUUID(), email: "fan@example.com", name: "Fan", role: "fan" };
  let current: User | undefined = user;
  const pool = {
    query: async (_sql: string, params: string[]) => {
      assert.deepEqual(params, [user.id]);
      return { rows: current ? [current] : [] };
    },
  } as unknown as Pool;
  const auth = createAuth(pool, "unit-test-signing-secret");
  const token = auth.issueToken(user);
  const req = { get: () => `Bearer ${token}` } as unknown as Request;

  async function status() {
    let code = 200;
    const res = {
      locals: {},
      set() { return this; },
      status(value: number) { code = value; return this; },
      json() { return this; },
    } as unknown as Response;
    await auth.requireAuth(req, res, () => requireRole("admin")(req, res, () => {}));
    return code;
  }

  assert.equal(await status(), 403);
  current = { ...user, role: "admin" };
  assert.equal(await status(), 200);
  current = undefined;
  assert.equal(await status(), 401);
});
