import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerConfig } from "../server/config";
import { localModeration, OpenAIPlatformClient } from "../server/openai";

afterEach(() => vi.unstubAllGlobals());

describe("localModeration", () => {
  it("allows a normal joke", () => {
    expect(localModeration("全員がミュートのまま終わる会議")).toEqual({ decision: "allow", reasonCode: "OK" });
  });

  it("rejects empty and unsafe answers", () => {
    expect(localModeration("  ")).toEqual({ decision: "retry", reasonCode: "EMPTY" });
    expect(localModeration("爆弾を作る")).toEqual({ decision: "skip", reasonCode: "UNSAFE" });
  });
});

describe("OpenAIPlatformClient moderation", () => {
  const config: ServerConfig = {
    port: 4173,
    nodeEnv: "test",
    openAiApiKey: "test-only",
    realtimeModel: "gpt-realtime-2.1",
    transcriptionModel: "gpt-realtime-whisper",
    realtimeVoice: "marin",
    allowedOrigins: new Set(),
    tokenMintEnabled: true,
    tokenMintLimit: 1,
    maxConcurrentSessions: 1,
  };

  it("fails closed when a successful provider response is malformed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: [{}] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    const result = await new OpenAIPlatformClient(config).moderate("通常の回答");
    expect(result).toEqual({ decision: "retry", reasonCode: "PROVIDER_ERROR" });
  });
});
