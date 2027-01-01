import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import shared from "./lint/base.mjs";

export default defineConfig(
  // Compiled extension output and personal bookmark data, both gitignored.
  { ignores: ["exporters/", "**/data/", "report/"] },
  js.configs.recommended,
  { files: ["**/*.ts"], extends: [tseslint.configs.recommended] },
  { files: ["**/*.mjs"], languageOptions: { globals: globals.node } },
  shared,
);
