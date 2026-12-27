import { randomUUID } from "node:crypto";
import { json, Router, type RequestHandler } from "express";
import type { Pool } from "pg";
import { chatHistoryLimit, parseChatText } from "../services/chatInput.ts";
import { createChatRateLimit } from "../services/chatRateLimit.ts";
import type { ModerateChat } from "../services/moderation.ts";
import type { ChatMessage } from "../types.ts";

// Keep full database timestamp precision and a common UTC representation on both transport paths.
const chatColumns = `c.id, c.match_id AS "matchId", c.user_id AS "userId", u.name AS "userName", c.text,
  to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"`;

export interface ChatOptions {
  moderate: ModerateChat;
  now?: () => number;
  publishChat?: (message: ChatMessage) => void;
}

export function chatRouter(pool: Pool, requireAuth: RequestHandler, options: ChatOptions) {
  const router = Router();
  const retryAfter = createChatRateLimit(options.now);

  router.get("/:id/chat", async (req, res) => {
    const { rows: [history] } = await pool.query<{ messages: ChatMessage[] }>(`
      SELECT recent.messages
      FROM matches m
      CROSS JOIN LATERAL (
        SELECT COALESCE(json_agg(message ORDER BY "createdAt", id), '[]'::json) AS messages
        FROM (
          SELECT ${chatColumns}
          FROM chat_messages c JOIN users u ON u.id = c.user_id
          WHERE c.match_id = m.id
          ORDER BY c.created_at DESC, c.id DESC LIMIT $2
        ) message
      ) recent
      WHERE m.id = $1
    `, [req.params.id, chatHistoryLimit(req.query.limit)]);
    if (!history) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(history);
  });

  router.post("/:id/chat", requireAuth, json(), async (req, res) => {
    const text = parseChatText(req.body?.text);
    if (text === null) {
      res.status(400).json({ error: "Enter a message of 1 to 280 characters." });
      return;
    }
    const matchId = req.params.id;
    const match = await pool.query("SELECT id FROM matches WHERE id = $1", [matchId]);
    if (!match.rowCount) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const userId: string = res.locals.user.id;
    const wait = retryAfter(userId);
    if (wait !== null) {
      res.set("Retry-After", String(wait)).status(429).json({ error: "Too many chat messages. Try again shortly." });
      return;
    }

    let allowed: boolean;
    try {
      allowed = await options.moderate(text);
      if (typeof allowed !== "boolean") throw new Error("Invalid moderator verdict");
    } catch {
      res.status(503).json({ error: "Chat moderation is temporarily unavailable. Try again later." });
      return;
    }
    if (!allowed) {
      res.status(422).json({ error: "This message didn't pass moderation. Edit it and try again." });
      return;
    }

    // This single statement commits before pool.query resolves.
    const { rows: [message] } = await pool.query<ChatMessage>(`
      WITH inserted AS (
        INSERT INTO chat_messages (id, match_id, user_id, text)
        SELECT $1, m.id, u.id, $4 FROM matches m CROSS JOIN users u WHERE m.id = $2 AND u.id = $3
        RETURNING id, match_id, user_id, text, created_at
      )
      SELECT ${chatColumns} FROM inserted c JOIN users u ON u.id = c.user_id
    `, [randomUUID(), matchId, userId, text]);
    if (!message) {
      res.status(404).json({ error: "Match or account no longer exists" });
      return;
    }
    options.publishChat?.(message);
    res.status(201).json({ message });
  });

  return router;
}
