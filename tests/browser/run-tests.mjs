import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupAppWorkspace } from "./workspace.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const playwrightCli = join(root, "node_modules", "@playwright", "test", "cli.js");
const child = spawn(
  process.execPath,
  [playwrightCli, "test", "-c", "tests/browser/playwright.config.ts", ...process.argv.slice(2)],
  { cwd: root, stdio: "inherit", windowsHide: true },
);
let cleanupTask;

function cleanup() {
  if (!cleanupTask) cleanupTask = cleanupAppWorkspace();
  return cleanupTask;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("error", async (error) => {
  await cleanup();
  throw error;
});

child.on("exit", async (code) => {
  await cleanup();
  process.exitCode = code ?? 1;
});
