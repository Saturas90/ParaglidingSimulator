import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
export default [
  js.configs.recommended,
  ...ts.configs.recommended.map((config) => ({
    ...config,
    files: ["**/*.ts"],
  })),
  { languageOptions: { globals: globals.node } },
  { files: ["src/**/*.ts"], languageOptions: { globals: globals.browser } },
  {
    files: ["src/sim/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["three*", "electron*", "../view/*", "../ui/*"] },
      ],
      "no-restricted-globals": [
        "error",
        "window",
        "document",
        "performance",
        "localStorage",
      ],
    },
  },
];
