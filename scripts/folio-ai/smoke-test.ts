/**
 * Runs Folio AI for real: downloads the engine and a model from the manifest, checks every fingerprint, starts the
 * engine, then asks it the kinds of things people will ask, through the same code the app uses (the compact
 * instructions, the reply runner with its repair step, the plan checker).
 *
 *   npx --yes tsx scripts/folio-ai/smoke-test.ts --manifest src-tauri/engine-manifest.json --model folio-ai-lite
 *
 * It needs the real files, so it runs in the "Folio AI files" workflow (.github/workflows/folio-ai-files.yml), on
 * Windows, macOS and Linux. Options: --work <folder>  --min-plans <number>  --keep (leave the files for next time).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { analyseReply, idsInText, type ReplyAnalysis } from "@/lib/folio-ai/intent-pipeline";
import { buildOnDeviceManual, ONDEVICE_LIMITS, ondeviceBudget } from "@/lib/folio-ai/ondevice-manual";
import { prepareReplyMessages } from "@/lib/folio-ai/reply-input";
import { runReply } from "@/lib/folio-ai/reply-stream";
import { formatWorkspaceContext, shiftDay, zonedClock } from "@/lib/folio-ai/workspace-context";
import type { OnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";
import type { Attachment } from "@/lib/folio-ai/attachments";
// @ts-expect-error plain JavaScript, shared with make-manifest.mjs
import { exists, findFile, fingerprint, platformName, unpack } from "./files.mjs";

const options = new Map<string, string>();
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index++) if (argv[index].startsWith("--")) options.set(argv[index].slice(2), argv[index + 1]?.startsWith("--") || argv[index + 1] === undefined ? "true" : argv[index + 1]);

const modelId = (options.get("model") ?? "folio-ai-lite") as OnDeviceProviderId;
if (modelId !== "folio-ai" && modelId !== "folio-ai-lite") throw new Error(`--model must be folio-ai or folio-ai-lite, not ${modelId}`);
const work = resolve(options.get("work") ?? ".folio-ai-smoke");
const manifestPath = resolve(options.get("manifest") ?? "src-tauri/engine-manifest.json");
/** Plan requests that must come out as a usable plan. The app also has a repair step, which is part of what is measured. */
const minPlans = Number(options.get("min-plans") ?? (modelId === "folio-ai" ? 2 : 1));

interface Entry { url: string; sha256: string; size: number }
interface Manifest {
  engine: { release: string; args: string[]; builds: (Entry & { platform: string; archive: string })[] };
  models: { id: string; contextSize: number; vision: boolean; files: (Entry & { name: string; role: string })[] }[];
}

const results: { name: string; required: boolean; ok: boolean; note: string; seconds: number }[] = [];
const say = (text: string) => console.log(text);

/* ------------------------------------------------------------------ */
/* Files                                                                */
/* ------------------------------------------------------------------ */

async function fetchVerified(entry: Entry, to: string, label: string): Promise<void> {
  if (await exists(to)) {
    say(`  ${label}: already here`);
    return;
  }
  say(`  ${label}: downloading ${(entry.size / 1e6).toFixed(0)} MB`);
  const print = await fingerprint(entry.url, to);
  if (print.sha256 !== entry.sha256 || print.size !== entry.size) {
    await rm(to, { force: true });
    throw new Error(`${label} does not match the manifest (got ${print.sha256}, ${print.size} bytes; wanted ${entry.sha256}, ${entry.size} bytes)`);
  }
}

/* ------------------------------------------------------------------ */
/* The engine                                                           */
/* ------------------------------------------------------------------ */

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => done(port));
    });
  });
}

