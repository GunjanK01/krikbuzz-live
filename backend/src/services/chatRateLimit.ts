// Per-process limiter. V7 can move the same policy to shared Redis state.
export function createSlidingWindow(maxAttempts: number, windowMs: number, now = Date.now, maxUsers = 50_000) {
  // Entries are ordered by the time of their last recorded attempt.
  const attempts = new Map<string, number[]>();
  const secondsRemaining = (time: number, current: number) =>
    Math.max(1, Math.ceil((time + windowMs - current) / 1000));

  return function retryAfter(userId: string): number | null {
    const current = now();
    for (const [id, times] of attempts) {
      if (current - times[times.length - 1] < windowMs) break;
      attempts.delete(id);
    }

    const active = attempts.get(userId)?.filter((time) => current - time < windowMs) ?? [];
    if (active.length >= maxAttempts) return secondsRemaining(active[0], current);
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

export function createChatRateLimit(now = Date.now, maxUsers = 50_000) {
  return createSlidingWindow(5, 10_000, now, maxUsers);
}
