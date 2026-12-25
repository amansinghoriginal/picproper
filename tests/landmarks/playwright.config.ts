import { defineConfig } from "@playwright/test";
import standard from "../../playwright.config";

export default defineConfig({
  projects: standard.projects,
  forbidOnly: true,
  workers: 1,
  outputDir: "../../.models/tests",
  testMatch: "local.integration.ts",
});
