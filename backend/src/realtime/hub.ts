import type { Server } from "node:http";
import type { Pool } from "pg";
import { WebSocket, WebSocketServer } from "ws";
import { ballColumns } from "../db/columns.ts";
import type { CommentaryUpdate } from "../services/commentary.ts";
import type { BallPublisher } from "../services/ingestBall.ts";
import { countsAsWicket } from "../services/computeScoreboard.ts";
import type { Ball, ChatMessage } from "../types.ts";
import { DeliveryStream } from "./deliveryStream.ts";

const MAX_QUEUED_BYTES = 2 * 1024 * 1024;
const MAX_PENDING_DELIVERIES = 1_000;

export function attachHub(server: Server, pool: Pool) {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  const rooms = new Map<string, Map<WebSocket, DeliveryStream>>();
  const alive = new Set<WebSocket>();
  const replays = new Set<Promise<void>>();
  let stopping = false;

  function send(socket: WebSocket, message: object) {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > MAX_QUEUED_BYTES) {
      socket.close(1013, "Reconnect to catch up");
      return;
    }
    socket.send(JSON.stringify(message));
  }

  function sendToLiveRoom(matchId: string, message: object) {
    for (const [socket, stream] of rooms.get(matchId) ?? []) {
      if (stream.isLive) send(socket, message);
    }
  }

  async function replay(socket: WebSocket, stream: DeliveryStream, matchId: string, since: number) {
    const match = await pool.query("SELECT id FROM matches WHERE id = $1", [matchId]);
    if (socket.readyState !== WebSocket.OPEN) return;
    if (!match.rowCount) {
      socket.close(4404, "Match not found");
      return;
    }
    const { rows } = await pool.query<Ball>(
      `SELECT ${ballColumns} FROM balls WHERE match_id = $1 AND seq > $2::bigint ORDER BY seq ASC`,
      [matchId, since],
    );
    if (socket.readyState !== WebSocket.OPEN) return;
    // Keep replay flush, buffered delivery drain, and live transition in one JS turn.
    stream.finishReplay(rows, () => send(socket, { type: "ready", seq: stream.lastSeq }));
  }

  wss.on("connection", (socket, req) => {
    socket.on("error", (error) => console.error("WebSocket client error", error));
    if (stopping) {
      socket.close(1001, "Server shutting down");
      return;
    }
    const params = new URL(req.url ?? "/", "http://localhost").searchParams;
    const matchId = params.get("matchId")?.trim();
    const rawSince = params.get("since") ?? "0";
    const since = Number(rawSince);
    if (!matchId || params.getAll("matchId").length !== 1 || params.getAll("since").length > 1 ||
        !/^\d+$/.test(rawSince) || !Number.isSafeInteger(since) || params.has("token")) {
      socket.close(1008, "Invalid subscription");
      return;
    }

    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    const stream = new DeliveryStream(since, ({ ball, publishedAt }) => {
      send(socket, { ...ball, type: "ball", wicket: countsAsWicket(ball), publishedAt });
    }, () => socket.close(1013, "Reconnect to catch up"));
    const room = rooms.get(matchId) ?? new Map<WebSocket, DeliveryStream>();
    rooms.set(matchId, room);
    room.set(socket, stream);
    socket.once("close", () => {
      alive.delete(socket);
      room.delete(socket);
      if (!room.size) rooms.delete(matchId);
    });

    const task = replay(socket, stream, matchId, since).catch((error: unknown) => {
      console.error("WebSocket replay failed", error);
      socket.close(1011, "Replay failed");
    }).finally(() => { replays.delete(task); });
    replays.add(task);
  });

  wss.on("error", (error) => console.error("WebSocket server error", error));
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (!alive.delete(socket)) {
        socket.terminate();
        continue;
      }
      socket.ping();
    }
  }, 30_000);
  heartbeat.unref();

  return {
    publish: ((ball, leaderboard) => {
      const publishedAt = Date.now();
      for (const stream of rooms.get(ball.matchId)?.values() ?? []) {
        // The stream discards deliveries already seen during replay.
        stream.publish({ ball, publishedAt });
        if (stream.bufferedCount > MAX_PENDING_DELIVERIES) {
          stream.closeForBacklog();
        }
      }
      if (leaderboard) sendToLiveRoom(ball.matchId, { type: "leaderboard", ...leaderboard });
    }) satisfies BallPublisher,
    publishChat(message: ChatMessage) {
      sendToLiveRoom(message.matchId, { type: "chat", matchId: message.matchId, message });
    },
    publishCommentary(update: CommentaryUpdate) {
      sendToLiveRoom(update.matchId, { type: "commentary", ...update });
    },
    async close() {
      stopping = true;
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1001, "Server shutting down");
      const terminate = setTimeout(() => {
        for (const socket of wss.clients) socket.terminate();
      }, 500).unref();
      try {
        await new Promise<void>((resolve, reject) => wss.close((error) => error ? reject(error) : resolve()));
        await Promise.all(replays);
      } finally {
        clearTimeout(terminate);
      }
    },
  };
}
