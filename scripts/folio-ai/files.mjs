// Shared by make-manifest.mjs and smoke-test.ts: fetching, fingerprinting and unpacking Folio AI's files.
// Plain Node 20+, no dependencies.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawnSync } from "node:child_process";

export const HEX64 = /^[0-9a-f]{64}$/;

export function platformName() {
  if (process.platform === "win32" && process.arch === "x64") return "windows-x64";
  if (process.platform === "darwin" && process.arch === "arm64") return "macos-arm64";
  if (process.platform === "darwin" && process.arch === "x64") return "macos-x64";
  if (process.platform === "linux" && process.arch === "x64") return "linux-x64";
  throw new Error(`This computer (${process.platform} ${process.arch}) is not one Folio AI runs on.`);
}

export async function getJson(url, { token } = {}) {
  const headers = { Accept: "application/json", "User-Agent": "folio-ai-files" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`);
  return response.json();
}

/**
 * Downloads `url` (following redirects), returning its SHA-256 and size. With `to`, the file is also saved there.
 * Tries three times: big files on shared build machines sometimes drop.
 */
export async function fingerprint(url, to) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": "folio-ai-files" }, redirect: "follow" });
      if (!response.ok || !response.body) throw new Error(`answered ${response.status} ${response.statusText}`);
      const hash = createHash("sha256");
      let size = 0;
      const counter = new TransformStream({
        transform(chunk, controller) {
          hash.update(chunk);
          size += chunk.byteLength;
          controller.enqueue(chunk);
        },
      });
      const body = response.body.pipeThrough(counter);
      if (to) await pipeline(Readable.fromWeb(body), createWriteStream(to));
      else for await (const chunk of body) void chunk;
      return { sha256: hash.digest("hex"), size };
    } catch (error) {
      lastError = error;
      console.warn(`  attempt ${attempt} for ${url} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  throw new Error(`Could not download ${url}: ${lastError instanceof Error ? lastError.message : lastError}`);
}

/** Unpacks a .zip or .tar.gz with the computer's own `tar` (Windows 10+ and macOS and Linux all have one that reads both). */
export function unpack(archive, into) {
  // On Windows the system's own tar reads .zip files; a GNU tar that may be found first on the path does not.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  const result = spawnSync(tar, ["-xf", archive, "-C", into], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`Could not unpack ${archive}`);
}

/** The first file called `name` anywhere under `folder`. */
export async function findFile(folder, name) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      const found = await findFile(path, name);
      if (found) return found;
    } else if (entry.name === name) return path;
  }
  return null;
}

export async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

export { mkdir };
