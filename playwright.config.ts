import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  forbidOnly: true,
  workers: 3,
  projects: [
    { name: "Chromium", use: { browserName: "chromium" } },
    { name: "Firefox", use: { browserName: "firefox" } },
    { name: "WebKit", use: { browserName: "webkit" } },
  ],
  webServer: ["/", "/picproper/"].map((base, index) => ({
    command: `vite preview --bypass-lock --host 127.0.0.1 --strictPort --port ${4173 + index} --base ${base}`,
    url: `http://127.0.0.1:${4173 + index}${base}`,
  })),
});
