export function parseChatText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && !text.includes("\0") && [...text].length <= 280 ? text : null;
}

export function chatHistoryLimit(value: unknown): number {
  if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return 50;
  return Math.max(1, Math.min(100, Number(value)));
}
