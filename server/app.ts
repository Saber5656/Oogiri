import express, { type Express } from "express";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  TELEMETRY_EVENTS,
  type ModerationRequest,
  type SessionRequest,
  type SessionResponse,
  type TelemetryEvent,
} from "../shared/contracts.js";
import type { ServerConfig } from "./config.js";
import { SessionLimiter } from "./limits.js";
import { localModeration, type OpenAIClient } from "./openai.js";
import { requireAllowedOrigin, securityHeaders } from "./security.js";
import { NoopTelemetrySink, type TelemetrySink } from "./telemetry.js";

interface AppDependencies {
  config: ServerConfig;
  openAI: OpenAIClient;
  limiter?: SessionLimiter;
  telemetrySink?: TelemetrySink;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function isSessionRequest(value: unknown): value is SessionRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SessionRequest>;
  return (
    typeof candidate.clientSessionId === "string" &&
    UUID_PATTERN.test(candidate.clientSessionId) &&
    candidate.locale === "ja-JP" &&
    candidate.mode === "voice-value-spike"
  );
}

function isModerationRequest(value: unknown): value is ModerationRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ModerationRequest>;
  return (
    typeof candidate.clientSessionId === "string" &&
    UUID_PATTERN.test(candidate.clientSessionId) &&
    typeof candidate.roundId === "string" &&
    UUID_PATTERN.test(candidate.roundId) &&
    (candidate.attemptNo === 1 || candidate.attemptNo === 2) &&
    (candidate.runtimeMode === "local" || candidate.runtimeMode === "realtime") &&
    typeof candidate.transcript === "string" &&
    [...candidate.transcript].length <= 500 &&
    (candidate.providerItemId === undefined || typeof candidate.providerItemId === "string")
  );
}

const DURATION_KEYS = ["connection", "transcription", "reactionFirstAudio", "reactionTotal"] as const;
const USAGE_KEYS = ["inputTextTokens", "inputAudioTokens", "outputTextTokens", "outputAudioTokens", "cachedTokens"] as const;
const RATING_KEYS = ["fun", "live", "replay", "natural"] as const;

function boundedMetrics(value: unknown, allowedKeys: readonly string[], maximum: number) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (!Object.keys(candidate).every((key) => allowedKeys.includes(key))) return null;
  const sanitized: Record<string, number> = {};
  for (const [key, metric] of Object.entries(candidate)) {
    if (typeof metric !== "number" || !Number.isFinite(metric) || metric < 0 || metric > maximum) return null;
    sanitized[key] = metric;
  }
  return sanitized;
}

export function sanitizeTelemetryEvent(value: unknown): TelemetryEvent | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<TelemetryEvent> & Record<string, unknown>;
  const allowedKeys = new Set([
    "event",
    "clientSessionIdHash",
    "runtimeMode",
    "roundNumber",
    "durationsMs",
    "usage",
    "ratings",
    "errorCode",
  ]);
  if (!Object.keys(candidate).every((key) => allowedKeys.has(key))) return null;
  if (!TELEMETRY_EVENTS.includes(candidate.event as TelemetryEvent["event"])) return null;
  if (typeof candidate.clientSessionIdHash !== "string" || !/^[0-9a-f]{64}$/u.test(candidate.clientSessionIdHash)) return null;
  if (candidate.runtimeMode !== "local" && candidate.runtimeMode !== "realtime") return null;
  if (candidate.roundNumber !== undefined && (!Number.isInteger(candidate.roundNumber) || candidate.roundNumber < 1 || candidate.roundNumber > 3)) return null;
  const durations = boundedMetrics(candidate.durationsMs, DURATION_KEYS, 300_000);
  const usage = boundedMetrics(candidate.usage, USAGE_KEYS, 1_000_000);
  if (durations === null || usage === null) return null;
  let ratings: TelemetryEvent["ratings"] | undefined;
  if (candidate.ratings !== undefined) {
    if (!candidate.ratings || typeof candidate.ratings !== "object" || Array.isArray(candidate.ratings)) return null;
    const rating = candidate.ratings as Record<string, unknown>;
    if (Object.keys(rating).length !== 4 || !Object.keys(rating).every((key) => RATING_KEYS.includes(key as (typeof RATING_KEYS)[number]))) return null;
    if (!RATING_KEYS.every((key) => Number.isInteger(rating[key]) && Number(rating[key]) >= 1 && Number(rating[key]) <= 5)) return null;
    ratings = rating as unknown as TelemetryEvent["ratings"];
  }
  if ((candidate.event === "experience_rated") !== Boolean(ratings)) return null;
  if (candidate.errorCode !== undefined && (typeof candidate.errorCode !== "string" || !/^[A-Z0-9_:-]{1,80}$/u.test(candidate.errorCode))) return null;
  return {
    event: candidate.event as TelemetryEvent["event"],
    clientSessionIdHash: candidate.clientSessionIdHash,
    runtimeMode: candidate.runtimeMode,
    ...(candidate.roundNumber !== undefined ? { roundNumber: candidate.roundNumber } : {}),
    ...(durations ? { durationsMs: durations } : {}),
    ...(usage ? { usage } : {}),
    ...(ratings ? { ratings } : {}),
    ...(candidate.errorCode ? { errorCode: candidate.errorCode } : {}),
  } as TelemetryEvent;
}

