function readLoopbackEndpoint(variable: string, defaultValue: string) {
  const configured = process.env[variable]?.trim() || defaultValue;
  let endpoint: URL;
  try {
    endpoint = new URL(configured.includes("://") ? configured : `http://${configured}`);
  } catch {
    throw new Error(`${variable} must be a loopback host and port.`);
  }
  const port = Number(endpoint.port);
  if (
    endpoint.protocol !== "http:"
    || !["localhost", "127.0.0.1"].includes(endpoint.hostname)
    || !Number.isInteger(port)
    || port < 1
    || port > 65535
    || endpoint.pathname !== "/"
    || endpoint.username
    || endpoint.password
    || endpoint.search
    || endpoint.hash
  ) {
    throw new Error(`${variable} must be a loopback host and port.`);
  }
  return endpoint;
}

export const authEmulatorEndpoint = readLoopbackEndpoint(
  "NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST",
  "127.0.0.1:9099",
);
export const firestoreEmulatorEndpoint = readLoopbackEndpoint(
  "NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST",
  "127.0.0.1:8080",
);
export const storageEmulatorEndpoint = readLoopbackEndpoint(
  "NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST",
  "127.0.0.1:9199",
);
export const allowedEmulatorPorts = new Set([
  authEmulatorEndpoint.port,
  firestoreEmulatorEndpoint.port,
  storageEmulatorEndpoint.port,
]);

export function authEmulatorUrl(path: string) {
  return new URL(path, authEmulatorEndpoint).toString();
}
