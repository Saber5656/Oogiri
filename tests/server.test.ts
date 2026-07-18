import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app";
import type { ServerConfig } from "../server/config";
import type { OpenAIClient } from "../server/openai";

const origin = "http://127.0.0.1:4173";
const config: ServerConfig = {
  port: 4173,
  nodeEnv: "test",
  openAiApiKey: "test-only",
  realtimeModel: "gpt-realtime-2.1",
  transcriptionModel: "gpt-realtime-whisper",
  realtimeVoice: "marin",
  allowedOrigins: new Set([origin]),
  tokenMintEnabled: true,
  tokenMintLimit: 20,
  maxConcurrentSessions: 2,
};
const openAI: OpenAIClient = {
  createRealtimeSecret: async () => ({ value: "ephemeral-secret", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
  moderate: async () => ({ decision: "allow", reasonCode: "OK" }),
};
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function start() {
  const server = createApp({ config, openAI }).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("HTTP API", () => {
  it("returns health without secrets", async () => {
    const base = await start();
    const response = await fetch(`${base}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, realtimeConfigured: true });
    expect(response.headers.get("x-powered-by")).toBeNull();
    expect(response.headers.get("permissions-policy")).toContain("microphone=(self)");
  });

  it("mints only for an allowed origin and never returns the standard API key", async () => {
    const base = await start();
    const body = { clientSessionId: crypto.randomUUID(), locale: "ja-JP", mode: "voice-value-spike" };
    const denied = await fetch(`${base}/api/realtime/session`, {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(denied.status).toBe(403);

    const allowed = await fetch(`${base}/api/realtime/session`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(allowed.status).toBe(201);
    const payload = await allowed.json() as Record<string, unknown>;
    expect(payload.clientSecret).toBe("ephemeral-secret");
    expect(JSON.stringify(payload)).not.toContain("test-only");
    expect(allowed.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects transcript-shaped telemetry fields", async () => {
    const base = await start();
    const response = await fetch(`${base}/api/telemetry`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "session_started",
        clientSessionIdHash: "abc",
        runtimeMode: "local",
        transcript: "保存してはいけない回答",
      }),
    });
    expect(response.status).toBe(400);
  });

  it("makes moderation attempts idempotent and rejects changed content", async () => {
    const base = await start();
    const request = {
      clientSessionId: crypto.randomUUID(),
      roundId: crypto.randomUUID(),
      attemptNo: 1,
      runtimeMode: "local" as const,
      transcript: "同じ回答",
    };
    const send = (body: typeof request) => fetch(`${base}/api/moderation`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect((await send(request)).status).toBe(200);
    expect((await send(request)).status).toBe(200);
    expect((await send({ ...request, transcript: "改変された回答" })).status).toBe(409);
  });

  it("rejects content hidden inside telemetry allowlist fields", async () => {
    const base = await start();
    const response = await fetch(`${base}/api/telemetry`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "session_started",
        clientSessionIdHash: "a".repeat(64),
        runtimeMode: "local",
        durationsMs: { transcript: "秘密" },
      }),
    });
    expect(response.status).toBe(400);
  });

  it("keeps local-mode moderation inside the app server", async () => {
    const moderate = vi.fn(async () => ({ decision: "allow" as const, reasonCode: "OK" as const }));
    const server = createApp({ config, openAI: { ...openAI, moderate } }).listen(0, "127.0.0.1");
    servers.push(server);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/moderation`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        clientSessionId: crypto.randomUUID(),
        roundId: crypto.randomUUID(),
        attemptNo: 1,
        runtimeMode: "local",
        transcript: "普通の回答",
      }),
    });
    expect(response.status).toBe(200);
    expect(moderate).not.toHaveBeenCalled();
  });
});