export function createApp({ config, openAI, limiter, telemetrySink = new NoopTelemetrySink() }: AppDependencies): Express {
  const app = express();
  const sessionLimiter = limiter ?? new SessionLimiter(config.tokenMintLimit, config.maxConcurrentSessions);
  const moderationCache = new Map<string, { transcriptHash: string; response: Awaited<ReturnType<OpenAIClient["moderate"]>>; expiresAt: number }>();
  const moderationRequests: number[] = [];
  const telemetryRequests: number[] = [];
  const allowOrigin = requireAllowedOrigin(config);

  app.disable("x-powered-by");
  app.use(securityHeaders(config));
  app.use(express.json({ limit: "2kb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true, realtimeConfigured: Boolean(config.openAiApiKey) });
  });

  app.post("/api/realtime/session", allowOrigin, async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!config.tokenMintEnabled) {
      response.status(503).json({ code: "TOKEN_MINT_DISABLED" });
      return;
    }
    if (!config.openAiApiKey) {
      response.status(503).json({ code: "REALTIME_NOT_CONFIGURED" });
      return;
    }
    if (!isSessionRequest(request.body)) {
      response.status(400).json({ code: "INVALID_REQUEST" });
      return;
    }
    const reservation = sessionLimiter.reserve();
    if (!reservation.ok) {
      response.status(429).json({ code: reservation.reason });
      return;
    }
    try {
      const secret = await openAI.createRealtimeSecret(request.body.clientSessionId);
      const payload: SessionResponse = {
        clientSecret: secret.value,
        expiresAt: secret.expiresAt,
        sessionConfigVersion: "spike-v1",
        roundLimit: 3,
        maxSessionSeconds: 300,
      };
      response.status(201).json(payload);
    } catch {
      sessionLimiter.release(reservation.id);
      response.status(502).json({ code: "REALTIME_TOKEN_UNAVAILABLE" });
    }
  });

  app.post("/api/moderation", allowOrigin, async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!consumeWindowBudget(moderationRequests, 300, 60_000)) {
      response.status(429).json({ decision: "retry", reasonCode: "LIMIT" });
      return;
    }
    if (!isModerationRequest(request.body)) {
      response.status(400).json({ decision: "retry", reasonCode: "LIMIT" });
      return;
    }
    const normalizedTranscript = request.body.transcript.trim().normalize("NFC");
    const cacheKey = `${request.body.clientSessionId}:${request.body.roundId}:${request.body.attemptNo}`;
    const transcriptHash = createHash("sha256").update(normalizedTranscript).digest("hex");
    const now = Date.now();
    for (const [key, entry] of moderationCache) {
      if (entry.expiresAt <= now) moderationCache.delete(key);
    }
    const cached = moderationCache.get(cacheKey);
    if (cached) {
      if (cached.transcriptHash !== transcriptHash) {
        response.status(409).json({ code: "IDEMPOTENCY_CONFLICT" });
        return;
      }
      response.json(cached.response);
      return;
    }
    try {
      const result = request.body.runtimeMode === "local"
        ? localModeration(normalizedTranscript)
        : await openAI.moderate(normalizedTranscript);
      if (moderationCache.size >= 1_000) {
        const oldestKey = moderationCache.keys().next().value as string | undefined;
        if (oldestKey) moderationCache.delete(oldestKey);
      }
      moderationCache.set(cacheKey, { transcriptHash, response: result, expiresAt: now + 10 * 60_000 });
      response.json(result);
    } catch {
      response.status(502).json({ decision: "retry", reasonCode: "PROVIDER_ERROR" });
    }
  });

  app.post("/api/telemetry", allowOrigin, async (request, response) => {
    if (!consumeWindowBudget(telemetryRequests, 600, 60_000)) {
      response.status(429).json({ code: "TELEMETRY_RATE_LIMIT" });
      return;
    }
    const event = sanitizeTelemetryEvent(request.body);
    if (!event) {
      response.status(400).json({ code: "INVALID_TELEMETRY" });
      return;
    }
    try {
      await telemetrySink.record(event);
      response.status(204).end();
    } catch {
      response.status(503).json({ code: "TELEMETRY_UNAVAILABLE" });
    }
  });

  if (config.nodeEnv === "production") {
    const staticRoot = path.resolve(process.cwd(), "dist");
    app.use(express.static(staticRoot, { fallthrough: true, index: "index.html" }));
    app.get(/.*/, (_request, response) => response.sendFile("index.html", { root: staticRoot }));
  }

  return app;
}

function consumeWindowBudget(timestamps: number[], maximum: number, windowMs: number) {
  const now = Date.now();
  while (timestamps[0] !== undefined && timestamps[0] <= now - windowMs) timestamps.shift();
  if (timestamps.length >= maximum) return false;
  timestamps.push(now);
  return true;
}
