export function getTestDatabaseUrl(env = process.env): string {
  const connectionString = env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error("Set TEST_DATABASE_URL to a dedicated Neon test branch.");
  const endpoint = (value: string) => new URL(value).hostname.replace(/-pooler(?=\.)/, "");
  for (const appUrl of [env.DATABASE_URL, env.DIRECT_URL, env.DATABASE_URL_UNPOOLED]) {
    if (appUrl && endpoint(connectionString) === endpoint(appUrl)) {
      throw new Error("TEST_DATABASE_URL must target a separate Neon branch.");
    }
  }
  return connectionString;
}
