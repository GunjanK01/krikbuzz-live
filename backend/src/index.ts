import "dotenv/config";
import { startServer } from "./server.ts";

try {
  await startServer();
} catch (error) {
  console.error("API could not start. Check the database configuration and run npm run db:setup if needed.", error);
  process.exitCode = 1;
}
