// Pretends to be GitHub and Hugging Face so make-manifest.mjs can be tested without the internet.
import { createHash } from "node:crypto";

const bytesFor = name => new TextEncoder().encode(`contents of ${name}`.repeat(50));
export const sha = name => createHash("sha256").update(bytesFor(name)).digest("hex");
const REVISION = "0123456789abcdef0123456789abcdef01234567";
const names = ["llama-b9000-bin-win-cpu-x64.zip", "llama-b9000-bin-macos-arm64.tar.gz", "llama-b9000-bin-macos-x64.tar.gz", "llama-b9000-bin-ubuntu-x64.tar.gz", "llama-b9000-bin-ubuntu-vulkan-x64.tar.gz"];
const json = value => new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } });
const file = name => new Response(bytesFor(name), { status: 200 });

globalThis.fetch = async input => {
  const url = typeof input === "string" ? input : input.url;
  if (/api\.github\.com\/repos\/ggml-org\/llama\.cpp\/releases/.test(url)) {
    return json({ tag_name: "b9000", assets: names.map(name => ({ name, browser_download_url: `https://github.com/ggml-org/llama.cpp/releases/download/b9000/${name}`, digest: process.env.FAKE_BAD_DIGEST ? `sha256:${"0".repeat(64)}` : `sha256:${sha(name)}` })) });
  }
  if (url.startsWith("https://github.com/ggml-org/llama.cpp/releases/download/b9000/")) return file(url.split("/").pop());
  if (/huggingface\.co\/api\/models\/[^/]+\/[^/]+$/.test(url)) return json({ sha: REVISION });
  const tree = url.match(/huggingface\.co\/api\/models\/([^/]+\/[^/]+)\/tree\/(.+)$/);
  if (tree) {
    const files = tree[1].includes("gemma-4") ? ["gemma-4-E2B-it-Q4_K_M.gguf", "mmproj-F16.gguf", "README.md"] : ["gemma-3-1b-it-Q4_K_M.gguf", "README.md"];
    return json(files.map(path => ({ type: "file", path, size: bytesFor(path).byteLength, lfs: { oid: sha(path), size: bytesFor(path).byteLength } })));
  }
  const resolved = url.match(/huggingface\.co\/[^/]+\/[^/]+\/resolve\/([0-9a-f]{40})\/(.+)$/);
  if (resolved) return file(resolved[2]);
  return new Response("not found", { status: 404, statusText: "Not Found" });
};
