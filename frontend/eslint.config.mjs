import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Artefactos do Cloudflare Workers / OpenNext (gerados).
    ".open-next/**",
    ".wrangler/**",
    "cloudflare-env.d.ts",
    // Relatório de cobertura (npm run test:coverage): código gerado, não é
    // código do projeto — sem isto o lint avisava sobre o HTML do relatório.
    "coverage/**",
  ]),
]);

export default eslintConfig;
