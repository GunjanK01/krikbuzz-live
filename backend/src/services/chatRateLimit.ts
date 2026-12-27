const WINDOW_MS = 10_000;
const MAX_ATTEMPTS = 5;

// Per-process limiter. V7 can move the same policy to shared Redis state.
export function createChatRateLimit(now = Date.now, maxUsers = 50_000) {
  // Entries are ordered by the time of their last recorded attempt.
  const attempts = new Map<string, number[]>();
  const secondsRemaining = (time: number, current: number) =>
    Math.max(1, Math.ceil((time + WINDOW_MS - current) / 1000));

  return function retryAfter(userId: string): number | null {
    const current = now();
    for (const [id, times] of attempts) {
      if (current - times[times.length - 1] < WINDOW_MS) break;
      attempts.delete(id);
    }

    const active = attempts.get(userId)?.filter((time) => current - time < WINDOW_MS) ?? [];
    if (active.length >= MAX_ATTEMPTS) return secondsRemaining(active[0], current);
    if (!active.length && attempts.size >= maxUsers) {
      // Preserve existing windows under load instead of evicting active users.
      const oldest = attempts.values().next().value;
      return oldest ? secondsRemaining(oldest[oldest.length - 1], current) : 1;
    }

    active.push(current);
    attempts.delete(userId);
    attempts.set(userId, active);
    return null;
  };
}
