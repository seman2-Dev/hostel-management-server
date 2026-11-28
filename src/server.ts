import { env } from "./config/env";
import { createApp } from "./app";
import { checkStructure, connectDb, disconnectDb } from "./db/connect";
import { startRolloverScheduler } from "./services/meal.service";

async function main(): Promise<void> {
  await connectDb();
  const structure = await checkStructure();
  if (!structure.ok) {
    console.warn(`[startup] Expected 30 rooms / 120 beds but found ${structure.rooms} / ${structure.beds}. Run "npm run seed" first.`);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => console.log(`[startup] API listening on :${env.PORT} (${env.NODE_ENV})`));
  const scheduler = env.ENABLE_SCHEDULER ? startRolloverScheduler() : undefined;

  const shutdown = (signal: string) => {
    console.log(`[shutdown] ${signal} received`);
    if (scheduler) clearInterval(scheduler);
    server.close(() => {
      disconnectDb().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => console.error("[unhandledRejection]", reason));
}

main().catch((err) => {
  console.error("[startup] failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
