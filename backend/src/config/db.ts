import { Pool, type PoolClient } from "pg";

export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      discardClient = true;
      throw new AggregateError([error, rollbackError], "Transaction and rollback failed");
    }
    throw error;
  } finally {
    client.release(discardClient);
  }
}
