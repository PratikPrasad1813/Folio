// Runs make-manifest.mjs against pretend servers: node scripts/folio-ai/tests/make-manifest.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha } from "./fake-network.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const script = join(here, "..", "make-manifest.mjs");
const template = join(here, "..", "..", "..", "src-tauri", "engine-manifest.json");

function run(extraEnv = {}, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "folio-manifest-"));
  const out = join(dir, "manifest.json");
  copyFileSync(template, out);
  const result = spawnSync(process.execPath, ["--import", join(here, "fake-network.mjs"), script, "--out", out, ...extra], { encoding: "utf8", env: { ...process.env, ...extraEnv } });
  return { ...result, out };
}

let failures = 0;
const check = (label, condition, detail = "") => { if (!condition) failures += 1; console.log(`${condition ? "PASS" : "FAIL"}  ${label}${condition ? "" : ` — ${detail}`}`); };

const good = run();
check("the generator finishes", good.status === 0, good.stderr + good.stdout);
const manifest = JSON.parse(readFileSync(good.out, "utf8"));
check("the engine release is recorded", manifest.engine.release === "b9000");
check("every engine build has an address, a real fingerprint and a size", manifest.engine.builds.every(build => build.url.startsWith("https://") && /^[0-9a-f]{64}$/.test(build.sha256) && build.size > 0));
check("the Windows build is the CPU zip and macOS and Linux are tar.gz", manifest.engine.builds.find(build => build.platform === "windows-x64").archive === "zip" && manifest.engine.builds.find(build => build.platform === "linux-x64").archive === "tar.gz" && /ubuntu-x64/.test(manifest.engine.builds.find(build => build.platform === "linux-x64").url));
check("the fingerprint is that of the real bytes", manifest.engine.builds.find(build => build.platform === "windows-x64").sha256 === sha("llama-b9000-bin-win-cpu-x64.zip"));
const full = manifest.models.find(model => model.id === "folio-ai");
check("Folio AI has its model and its picture file", full.files.map(item => item.role).join() === "model,mmproj" && full.files.every(item => /\/resolve\/0123456789abcdef0123456789abcdef01234567\//.test(item.url) && /^[0-9a-f]{64}$/.test(item.sha256) && item.size > 0));
check("Folio AI Lite has its model", manifest.models.find(model => model.id === "folio-ai-lite").files.length === 1 && manifest.models.find(model => model.id === "folio-ai-lite").files[0].url.includes("gemma-3-1b-it-Q4_K_M.gguf"));
check("the settings that were already there are kept", full.contextSize === 8192 && full.vision === true && manifest.engine.args[0] === "--no-webui");

const tampered = run({ FAKE_BAD_DIGEST: "1" });
check("a file that does not match its published fingerprint stops everything", tampered.status !== 0 && /GitHub says/.test(tampered.stderr), tampered.stderr.slice(0, 300));
const missing = run({}, ["--lite", "ggml-org/gemma-3-1b-it-GGUF:not-there.gguf"]);
check("a missing model file is reported with the names that exist", missing.status !== 0 && /not-there\.gguf/.test(missing.stderr) && /Q4_K_M/.test(missing.stderr), missing.stderr.slice(0, 300));

console.log(failures === 0 ? "\nAll manifest checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
