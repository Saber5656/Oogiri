import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "dist-server/**", ".next/**", ".wrangler/**", "coverage/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "shared/**/*.ts", "tests/**/*.ts", "app/**/*.{ts,tsx}", "worker/**/*.ts"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["server/**/*.ts", "build/**/*.ts", "*.config.ts", "eslint.config.js"],
    languageOptions: { globals: globals.node },
  },
);
