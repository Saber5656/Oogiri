import handler from "vinext/server/app-router-entry";
import oogiriWorker from "../sites-worker.js";

interface Env {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  OPENAI_API_KEY?: string;
  OPENAI_REALTIME_MODEL?: string;
  OPENAI_REALTIME_VOICE?: string;
  OOGIRI_TOKEN_MINT_ENABLED?: string;
  OOGIRI_TOKEN_MINT_LIMIT?: string;
  OOGIRI_MAX_CONCURRENT_SESSIONS?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export default {
  async fetch(request: Request, env: Env | undefined, ctx: ExecutionContext) {
    const bindings = env ?? {};
    if (new URL(request.url).pathname.startsWith("/api/")) return oogiriWorker.fetch(request, bindings);
    return handler.fetch(request, bindings, ctx);
  },
};
