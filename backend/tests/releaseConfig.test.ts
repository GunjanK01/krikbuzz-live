import assert from "node:assert/strict";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { test } from "node:test";
import type { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { setupDatabase } from "../src/db/setup.ts";

const pool = {} as Pool;

test("proxy trust is off by default and accepts only a finite positive hop count", () => {
  for (const [input, expected] of [
    [undefined, false], ["", false], ["   ", false], ["0", false], ["false", false],
    ["-1", false], ["1.5", false], ["Infinity", false], ["9007199254740992", false],
    ["1", 1], [" TRUE ", 1], ["2", 2],
  ] as const) {
    const app = createApp(pool, { jwtSecret: "test-only", trustProxy: input });
    assert.equal(app.get("trust proxy"), expected);
  }
});

test("one trusted hop ignores spoofed addresses farther left in the forwarded chain", () => {
  for (const [setting, expected] of [[undefined, "127.0.0.1"], ["true", "198.51.100.1"]] as const) {
    const app = createApp(pool, { jwtSecret: "test-only", trustProxy: setting });
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", { value: "127.0.0.1" });
    const request = new IncomingMessage(socket);
    Object.setPrototypeOf(request, app.request);
    request.headers["x-forwarded-for"] = "203.0.113.1, 198.51.100.1";
    assert.equal(Reflect.get(request, "ip"), expected);
    socket.destroy();
  }
});

test("the source setup loads the adjacent idempotent schema and submits it in one transaction", async () => {
  const commands: string[] = [];
  const fakePool = {
    connect: async () => ({
      query: async (sql: string) => { commands.push(sql); },
      release() {},
    }),
  } as unknown as Pool;
  await setupDatabase(fakePool);
  assert.equal(commands.length, 3);
  assert.equal(commands[0], "BEGIN");
  for (const table of ["matches", "balls", "users", "predictions", "chat_messages"]) {
    assert.ok(commands[1].includes(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(commands[1], /ADD COLUMN IF NOT EXISTS commentary text/);
  assert.equal(commands[2], "COMMIT");
});
