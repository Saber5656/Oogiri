import { describe, expect, it } from "vitest";
import { loadConfig } from "../server/config";

describe("server config", () => {
  it("keeps paid token minting disabled unless explicitly enabled", () => {
    expect(loadConfig({}).tokenMintEnabled).toBe(false);
    expect(loadConfig({ OOGIRI_TOKEN_MINT_ENABLED: "false" }).tokenMintEnabled).toBe(false);
    expect(loadConfig({ OOGIRI_TOKEN_MINT_ENABLED: "true" }).tokenMintEnabled).toBe(true);
  });
});
