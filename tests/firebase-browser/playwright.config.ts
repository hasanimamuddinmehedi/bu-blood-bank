import { defineConfig } from "@playwright/test";

const appUrl = "http://127.0.0.1:4175";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: "list",
  use: {
    baseURL: appUrl,
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node ../browser/start-app.mjs",
    url: appUrl,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      PLAYWRIGHT_APP_PORT: "4175",
      PLAYWRIGHT_FIREBASE_E2E: "true",
      NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST:
        process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
      NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST:
        process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080",
      NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST:
        process.env.NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST ?? "127.0.0.1:9199",
    },
  },
});
