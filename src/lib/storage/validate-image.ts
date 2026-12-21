const extensionsByMimeType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function getValidatedImageExtension(
  file: File,
  maxBytes: number,
): Promise<string | null> {
  const extension = extensionsByMimeType[file.type];
  if (!extension || file.size === 0 || file.size > maxBytes) return null;

  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const validSignature =
    (file.type === "image/jpeg" &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff) ||
    (file.type === "image/png" &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a) ||
    (file.type === "image/webp" &&
      String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...header.slice(8, 12)) === "WEBP");

  return validSignature ? extension : null;
}
