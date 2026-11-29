import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      // The PCF project has its own lint (part of its build)
      "pcf/**",
      "tests/golden/**",
      "tests/private/**",
      "tests/fixtures/lists/**",
      "data/**",
      "lib/**",
      "docs/**",
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      // The report-reading patterns are kept exactly as in the original tool
      "no-useless-escape": "off",
      "no-control-regex": "off",
      // catch (_) {} marks errors that are deliberately ignored
      "@typescript-eslint/no-unused-vars": ["error", { caughtErrors: "none" }],
    },
  },
);
