import "dotenv/config";
import { app } from "./app.js";
import { loadRuntimeConfig } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { startAbandonmentWorker } from "./modules/cart/abandonment-worker.js";

async function startServer() {
  const config = loadRuntimeConfig();
  await prisma.$connect();
  let stopAbandonmentWorker = () => {};

  const server = app.listen(config.PORT, () => {
    stopAbandonmentWorker = startAbandonmentWorker();
    logger.info({ port: config.PORT }, "Sheetal API is ready.");
  });

  const shutdown = (signal: string) => {
    stopAbandonmentWorker();
    logger.info({ signal }, "Shutting down API.");
    server.close((error) => {
      if (error) {
        logger.error({ err: error }, "Failed to close HTTP server cleanly.");
        process.exitCode = 1;
      }
      void prisma.$disconnect();
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

startServer().catch(async (error: unknown) => {
  logger.fatal({ err: error }, "API startup failed.");
  await prisma.$disconnect();
  process.exitCode = 1;
});
