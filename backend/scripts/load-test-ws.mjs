import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";

const endpoint = new URL(process.argv[2] ?? "ws://localhost:4000/ws");
const apiBase = process.argv[3] ?? endpoint.origin.replace(/^ws/, "http");
const matchId = "demo";
const clientCount = 50;
const reconnectCount = 10;
const deadline = Date.now() + 90_000;
let failure;
let maxLatency = 0;
let liveDeliveries = 0;

function connect(client) {
  const url = new URL(endpoint);
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(client.cursor));
  const socket = new WebSocket(url, { handshakeTimeout: 10_000 });
  client.socket = socket;
  client.ready = false;
  client.intentionalClose = false;

  socket.on("error", (error) => { failure ??= error; });
  socket.on("close", (code) => {
    if (!client.intentionalClose) failure ??= new Error(`Client ${client.id} closed unexpectedly (${code})`);
  });
  socket.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString());
      if (message.type === "leaderboard" || message.type === "chat" || message.type === "commentary") return;
      if (message.type === "ready") {
        assert.equal(message.seq, client.cursor, `Client ${client.id} ready cursor`);
        client.ready = true;
        return;
      }
      assert.equal(message.type, "ball");
      assert.equal(message.matchId, matchId);
      assert.ok(Number.isSafeInteger(message.cycle) && message.cycle >= 1);
      assert.equal(message.seq, client.cursor + 1, `Client ${client.id} gap, duplicate, or out-of-order ball`);
      client.cursor = message.seq;
      if (client.ready && !client.intentionalClose) {
        assert.ok(Number.isFinite(message.publishedAt), "Live messages must carry the server publish timestamp");
        const latency = Date.now() - message.publishedAt;
        assert.ok(latency >= 0 && latency < 1000, `Client ${client.id} delivery latency ${latency} ms`);
        maxLatency = Math.max(maxLatency, latency);
        liveDeliveries++;
      }
    } catch (error) {
      failure ??= error;
    }
  });
}

async function waitFor(predicate, description) {
  while (!predicate()) {
    if (failure) throw failure;
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`);
    await delay(20);
  }
  if (failure) throw failure;
}

const clients = [];
try {
  const response = await fetch(`${apiBase.replace(/\/$/, "")}/api/matches`, { signal: AbortSignal.timeout(10_000) });
  assert.ok(response.ok, `Match snapshot returned ${response.status}`);
  const { matches } = await response.json();
  const match = matches.find(({ id }) => id === matchId);
  assert.ok(match && Number.isSafeInteger(match.lastSeq), "The demo must be running");
  for (let id = 0; id < clientCount; id++) {
    const client = { id, cursor: match.lastSeq };
    clients.push(client);
    connect(client);
  }
  await waitFor(() => clients.every(({ ready }) => ready), "all 50 subscriptions");
  const allOnlineThrough = Math.max(...clients.map(({ cursor }) => cursor)) + 3;
  await waitFor(() => clients.every(({ cursor }) => cursor >= allOnlineThrough), "fan-out to all 50 clients");

  const reconnecting = clients.slice(0, reconnectCount);
  for (const client of reconnecting) {
    client.intentionalClose = true;
    client.socket.close();
  }
  await waitFor(() => reconnecting.every(({ socket }) => socket.readyState === WebSocket.CLOSED), "10 disconnections");
  const missedThrough = Math.max(...reconnecting.map(({ cursor }) => cursor)) + 3;
  await waitFor(() => clients[reconnectCount].cursor >= missedThrough, "three deliveries while clients are offline");
  for (const client of reconnecting) connect(client);
  await waitFor(() => clients.every(({ ready, cursor }) => ready && cursor >= missedThrough), "ordered reconnect replay");
  const finalSeq = Math.max(...clients.map(({ cursor }) => cursor)) + 3;
  await waitFor(() => clients.every(({ cursor }) => cursor >= finalSeq), "fan-out after reconnect");
  assert.ok(liveDeliveries >= clientCount * 6);
  console.log(`${clientCount} clients, ${reconnectCount} reconnects, ${liveDeliveries} live deliveries. Maximum latency ${maxLatency} ms. No gaps or duplicates.`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const client of clients) {
    client.intentionalClose = true;
    client.socket?.terminate();
  }
}
