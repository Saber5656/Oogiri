import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { OpenAIPlatformClient } from "./openai.js";
import { JsonlTelemetrySink } from "./telemetry.js";

const config = loadConfig();
const app = createApp({ config, openAI: new OpenAIPlatformClient(config), telemetrySink: new JsonlTelemetrySink() });

if (config.nodeEnv !== "production") {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
}

app.listen(config.port, "127.0.0.1", () => {
  process.stdout.write(`Oogiri server listening on http://127.0.0.1:${config.port}\n`);
});
