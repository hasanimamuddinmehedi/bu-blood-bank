import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const workspaceMarker = join(tmpdir(), "bu-blood-bank-playwright-workspace.txt");

export async function createAppWorkspace() {
  const workspace = await mkdtemp(join(tmpdir(), "bu-blood-bank-playwright-"));
  await writeFile(workspaceMarker, workspace, { flag: "w" });
  return workspace;
}

export async function cleanupAppWorkspace() {
  let workspace;
  try {
    workspace = resolve((await readFile(workspaceMarker, "utf8")).trim());
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  if (dirname(workspace) !== resolve(tmpdir()) || !basename(workspace).startsWith("bu-blood-bank-playwright-")) {
    throw new Error("Refusing to clean an unrecognized Playwright workspace.");
  }
  let entries;
  try {
    entries = await readdir(workspace, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      await unlink(workspaceMarker);
      return;
    }
    throw error;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      await unlink(join(workspace, entry.name));
    }
  }
  await rm(workspace, { recursive: true, force: true });
  await unlink(workspaceMarker);
}
