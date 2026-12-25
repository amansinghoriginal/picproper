import { defineConfig } from "@playwright/test";
import standard from "../../playwright.config";

// Select the expected inventory for the loopback host, never a runtime switch.
process.env.PICPROPER_ALPHA_TEST = "1";
export default defineConfig({
  projects: standard.projects,
  forbidOnly: true,
  workers: 1,
  outputDir: "../../.models/alpha-tests",
  testMatch: "alpha.integration.ts",
  use: { hasTouch: true },
});
