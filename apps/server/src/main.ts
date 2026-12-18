import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { buildContainer } from "./container.js";

const env = loadEnv();
const { deps, logger, close } = buildContainer(env);
const server = createApp(deps).listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "Sharetifact démarré");
});

// Cloud Run envoie SIGTERM avant d'arrêter une instance.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    logger.info({ signal }, "Arrêt en cours");
    server.close(() => void close().finally(() => process.exit(0)));
  });
}
