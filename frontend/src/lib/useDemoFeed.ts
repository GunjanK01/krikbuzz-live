import { useCallback, useEffect, useState } from "react";
import { demoSocketUrl, getDemoBalls, getDemoMatch } from "./api";
import { applyDelivery } from "./liveScore";
import type { Ball, ChatMessage, ChatUpdate, CommentaryUpdate, LeaderboardUpdate, LiveBall, Match } from "./types";

const FEED_SIZE = 30;
const CHAT_SIZE = 100;

function compareChat(a: ChatMessage, b: ChatMessage) {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}
type Status = "loading" | "connecting" | "live" | "reconnecting" | "empty" | "error";

export function useDemoFeed(refresh: number) {
  const [view, setView] = useState<{ match: Match; balls: Ball[] } | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [leaderboardRevision, setLeaderboardRevision] = useState(0);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatRevision, setChatRevision] = useState(0);
  const mergeChat = useCallback((messages: readonly ChatMessage[]) => {
    setChatMessages((previous) => {
      const byId = new Map(previous.map((message) => [message.id, message]));
      for (const message of messages) byId.set(message.id, message);
      return [...byId.values()].sort(compareChat).slice(-CHAT_SIZE);
    });
  }, []);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let snapshot: Match | null = null;
    let recent: Ball[] = [];
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    function scheduleReconnect() {
      if (controller.signal.aborted) return;
      setStatus("reconnecting");
      const ceiling = Math.min(15_000, 500 * 2 ** Math.min(attempt++, 6));
      retry = setTimeout(() => snapshot ? connect() : void loadSnapshot(), ceiling * (0.5 + Math.random() / 2));
    }

    function recoverCommentary(connection: WebSocket, match: Match) {
      if (!recent.some((ball) => !ball.commentary)) return;
      void getDemoBalls(Math.max(0, match.lastSeq - FEED_SIZE), controller.signal).then((balls) => {
        if (controller.signal.aborted || socket !== connection || !snapshot || snapshot.cycle !== match.cycle) return;
        const lines = new Map(balls.filter((ball) => ball.cycle === match.cycle && ball.commentary)
          .map((ball) => [ball.seq, ball.commentary]));
        recent = recent.map((ball) => ball.commentary || !lines.has(ball.seq) ? ball :
          { ...ball, commentary: lines.get(ball.seq) });
        setView({ match: snapshot, balls: recent });
      }, () => {
        // The feed remains usable. Later commentary frames or a subsequent reconnect can fill missing lines.
      });
    }

    function connect() {
      if (controller.signal.aborted || !snapshot) return;

      let url: string;
      try {
        url = demoSocketUrl(snapshot.lastSeq);
      } catch (error) {
        setError(error instanceof Error ? error.message : "Invalid WebSocket endpoint");
        setStatus("error");
        return;
      }
      const connection = new WebSocket(url);
      socket = connection;
      connection.onmessage = (event) => {
        if (controller.signal.aborted || socket !== connection || !snapshot) return;
        try {
          const message: LiveBall | LeaderboardUpdate | ChatUpdate | CommentaryUpdate | { type: "ready"; seq: number } = JSON.parse(event.data);
          if (message.type === "ready") {
            attempt = 0;
            setStatus("live");
            setChatRevision((value) => value + 1);
            setLeaderboardRevision((value) => value + 1);
            recoverCommentary(connection, snapshot);
            return;
          }
          if (message.type === "commentary") {
            if (message.matchId !== snapshot.id || message.cycle !== snapshot.cycle) return;
            const index = recent.findIndex((ball) => ball.seq === message.seq && ball.cycle === message.cycle);
            if (index !== -1) {
              recent = recent.map((ball, i) => i === index ? { ...ball, commentary: message.commentary } : ball);
              setView({ match: snapshot, balls: recent });
            }
            return;
          }
          if (message.type === "chat") {
            if (message.matchId === snapshot.id && message.message.matchId === snapshot.id) mergeChat([message.message]);
            return;
          }
          if (message.type === "leaderboard") {
            if (message.matchId === snapshot.id && message.cycle >= snapshot.cycle) {
              setLeaderboardRevision((value) => value + 1);
            }
            return;
          }
          if (message.type !== "ball" || message.seq <= snapshot.lastSeq) return;
          if (message.seq !== snapshot.lastSeq + 1) {
            connection.close(4000, "Delivery gap");
            return;
          }
          if (message.cycle !== snapshot.cycle) recent = [];
          snapshot = applyDelivery(snapshot, message);
          recent = [...recent, message].slice(-FEED_SIZE);
          setView({ match: snapshot, balls: recent });
        } catch {
          connection.close(4000, "Invalid delivery message");
        }
      };
      connection.onerror = () => connection.close();
      connection.onclose = (event) => {
        if (controller.signal.aborted || socket !== connection) return;
        if (event.code === 4404 || event.code === 1008) snapshot = null;
        scheduleReconnect();
      };
    }

    async function loadSnapshot() {
      try {
        const match = await getDemoMatch(controller.signal);
        if (controller.signal.aborted) return;
        if (!match) {
          setView(null);
          setStatus("empty");
          return;
        }
        const balls = match.lastSeq ? await getDemoBalls(Math.max(0, match.lastSeq - FEED_SIZE), controller.signal) : [];
        if (controller.signal.aborted) return;
        snapshot = match;
        recent = balls.filter((ball) => ball.seq <= match.lastSeq && ball.cycle === match.cycle);
        setView({ match, balls: recent });
        setStatus("connecting");
        connect();
      } catch {
        if (!controller.signal.aborted) scheduleReconnect();
      }
    }

    void loadSnapshot();
    return () => {
      controller.abort();
      clearTimeout(retry);
      socket?.close();
    };
  }, [refresh, mergeChat]);

  return { view, status, error, leaderboardRevision, chatMessages, chatRevision, mergeChat };
}
