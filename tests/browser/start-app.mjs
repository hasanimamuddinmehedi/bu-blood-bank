import { cp, readFile, symlink, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupAppWorkspace, createAppWorkspace } from "./workspace.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const port = process.env.PLAYWRIGHT_APP_PORT ?? "4173";
const firebaseE2e = process.env.PLAYWRIGHT_FIREBASE_E2E === "true";
function getLoopbackEndpoint(name, fallback) {
  const value = process.env[name]?.trim() || fallback;
  let endpoint;
  try {
    endpoint = new URL(value.includes("://") ? value : `http://${value}`);
  } catch {
    throw new Error(`${name} must be a loopback host and port.`);
  }
  const endpointPort = Number(endpoint.port);
  if (
    endpoint.protocol !== "http:"
    || !["localhost", "127.0.0.1"].includes(endpoint.hostname)
    || !Number.isInteger(endpointPort)
    || endpointPort < 1
    || endpointPort > 65535
    || endpoint.pathname !== "/"
    || endpoint.username
    || endpoint.password
    || endpoint.search
    || endpoint.hash
  ) {
    throw new Error(`${name} must be a loopback host and port.`);
  }
  return `${endpoint.hostname}:${endpointPort}`;
}
const firebaseEmulatorEndpoints = firebaseE2e
  ? {
      auth: getLoopbackEndpoint("NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099"),
      firestore: getLoopbackEndpoint("NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080"),
      storage: getLoopbackEndpoint("NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST", "127.0.0.1:9199"),
    }
  : null;
await cleanupAppWorkspace();
const workspace = await createAppWorkspace();
let child;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child && child.exitCode === null) {
    const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
    child.kill(signal);
    await exited;
  }
  process.exitCode = child?.exitCode ?? 0;
}

await Promise.all([
  cp(join(root, "src"), join(workspace, "src"), { recursive: true }),
  cp(join(root, "public"), join(workspace, "public"), { recursive: true }),
]);
for (const name of [
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "components.json",
]) {
  await cp(join(root, name), join(workspace, name));
}

const configPath = join(workspace, "next.config.ts");
const config = await readFile(configPath, "utf8");
await writeFile(
  configPath,
  config.replace(
    "root: process.cwd(),",
    "root: process.env.NEXT_TURBOPACK_ROOT ?? process.cwd(),",
  ).replace(
    "cacheComponents: true,",
    "cacheComponents: true,\n  devIndicators: false,",
  ),
);
await symlink(join(root, "node_modules"), join(workspace, "node_modules"), "junction");

const safeEnvironmentNames = [
  "PATH",
  "PATHEXT",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "COMSPEC",
];
const environment = Object.fromEntries(
  safeEnvironmentNames
    .filter((name) => process.env[name])
    .map((name) => [name, process.env[name]]),
);
Object.assign(environment, {
  NODE_ENV: firebaseE2e ? "development" : "production",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_TURBOPACK_ROOT: workspace,
  FIRESTORE_PROFILES_ENABLED: "false",
  FIRESTORE_DONATIONS_ENABLED: "false",
  FIRESTORE_REQUESTS_ENABLED: "false",
  FIRESTORE_NOTIFICATIONS_ENABLED: "false",
  PORT: port,
  HOSTNAME: "127.0.0.1",
});
if (firebaseE2e) {
  Object.assign(environment, {
    FIREBASE_PROJECT_ID: "demo-bu-blood-bank",
    FIREBASE_AUTH_EMULATOR_HOST: firebaseEmulatorEndpoints.auth,
    FIRESTORE_EMULATOR_HOST: firebaseEmulatorEndpoints.firestore,
    FIREBASE_STORAGE_EMULATOR_HOST: firebaseEmulatorEndpoints.storage,
    STORAGE_EMULATOR_HOST: `http://${firebaseEmulatorEndpoints.storage}`,
    FIREBASE_EMULATORS_REQUIRED: "true",
    FIREBASE_STORAGE_BUCKET: "demo-bu-blood-bank.appspot.com",
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "127.0.0.1",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-bu-blood-bank",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "demo-bu-blood-bank.appspot.com",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:firebase-e2e",
    NEXT_PUBLIC_FIREBASE_USE_EMULATORS: "true",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: firebaseEmulatorEndpoints.auth,
    NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST: firebaseEmulatorEndpoints.firestore,
    NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST: firebaseEmulatorEndpoints.storage,
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${port}`,
  });
} else {
  Object.assign(environment, {
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:4174",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "playwright-local-mock-key",
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${port}`,
    NEXT_PUBLIC_FIREBASE_USE_EMULATORS: "false",
  });
}

const nextCli = join(root, "node_modules", "next", "dist", "bin", "next");
if (!firebaseE2e) {
  const build = spawnSync(
    process.execPath,
    [nextCli, "build", "--webpack"],
    { cwd: workspace, env: environment, stdio: "inherit", windowsHide: true },
  );
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error(`Isolated Next.js production build failed (exit ${build.status ?? "unknown"}).`);
}

child = spawn(
  process.execPath,
  firebaseE2e
    ? [nextCli, "dev", "--webpack", "--hostname", "127.0.0.1", "--port", port]
    : [nextCli, "start", "--hostname", "127.0.0.1", "--port", port],
  { cwd: workspace, env: environment, stdio: "inherit", windowsHide: true },
);

child.on("exit", (code) => {
  if (!shuttingDown) process.exitCode = code ?? 1;
});

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
