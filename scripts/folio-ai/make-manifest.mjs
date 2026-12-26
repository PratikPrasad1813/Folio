// Fills in src-tauri/engine-manifest.json: the exact address, size and SHA-256 fingerprint of every file Folio AI
// is made of. Run by the "Folio AI files" workflow (.github/workflows/folio-ai-files.yml); it can also be run by hand:
//
//   node scripts/folio-ai/make-manifest.mjs --engine b12977 \
//     --folio-ai unsloth/gemma-4-E2B-it-GGUF:gemma-4-E2B-it-Q4_K_M.gguf:mmproj-F16.gguf \
//     --lite ggml-org/gemma-3-1b-it-GGUF:gemma-3-1b-it-Q4_K_M.gguf
//
// Files are never trusted by name alone: each one is downloaded once here and its real fingerprint is written down,
// and, where the host publishes one (Hugging Face does), it must agree. The app refuses any file that does not match.
import { readFile, writeFile } from "node:fs/promises";
import { fingerprint, getJson, HEX64 } from "./files.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, item, index, all) => (item.startsWith("--") ? [...pairs, [item.slice(2), all[index + 1]]] : pairs), []));
const out = args.out ?? "src-tauri/engine-manifest.json";
// A fixed llama.cpp build, not "latest": the "latest" release holds no program files, and newer builds have none for
// Intel Macs. Choose a new one only after checking it has a file for every computer listed below.
const engineWanted = args.engine ?? "b12977";
const folioAi = (args["folio-ai"] ?? "unsloth/gemma-4-E2B-it-GGUF:gemma-4-E2B-it-Q4_K_M.gguf:mmproj-F16.gguf").split(":");
const lite = (args.lite ?? "ggml-org/gemma-3-1b-it-GGUF:gemma-3-1b-it-Q4_K_M.gguf").split(":");
const token = process.env.GITHUB_TOKEN;

const manifest = JSON.parse(await readFile(out, "utf8"));

/* ---- the engine: llama.cpp's own release files ---- */
const release = await getJson(
  engineWanted === "latest" ? "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest" : `https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/${engineWanted}`,
  { token },
);
console.log(`llama.cpp release ${release.tag_name}`);
manifest.engine.release = release.tag_name;

// The first pattern that matches an asset wins. "cpu" builds pick the fastest code the computer supports by themselves.
const WANTED = {
  "windows-x64": [/^llama-.*-bin-win-cpu-x64\.zip$/, /^llama-.*-bin-win-avx2-x64\.zip$/],
  "macos-arm64": [/^llama-.*-bin-macos-arm64\.(tar\.gz|zip)$/],
  "macos-x64": [/^llama-.*-bin-macos-x64\.(tar\.gz|zip)$/],
  "linux-x64": [/^llama-.*-bin-ubuntu-x64\.(tar\.gz|zip)$/],
};
for (const build of manifest.engine.builds) {
  const asset = WANTED[build.platform].map(pattern => release.assets.find(item => pattern.test(item.name))).find(Boolean);
  if (!asset) {
    throw new Error(`No ${build.platform} file in llama.cpp ${release.tag_name}. Run this again with the engine b12977. Its files are: ${release.assets.map(item => item.name).join(", ")}`);
  }
  console.log(`  ${build.platform}: ${asset.name}`);
  const print = await fingerprint(asset.browser_download_url);
  // GitHub publishes its own fingerprint for release files; it has to agree with what was downloaded.
  const published = typeof asset.digest === "string" ? asset.digest.replace(/^sha256:/, "") : null;
  if (published && published !== print.sha256) throw new Error(`${asset.name}: GitHub says ${published} but the download is ${print.sha256}`);
  build.url = asset.browser_download_url;
  build.sha256 = print.sha256;
  build.size = print.size;
  build.archive = asset.name.endsWith(".zip") ? "zip" : "tar.gz";
}

/* ---- the models: Hugging Face files, pinned to one exact revision so the address never changes under us ---- */
async function pinned(repo, fileName) {
  const info = await getJson(`https://huggingface.co/api/models/${repo}`);
  const revision = info.sha;
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error(`${repo}: no exact revision was given`);
  const tree = await getJson(`https://huggingface.co/api/models/${repo}/tree/${revision}`);
  const entry = tree.find(item => item.path === fileName);
  if (!entry) throw new Error(`${repo} has no file called ${fileName}. It has: ${tree.map(item => item.path).join(", ")}`);
  const url = `https://huggingface.co/${repo}/resolve/${revision}/${fileName}`;
  console.log(`  ${repo}@${revision.slice(0, 8)} ${fileName}`);
  const print = await fingerprint(url);
  const published = entry.lfs?.oid ?? null;
  if (published && published !== print.sha256) throw new Error(`${fileName}: Hugging Face says ${published} but the download is ${print.sha256}`);
  const expected = entry.lfs?.size ?? entry.size;
  if (expected && expected !== print.size) throw new Error(`${fileName}: expected ${expected} bytes, got ${print.size}`);
  return { url, sha256: print.sha256, size: print.size };
}

const modelById = id => manifest.models.find(model => model.id === id);
for (const [id, [repo, modelFile, projectorFile]] of [["folio-ai", folioAi], ["folio-ai-lite", lite]]) {
  const model = modelById(id);
  for (const file of model.files) {
    const source = file.role === "mmproj" ? projectorFile : modelFile;
    if (!source) throw new Error(`${id} needs a ${file.role} file name`);
    Object.assign(file, await pinned(repo, source));
  }
}

/* ---- the same checks the app makes, before anything is written ---- */
const entries = [...manifest.engine.builds, ...manifest.models.flatMap(model => model.files)];
for (const entry of entries) {
  if (!entry.url.startsWith("https://") || !HEX64.test(entry.sha256) || !(entry.size > 0)) throw new Error(`An entry is incomplete: ${JSON.stringify(entry)}`);
}
await writeFile(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`\nWrote ${out}`);
