// Checks the self-check script's own steps (download, fingerprint, unpack, start, ask, judge, report) with a stand-in
// engine: node scripts/folio-ai/tests/smoke-plumbing.test.mjs   (macOS and Linux only; it needs a shell script engine)
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform === "win32") { console.log("Skipped: this check needs macOS or Linux."); process.exit(0); }
const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..", "..", "..");
const dir = mkdtempSync(join(tmpdir(), "folio-smoke-"));

// A pretend engine download: llama-pretend/llama-server (the stand-in), as a .tar.gz like the real ones.
mkdirSync(join(dir, "pack", "llama-pretend"), { recursive: true });
copyFileSync(join(here, "fake-engine.mjs"), join(dir, "pack", "llama-pretend", "llama-server"));
chmodSync(join(dir, "pack", "llama-pretend", "llama-server"), 0o755);
spawnSync("tar", ["-czf", join(dir, "engine.tar.gz"), "-C", join(dir, "pack"), "llama-pretend"], { stdio: "inherit" });
writeFileSync(join(dir, "model.gguf"), Buffer.alloc(200_000, 7));
writeFileSync(join(dir, "mmproj.gguf"), Buffer.alloc(100_000, 9));
const fingerprint = name => { const bytes = readFileSync(join(dir, name)); return { sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length }; };

const files = createServer((request, response) => {
  try { response.writeHead(200).end(readFileSync(join(dir, request.url.slice(1)))); } catch { response.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(done => files.once("listening", done));
const base = `http://127.0.0.1:${files.address().port}`;

const platforms = ["windows-x64", "macos-arm64", "macos-x64", "linux-x64"];
function manifest({ lie = false } = {}) {
  const engine = { url: `${base}/engine.tar.gz`, ...fingerprint("engine.tar.gz"), archive: "tar.gz" };
  const model = { url: `${base}/model.gguf`, ...fingerprint("model.gguf") };
  if (lie) model.sha256 = "0".repeat(64);
  return {
    version: 1,
    engine: { release: "b-test", args: [], builds: platforms.map(platform => ({ platform, ...engine })) },
    models: [
      { id: "folio-ai", contextSize: 8192, vision: true, minRamGb: 6, files: [{ name: "model.gguf", role: "model", ...model, url: `${base}/model.gguf` }, { name: "mmproj.gguf", role: "mmproj", url: `${base}/mmproj.gguf`, ...fingerprint("mmproj.gguf") }] },
      { id: "folio-ai-lite", contextSize: 4096, vision: false, minRamGb: 3, files: [{ name: "model.gguf", role: "model", ...model }] },
    ],
  };
}

// Run apart from this program: the file server above lives here and has to keep answering while the check downloads.
function selfCheck(modelId, name, extraEnv = {}, extra = [], lie = false) {
  const manifestPath = join(dir, `${name}.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest({ lie })));
  return new Promise(done => {
    const child = spawn("npx", ["--yes", "tsx", join(root, "scripts", "folio-ai", "smoke-test.ts"), "--manifest", manifestPath, "--model", modelId, "--work", join(dir, `work-${name}`), ...extra], { cwd: root, env: { ...process.env, ...extraEnv } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    const timer = setTimeout(() => child.kill(), 240_000);
    child.on("close", status => { clearTimeout(timer); done({ status, stdout, stderr }); });
  });
}

let failures = 0;
const check = (label, condition, detail = "") => { if (!condition) failures += 1; console.log(`${condition ? "PASS" : "FAIL"}  ${label}${condition ? "" : ` — ${detail}`}`); };

let run = await selfCheck("folio-ai", "full");
check("Folio AI passes against a well-behaved engine", run.status === 0 && /SELF-CHECK PASSED/.test(run.stdout), run.stdout.slice(-900) + run.stderr.slice(-400));
check("it asked about a picture and read it", /PASS\s+reads a picture/.test(run.stdout), run.stdout.slice(-900));
check("it counted three usable plans", /Plans that came out usable: 3 of 3/.test(run.stdout), run.stdout.slice(-600));

run = await selfCheck("folio-ai-lite", "lite");
check("Folio AI Lite passes and is not asked about pictures", run.status === 0 && /SELF-CHECK PASSED/.test(run.stdout) && !/reads a picture/.test(run.stdout), run.stdout.slice(-900) + run.stderr.slice(-400));

run = await selfCheck("folio-ai-lite", "garbage", { FAKE_ENGINE_MODE: "garbage" });
check("an engine that does not write plans fails the check", run.status === 1 && /SELF-CHECK FAILED/.test(run.stdout), run.stdout.slice(-600));

run = await selfCheck("folio-ai-lite", "tampered", {}, [], true);
check("a file that does not match its fingerprint stops the check", run.status === 1 && /does not match the manifest/.test(run.stdout + run.stderr), (run.stdout + run.stderr).slice(-600));

files.close();
console.log(failures === 0 ? "\nAll self-check plumbing checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
