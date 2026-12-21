export function shouldInitializeFirebaseAppCheck({
  useEmulators,
  siteKey,
}: {
  useEmulators: boolean;
  siteKey: string | undefined;
}) {
  return !useEmulators && Boolean(siteKey?.trim());
}

export function getFirebaseAppCheckHeader(token: string): Record<string, string> {
  return token ? { "X-Firebase-AppCheck": token } : {};
}