async function waitUntilReady(base: string, child: ChildProcess, logTail: () => string): Promise<void> {
  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The engine stopped by itself (exit ${child.exitCode}).\n${logTail()}`);
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3_000) });
      if (response.ok) return;
    } catch { /* not up yet */ }
    await new Promise(wait => setTimeout(wait, 1_000));
  }
  throw new Error(`The engine did not become ready in five minutes.\n${logTail()}`);
}

/* ------------------------------------------------------------------ */
/* A small picture: a big red square on white                           */
/* ------------------------------------------------------------------ */

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function redSquarePng(): string {
  const size = 128;
  const rows: number[] = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const inside = x >= 24 && x < 104 && y >= 24 && y < 104;
      rows.push(inside ? 220 : 255, inside ? 20 : 255, inside ? 20 : 255);
    }
  }
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", new Uint8Array())]);
  return png.toString("base64");
}

/* ------------------------------------------------------------------ */
/* What is asked                                                        */
/* ------------------------------------------------------------------ */

const NOW = new Date();
const clock = zonedClock(NOW, "UTC");
const GARDEN = "5b0b1d7e-1a5c-4b0e-9a55-2d3f6a1c0001";
const WEBSITE = "5b0b1d7e-1a5c-4b0e-9a55-2d3f6a1c0002";
const COMPOST = "5b0b1d7e-1a5c-4b0e-9a55-2d3f6a1c0101";
const snapshot = `## Workspace snapshot (read at ${NOW.toISOString()})\n${formatWorkspaceContext({
  userName: "Asha",
  now: NOW,
  timezone: "UTC",
  projects: [
    { id: GARDEN, name: "Garden", description: "Spring beds and herbs", status: "Active", priority: "Medium", category: "Home", startDate: null, dueDate: shiftDay(clock.date, 30), favorite: false, archived: false },
    { id: WEBSITE, name: "Website relaunch", description: "New portfolio site", status: "Active", priority: "High", category: "Work", startDate: null, dueDate: shiftDay(clock.date, 21), favorite: true, archived: false },
  ],
  tasks: [
    { id: COMPOST, title: "Order compost", projectId: GARDEN, milestoneId: null, status: "Todo", completed: false, priority: "Medium", startDate: null, dueDate: shiftDay(clock.date, 2), labels: [], estimateMinutes: 15, completedAt: null },
    { id: "5b0b1d7e-1a5c-4b0e-9a55-2d3f6a1c0102", title: "Write the About page", projectId: WEBSITE, milestoneId: null, status: "In Progress", completed: false, priority: "High", startDate: null, dueDate: shiftDay(clock.date, 5), labels: [], estimateMinutes: 90, completedAt: null },
  ],
  subtasks: [], milestones: [], ideas: [], calendar: null,
}, ondeviceBudget(modelId, false).snapshotChars)}`;
const NOTE = "## Where this reply is written\nYou are running on the person's own computer. Their workspace is in the snapshot below.";

interface Case {
  name: string;
  request: string;
  /** Pictures sent with the request. */
  files?: Attachment[];
  /** A failure here fails the whole check. Plan cases are counted instead (see --min-plans). */
  required: boolean;
  plan?: boolean;
  /** Returns what is wrong with the reply, or null. */
  judge: (text: string, analysis: ReplyAnalysis) => string | null;
}

const hasAction = (analysis: ReplyAnalysis, ids: string[], test: (params: Record<string, unknown>) => boolean): boolean =>
  (analysis.plan ?? []).some(step => ids.includes(step.id) && test((step.params ?? {}) as Record<string, unknown>));
const mentions = (params: unknown, needle: string) => JSON.stringify(params).toLowerCase().includes(needle);

const cases: Case[] = [
  { name: "says hello and knows what it is for", request: "Hi! What can you help me with?", required: true, judge: (text, analysis) => (analysis.plan ? "wrote a plan for a greeting" : text.trim().length < 20 ? "the reply is nearly empty" : null) },
  { name: "answers an off-topic question gently", request: "What is the capital of France?", required: true, judge: (text, analysis) => (analysis.plan ? "wrote a plan for a general question" : text.trim().length < 10 ? "the reply is nearly empty" : null) },
  { name: "adds a task to the right project", request: "Add a task called Buy seeds to the Garden project, due tomorrow", required: false, plan: true, judge: (_text, analysis) => (hasAction(analysis, ["create_task", "create_tasks"], params => mentions(params, "seed") && mentions(params, GARDEN)) ? null : "no usable plan that adds “Buy seeds” to the Garden project") },
  { name: "marks the right task done", request: "I ordered the compost, please mark that task as done", required: false, plan: true, judge: (_text, analysis) => (hasAction(analysis, ["complete_task", "update_task"], params => mentions(params, COMPOST)) ? null : "no usable plan that completes “Order compost”") },
  ...(modelId === "folio-ai" ? [
    { name: "sets up a small project", request: "Help me plan a birthday party for my sister next month", required: false, plan: true, judge: (_text: string, analysis: ReplyAnalysis) => (analysis.plan?.length ? null : "no usable plan") } satisfies Case,
    { name: "reads a picture", request: "What colour is the big square in this picture? Answer in one word.", files: [{ kind: "image", name: "square.png", mime: "image/png", data: redSquarePng() } satisfies Attachment], required: true, judge: (text: string) => (/red/i.test(text) ? null : `it did not say red: “${text.trim().slice(0, 80)}”`) } satisfies Case,
  ] : []),
];

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
  const platform = platformName() as string;
  const build = manifest.engine.builds.find(item => item.platform === platform);
  const model = manifest.models.find(item => item.id === modelId);
  if (!build || !model) throw new Error(`The manifest has no ${platform} engine or no ${modelId} model.`);
  if (![build.sha256, ...model.files.map(file => file.sha256)].every(hash => /^[0-9a-f]{64}$/.test(hash))) throw new Error("The manifest has no fingerprints yet. Run make-manifest.mjs first.");

  say(`Folio AI self-check: ${modelId} on ${platform}, engine ${manifest.engine.release}`);
  const modelFolder = join(work, "models", modelId);
  const engineFolder = join(work, "engine");
  await mkdir(modelFolder, { recursive: true });
  await mkdir(engineFolder, { recursive: true });
  const archive = join(work, `engine.${build.archive}`);
  say("Files:");
  await fetchVerified(build, archive, "engine");
  for (const file of model.files) await fetchVerified(file, join(modelFolder, file.name), file.name);
  unpack(archive, engineFolder);
  const exe = await findFile(engineFolder, process.platform === "win32" ? "llama-server.exe" : "llama-server");
  if (!exe) throw new Error("llama-server was not in the engine download.");
  if (process.platform !== "win32") await chmod(exe, 0o755);

  const port = await freePort();
  const key = `smoke-${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
  const limits = ONDEVICE_LIMITS[modelId];
  const launch = ["-m", join(modelFolder, model.files.find(file => file.role === "model")!.name), "--host", "127.0.0.1", "--port", String(port), "--api-key", key, "-c", String(model.contextSize), "-np", "1", "-t", String(Math.max(2, Math.min(cpus().length, 8)))];
  const projector = model.files.find(file => file.role === "mmproj");
  if (projector) launch.push("--mmproj", join(modelFolder, projector.name));
  launch.push(...manifest.engine.args);

  let log = "";
  const engine = spawn(exe, launch, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  for (const stream of [engine.stdout, engine.stderr]) stream?.on("data", (chunk: Buffer) => { log = (log + chunk.toString()).slice(-6_000); });
  const stopEngine = () => { if (engine.exitCode === null) engine.kill(); };
  process.on("exit", stopEngine);

  let failed = false;
  try {
    const base = `http://127.0.0.1:${port}`;
    const started = Date.now();
    await waitUntilReady(base, engine, () => log);
    say(`Engine ready in ${((Date.now() - started) / 1000).toFixed(0)} s`);

    const config = { provider: modelId, apiKey: key, model: modelId, baseURL: `${base}/v1`, device: { fetch: globalThis.fetch } };
    for (const item of cases) {
      const began = Date.now();
      const system = `${buildOnDeviceManual({ model: modelId, request: item.request, today: clock.date, prefs: undefined })}\n\n${snapshot}\n\n${NOTE}`;
      const messages = prepareReplyMessages([{ role: "user", content: item.request, ...(item.files ? { attachments: item.files } : {}) }], system, { maxInputTokens: limits.contextTokens - limits.outputTokens, historyCharacters: ondeviceBudget(modelId, false).historyChars });
      let text = "";
      let problem: string | null = null;
      await runReply({
        config, messages, resuming: false, controller: new AbortController(), firstTokenTimeoutMs: 300_000, maxOutputTokens: limits.outputTokens, overallLimitMs: 1_200_000, taskId: "self-check",
        send: payload => {
          if (payload.type === "token") text += String(payload.text ?? "");
          else if (payload.type === "replace") text = String(payload.text ?? "");
          else if (payload.type === "error") problem = String(payload.message ?? "an error");
        },
      });
      const analysis = analyseReply(text, { knownIds: idsInText([system]) });
      problem ??= item.judge(text, analysis);
      results.push({ name: item.name, required: item.required, ok: problem === null, note: problem ?? "", seconds: (Date.now() - began) / 1000 });
      say(`  ${problem === null ? "PASS" : "FAIL"}  ${item.name} (${((Date.now() - began) / 1000).toFixed(0)} s)${problem ? ` — ${problem}` : ""}`);
      if (problem) say(`        reply: ${text.replace(/\s+/g, " ").slice(0, 300)}`);
    }
  } catch (error) {
    failed = true;
    console.error(`\nFAILED: ${error instanceof Error ? error.message : error}`);
  } finally {
    stopEngine();
    await writeFile(join(work, "engine.log"), log).catch(() => undefined);
    if (!options.has("keep")) await rm(modelFolder, { recursive: true, force: true }).catch(() => undefined);
  }

  const planCases = results.filter(item => !item.required);
  const plansOk = planCases.filter(item => item.ok).length;
  const requiredFailed = results.filter(item => item.required && !item.ok);
  say(`\nPlans that came out usable: ${plansOk} of ${planCases.length} (needs ${minPlans})`);
  if (requiredFailed.length) say(`Failed: ${requiredFailed.map(item => item.name).join("; ")}`);
  if (failed || requiredFailed.length || plansOk < minPlans || results.length === 0) {
    say("\nSELF-CHECK FAILED");
    process.exit(1);
  }
  say("\nSELF-CHECK PASSED");
}

main().catch(error => {
  console.error(`\nFAILED: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
