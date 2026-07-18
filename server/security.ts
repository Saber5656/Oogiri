import type { NextFunction, Request, Response } from "express";
import type { ServerConfig } from "./config.js";

export function securityHeaders(config: ServerConfig) {
  return (_request: Request, response: Response, next: NextFunction) => {
    const styleSource = config.nodeEnv === "production" ? "style-src 'self'" : "style-src 'self' 'unsafe-inline'";
    response.setHeader(
      "Content-Security-Policy",
      `default-src 'self'; script-src 'self'; ${styleSource}; img-src 'self' data:; media-src 'self' blob:; connect-src 'self' https://api.openai.com wss://api.openai.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    );
    response.setHeader("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    if (config.nodeEnv === "production") response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  };
}

export function requireAllowedOrigin(config: ServerConfig) {
  return (request: Request, response: Response, next: NextFunction) => {
    const origin = request.header("origin");
    if (!origin || origin === "null" || !config.allowedOrigins.has(origin)) {
      response.status(403).json({ code: "ORIGIN_NOT_ALLOWED" });
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    next();
  };
}
