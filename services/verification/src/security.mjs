export function parseAllowedOrigins(value) {
  const origins = value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length !== 1) {
    throw new Error("Configure exactly one APP_ORIGIN for verification links.");
  }

  return new Set(
    origins.map((origin) => {
      const parsed = new URL(origin);
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        parsed.username ||
        parsed.password ||
        (parsed.protocol === "http:" && !["localhost", "127.0.0.1"].includes(parsed.hostname))
      ) {
        throw new Error("APP_ORIGIN must be an exact HTTPS origin (HTTP is limited to localhost).");
      }

      return parsed.origin;
    }),
  );
}

export function isAllowedOrigin(origin, allowedOrigins) {
  return typeof origin === "string" && allowedOrigins.has(origin);
}

export function getBearerToken(header) {
  if (typeof header !== "string") return null;
  const match = /^Bearer ([^\s]+)$/i.exec(header);
  return match?.[1] ?? null;
}

export function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}
