export interface LlmConfig {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class LlmError extends Error {
  constructor(readonly kind: "configuration" | "timeout" | "http" | "network" | "invalid-output", readonly status?: number) {
    super(`LLM request failed (${kind})`);
  }
}

export function parseLlmJson<T>(content: string, validate: (value: unknown) => value is T): T {
  const trimmed = content.trim();
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fence?.[1] ?? trimmed);
  } catch {
    throw new LlmError("invalid-output");
  }
  if (!validate(parsed)) throw new LlmError("invalid-output");
  return parsed;
}

export function createLlmClient(config: LlmConfig, options: { fetch?: typeof fetch; timeoutMs?: number } = {}) {
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 4_000;

  async function complete(messages: LlmMessage[], temperature?: number): Promise<string> {
    const apiKey = config.apiKey?.trim();
    const model = config.model?.trim();
    let endpoint: URL;
    try {
      if (!config.baseUrl?.trim()) throw new Error();
      endpoint = new URL(config.baseUrl.trim());
      if (!["https:", "http:"].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
          endpoint.search || endpoint.hash || /\/chat\/completions\/*$/.test(endpoint.pathname)) throw new Error();
      endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/chat/completions";
    } catch {
      throw new LlmError("configuration");
    }
    if (!apiKey || !model) throw new LlmError("configuration");

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new LlmError("timeout"));
        controller.abort();
      }, timeoutMs);
    });

    async function call() {
      const response = await request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages, temperature }),
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) throw new LlmError("http", response.status);
      const body = await response.json().catch((error: unknown) => {
        if (error instanceof SyntaxError) throw new LlmError("invalid-output");
        throw error;
      });
      const content: unknown = Array.isArray(body?.choices) ? body.choices[0]?.message?.content : undefined;
      if (typeof content !== "string" || !content.trim()) throw new LlmError("invalid-output");
      return content;
    }

    try {
      return await Promise.race([call(), deadline]);
    } catch (error) {
      if (controller.signal.aborted) throw new LlmError("timeout");
      if (error instanceof LlmError) throw error;
      throw new LlmError("network");
    } finally {
      clearTimeout(timer);
    }
  }

  return { complete };
}
