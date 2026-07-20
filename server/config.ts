export interface ServerConfig {
  port: number;
  nodeEnv: string;
  openAiApiKey?: string;
  realtimeModel: string;
  transcriptionModel: string;
  realtimeVoice: string;
  allowedOrigins: Set<string>;
  tokenMintEnabled: boolean;
  tokenMintLimit: number;
  maxConcurrentSessions: number;
}

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: Readonly<Record<string, string | undefined>> = process.env): ServerConfig {
  const openAiApiKey = env.OPENAI_API_KEY?.trim();
  return {
    port: positiveInteger(env.PORT, 4173),
    nodeEnv: env.NODE_ENV ?? "development",
    ...(openAiApiKey ? { openAiApiKey } : {}),
    realtimeModel: env.OPENAI_REALTIME_MODEL?.trim() || "gpt-realtime-2.1",
    transcriptionModel: env.OPENAI_TRANSCRIPTION_MODEL?.trim() || "gpt-realtime-whisper",
    realtimeVoice: env.OPENAI_REALTIME_VOICE?.trim() || "marin",
    allowedOrigins: new Set(
      (env.OOGIRI_ALLOWED_ORIGINS ?? "http://127.0.0.1:5173,http://127.0.0.1:4173")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
    tokenMintEnabled: env.OOGIRI_TOKEN_MINT_ENABLED === "true",
    tokenMintLimit: positiveInteger(env.OOGIRI_TOKEN_MINT_LIMIT, 20),
    maxConcurrentSessions: positiveInteger(env.OOGIRI_MAX_CONCURRENT_SESSIONS, 2),
  };
}
