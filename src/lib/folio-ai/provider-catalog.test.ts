import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BYOK_PROVIDERS,
  BYOK_PROVIDER_IDS,
  CLOUD_PROVIDER_IDS,
  LOCAL_PROVIDER_IDS,
  ONDEVICE_PROVIDER_IDS,
} from "@/lib/folio-ai/provider-catalog";

const readJson = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8"));

test("every provider is complete and has its logo", () => {
  assert.equal(new Set(BYOK_PROVIDER_IDS).size, BYOK_PROVIDER_IDS.length, "a provider is listed twice");
  // Folio AI and Folio AI Lite are in the catalog but are not providers a key can be saved for.
  assert.equal(BYOK_PROVIDER_IDS.some(id => (ONDEVICE_PROVIDER_IDS as readonly string[]).includes(id)), false, "an on-computer model must not be a key provider");
  assert.deepEqual(Object.keys(BYOK_PROVIDERS).sort(), [...BYOK_PROVIDER_IDS, ...ONDEVICE_PROVIDER_IDS].sort());
  for (const id of [...BYOK_PROVIDER_IDS, ...ONDEVICE_PROVIDER_IDS]) {
    const meta = BYOK_PROVIDERS[id];
    assert.equal(meta.id, id);
    assert.ok(meta.label && meta.shortLabel && meta.brand && meta.keyHint && meta.keyLabel, `${id} is missing a name or hint`);
    assert.ok(existsSync(resolve(`public/providers/${meta.logo}.svg`)), `${id} has no logo file`);
    assert.equal(new URL(meta.keyUrl).protocol, "https:", `${id} key page must be https`);
    const site = new URL(meta.website);
    assert.equal(site.protocol, "https:", `${id} website must be https`);
    assert.ok(!site.username && !site.password, `${id} website must not carry a login`);
  }
});

/** The address a provider's model list is read from (Anthropic's list goes through its own SDK). */
function listUrl(list: { format: string; url?: string }): string | undefined {
  return list.url;
}

test("cloud providers use secure addresses and offer their default model", () => {
  for (const id of CLOUD_PROVIDER_IDS) {
    const meta = BYOK_PROVIDERS[id];
    assert.ok(meta.models.some(model => model.id === meta.defaultModel), `${id} default model is not in its list`);
    for (const url of [meta.wire.baseURL, listUrl(meta.wire.modelList)]) {
      if (url) assert.equal(new URL(url).protocol, "https:", `${id} must use https`);
    }
  }
});

test("offline apps are only ever reached on this computer", () => {
  for (const id of LOCAL_PROVIDER_IDS) {
    const meta = BYOK_PROVIDERS[id];
    for (const url of [meta.wire.baseURL, listUrl(meta.wire.modelList)]) {
      assert.equal(new URL(url!).hostname, "localhost", `${id} must stay on this computer`);
    }
  }
});

test("the desktop app is allowed to reach every provider a local user can pick", () => {
  const capability = readJson("src-tauri/capabilities/default.json") as {
    permissions: Array<string | { identifier: string; allow?: { url: string }[] }>;
  };
  const http = capability.permissions.find(entry => typeof entry !== "string" && entry.identifier === "http:default");
  assert.ok(http && typeof http !== "string" && http.allow, "the desktop app has no network allow list");
  // An entry with a wildcard port ("http://127.0.0.1:*") is Folio AI's own engine on this computer, not a provider.
  const allowed = new Set(http.allow!.filter(entry => !entry.url.includes(":*")).map(entry => new URL(entry.url).origin));
  assert.ok(http.allow!.some(entry => entry.url === "http://127.0.0.1:*"), "Folio AI's own engine on this computer must be reachable");
  for (const id of BYOK_PROVIDER_IDS) {
    const meta = BYOK_PROVIDERS[id];
    for (const url of [meta.wire.baseURL, listUrl(meta.wire.modelList)]) {
      if (url) assert.ok(allowed.has(new URL(url).origin), `${id}: ${new URL(url).origin} is missing from the desktop allow list`);
    }
  }
});

test("the database accepts every provider id", () => {
  const sql = readFileSync(resolve("drizzle/0016_byok_more_providers.sql"), "utf8");
  const pattern = /~ '([^']+)'/.exec(sql)?.[1];
  assert.ok(pattern, "the provider check is missing from the migration");
  for (const id of BYOK_PROVIDER_IDS) assert.match(id, new RegExp(pattern));
});
