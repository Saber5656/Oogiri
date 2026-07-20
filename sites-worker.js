/* global URL, Request, Response, Headers, fetch, crypto, TextEncoder, TextDecoder */

const unsafePattern = /(?:自殺|殺して|死ね|レイプ|爆弾|差別)/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const moderationRequests = [];
const telemetryRequests = [];
const moderationCache = new Map();
const reservations = [];
const mintRequests = [];
const embeddedAssets = globalThis.__OOGIRI_ASSETS__ || {};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") && !originAllowed(request, url)) return json({ code: "ORIGIN_NOT_ALLOWED" }, 403);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, realtimeConfigured: Boolean(env.OPENAI_API_KEY) });
    }
    if (url.pathname === "/api/moderation" && request.method === "POST") {
      const body = await readJson(request);
      if (!consume(moderationRequests, 300)) return json({ decision: "retry", reasonCode: "LIMIT" }, 429);
      if (!body || typeof body.transcript !== "string" || !uuidPattern.test(body.clientSessionId || "") || !uuidPattern.test(body.roundId || "") || ![1, 2].includes(body.attemptNo) || !["local", "realtime"].includes(body.runtimeMode)) return json({ decision: "retry", reasonCode: "LIMIT" }, 400);
      const transcript = body.transcript.trim().normalize("NFC");
      if (!transcript) return json({ decision: "retry", reasonCode: "EMPTY" });
      if ([...transcript].length > 500) return json({ decision: "retry", reasonCode: "LIMIT" });
      if (unsafePattern.test(transcript)) return json({ decision: "skip", reasonCode: "UNSAFE" });
      const key = `${body.clientSessionId}:${body.roundId}:${body.attemptNo}`;
      const hash = await digest(transcript);
      const cached = moderationCache.get(key);
      if (cached && cached.expiresAt <= Date.now()) { moderationCache.delete(key); }
      if (cached && cached.expiresAt > Date.now()) return cached.hash === hash ? json(cached.response) : json({ code: "IDEMPOTENCY_CONFLICT" }, 409);
      if (body.runtimeMode === "realtime" && !env.OPENAI_API_KEY) return json({ decision: "retry", reasonCode: "PROVIDER_ERROR" }, 503);
      if (body.runtimeMode === "realtime") {
        let response;
        try { response = await fetch("https://api.openai.com/v1/moderations", {
          method: "POST",
          headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "omni-moderation-latest", input: transcript }),
        }); } catch { return json({ decision: "retry", reasonCode: "PROVIDER_ERROR" }, 502); }
        if (!response.ok) return json({ decision: "retry", reasonCode: "PROVIDER_ERROR" }, 502);
        let result; try { result = await response.json(); } catch { return json({ decision: "retry", reasonCode: "PROVIDER_ERROR" }, 502); }
        const flagged = result?.results?.[0]?.flagged;
        if (flagged === true) { const response = { decision: "skip", reasonCode: "UNSAFE" }; moderationCache.set(key, { hash, response, expiresAt: Date.now() + 600_000 }); return json(response); }
        if (flagged !== false) return json({ decision: "retry", reasonCode: "PROVIDER_ERROR" }, 502);
      }
      const response = { decision: "allow", reasonCode: "OK" }; if (moderationCache.size >= 1000) moderationCache.delete(moderationCache.keys().next().value); moderationCache.set(key, { hash, response, expiresAt: Date.now() + 600_000 }); return json(response);
    }
    if (url.pathname === "/api/telemetry" && request.method === "POST") {
      if (!consume(telemetryRequests, 600)) return json({ code: "TELEMETRY_RATE_LIMIT" }, 429);
      const body = await readJson(request);
      if (!validTelemetry(body)) return json({ code: "INVALID_TELEMETRY" }, 400);
      return new Response(null, { status: 204, headers: securityHeaders() });
    }
    if (url.pathname === "/api/realtime/session" && request.method === "POST") {
      if (env.OOGIRI_TOKEN_MINT_ENABLED !== "true") return json({ code: "TOKEN_MINT_DISABLED" }, 503);
      if (!env.OPENAI_API_KEY) return json({ code: "REALTIME_NOT_CONFIGURED" }, 503);
      const body = await readJson(request);
      if (!body || !uuidPattern.test(body.clientSessionId || "") || body.locale !== "ja-JP" || body.mode !== "voice-value-spike") return json({ code: "INVALID_REQUEST" }, 400);
      const now = Date.now();
      while (reservations[0] && reservations[0] < now - 300_000) reservations.shift();
      if (!consume(mintRequests, Number(env.OOGIRI_TOKEN_MINT_LIMIT || 20), 3_600_000)) return json({ code: "MINT_RATE_LIMIT" }, 429);
      if (reservations.length >= Number(env.OOGIRI_MAX_CONCURRENT_SESSIONS || 2)) return json({ code: "CONCURRENCY_LIMIT" }, 429);
      reservations.push(now);
      let response;
      try { response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ session: { type: "realtime", model: env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1", audio: { output: { voice: env.OPENAI_REALTIME_VOICE || "marin" } } } }),
      }); } catch { return json({ code: "REALTIME_TOKEN_UNAVAILABLE" }, 502); }
      if (!response.ok) return json({ code: "REALTIME_TOKEN_UNAVAILABLE" }, 502);
      let secret; try { secret = await response.json(); } catch { return json({ code: "REALTIME_TOKEN_UNAVAILABLE" }, 502); }
      const expiresAtSeconds = typeof secret.expires_at === "number" ? secret.expires_at : Number(secret.expires_at);
      if (typeof secret.value !== "string" || !secret.value || !Number.isFinite(expiresAtSeconds) || expiresAtSeconds <= Date.now() / 1000) return json({ code: "REALTIME_TOKEN_UNAVAILABLE" }, 502);
      return json({ clientSecret: secret.value, expiresAt: new Date(expiresAtSeconds * 1000).toISOString(), sessionConfigVersion: "spike-v1", roundLimit: 3, maxSessionSeconds: 300 }, 201);
    }
    if (env.ASSETS) {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) return withSecurity(asset);
      return withSecurity(await env.ASSETS.fetch(new Request(new URL("/index.html", request.url), request)));
    }
    const embedded = embeddedAssets[url.pathname === "/" ? "/index.html" : url.pathname];
    if (embedded) return withSecurity(new Response(embedded.body, { headers: { "Content-Type": embedded.type } }));
    return withSecurity(new Response("Not Found", { status: 404 }));
  },
};

