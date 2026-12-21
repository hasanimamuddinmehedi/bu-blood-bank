import { defineConfig } from "@playwright/test";

const appUrl = "http://127.0.0.1:4173";
const supabaseUrl = "http://127.0.0.1:4174";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: {
    timeout: 30_000,
  },
  reporter: "list",
  use: {
    baseURL: appUrl,
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node mock-supabase.mjs",
      url: `${supabaseUrl}/__test/healthz`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        SUPABASE_MOCK_PORT: "4174",
      },
    },
    {
      command: "node start-app.mjs",
      url: appUrl,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        PLAYWRIGHT_APP_PORT: "4173",
      },
    },
  ],
});