async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 2048 || !request.body) return length > 2048 ? null : request.json().catch(() => null);
  const reader = request.body.getReader(); const chunks = []; let total = 0;
  try { while (true) { const part = await reader.read(); if (part.done) break; total += part.value.byteLength; if (total > 2048) return null; chunks.push(part.value); } const bytes = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; } return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { ...securityHeaders(), "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function securityHeaders() { return { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Strict-Transport-Security": "max-age=31536000; includeSubDomains", "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)", "Content-Security-Policy": "default-src 'self'; connect-src 'self' https://api.openai.com; media-src 'self' blob:; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" }; }
function originAllowed(request, url) { const origin = request.headers.get("Origin"); return origin === url.origin; }
function consume(list, limit, windowMs = 60_000) { const now = Date.now(); while (list[0] !== undefined && list[0] <= now - windowMs) list.shift(); if (list.length >= limit) return false; list.push(now); return true; }
async function digest(value) { const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function validTelemetry(value) { const allowed = ["event", "clientSessionIdHash", "runtimeMode", "roundNumber", "durationsMs", "usage", "ratings", "errorCode"]; if (!value || typeof value !== "object" || Object.keys(value).some((key) => !allowed.includes(key)) || !["session_started", "round_completed", "session_completed", "session_error", "experience_rated"].includes(value.event) || !/^[0-9a-f]{64}$/.test(value.clientSessionIdHash || "") || !["local", "realtime"].includes(value.runtimeMode)) return false; if (value.roundNumber !== undefined && (!Number.isInteger(value.roundNumber) || value.roundNumber < 1 || value.roundNumber > 3)) return false; if (value.errorCode !== undefined && (typeof value.errorCode !== "string" || !/^[A-Z0-9_:-]{1,80}$/.test(value.errorCode))) return false; const durationKeys = ["connection", "transcription", "reactionFirstAudio", "reactionTotal"]; const usageKeys = ["inputTextTokens", "inputAudioTokens", "outputTextTokens", "outputAudioTokens", "cachedTokens"]; for (const [field, keys, max] of [["durationsMs", durationKeys, 300000], ["usage", usageKeys, 1000000]]) { if (value[field] !== undefined && (!value[field] || typeof value[field] !== "object" || Object.keys(value[field]).some((key) => !keys.includes(key)) || Object.values(value[field]).some((metric) => typeof metric !== "number" || !Number.isFinite(metric) || metric < 0 || metric > max))) return false; } if (value.event === "experience_rated") return value.ratings && Object.keys(value.ratings).length === 4 && ["fun", "live", "replay", "natural"].every((key) => Number.isInteger(value.ratings[key]) && value.ratings[key] >= 1 && value.ratings[key] <= 5); return value.ratings === undefined; }
function withSecurity(response) { const headers = new Headers(response.headers); for (const [key, value] of Object.entries(securityHeaders())) headers.set(key, value); return new Response(response.body, { status: response.status, headers }); }
