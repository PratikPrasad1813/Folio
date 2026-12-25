import test from "node:test";
import assert from "node:assert/strict";
import { bearerToken, clientIp, emailOrigin, forwardedSignIn, isAllowedDesktopOrigin, sameOrigin } from "@/lib/request-origin";

/**
 * These rules decide who may change data with the sign-in cookie, which address
 * goes into emails, and which visitor a rate limit is counted against. A mistake
 * in any of them is a security hole, so each rule has a test.
 */
const KEYS = ["APP_URL", "NEXT_PUBLIC_APP_URL", "NODE_ENV", "VERCEL", "FOLIO_TRUSTED_PROXY_HOPS"] as const;
const env = process.env as Record<string, string | undefined>;

function withEnv(values: Partial<Record<(typeof KEYS)[number], string>>, run: () => void) {
  const saved = Object.fromEntries(KEYS.map((key) => [key, env[key]]));
  for (const key of KEYS) delete env[key];
  Object.assign(env, values);
  try { run(); } finally {
    for (const key of KEYS) { if (saved[key] === undefined) delete env[key]; else env[key] = saved[key]; }
  }
}

const post = (headers: Record<string, string> = {}, url = "https://folio.example.com/api/tasks") =>
  new Request(url, { method: "POST", headers });

test("a write from Folio's own page is allowed", () => {
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    assert.equal(sameOrigin(post({ origin: "https://folio.example.com" })), true);
  });
});

test("a write from another website is refused", () => {
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    assert.equal(sameOrigin(post({ origin: "https://evil.example.net" })), false);
    assert.equal(sameOrigin(post({ origin: "https://evil.example.net", "sec-fetch-site": "cross-site" })), false);
  });
});

test("a write with no Origin is refused unless the browser says it is same-origin", () => {
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    assert.equal(sameOrigin(post()), false);
    assert.equal(sameOrigin(post({ "sec-fetch-site": "same-origin" })), true);
    assert.equal(sameOrigin(post({ "sec-fetch-site": "none" })), false);
  });
});

test("a read with no Origin is allowed", () => {
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    assert.equal(sameOrigin(new Request("https://folio.example.com/api/tasks")), true);
  });
});

test("a Bearer token (the desktop app) passes without an Origin check", () => {
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    assert.equal(sameOrigin(post({ authorization: "Bearer abc_DEF-123", "sec-fetch-site": "cross-site" })), true);
  });
});

test("a malformed Authorization header does not count as a Bearer token", () => {
  assert.equal(bearerToken("Bearer"), null);
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken("Bearer a b"), null);
  assert.equal(bearerToken("Bearer abc"), "abc");
  assert.equal(bearerToken(null), null);
});

test("emails use the configured address, never the Host header, in production", () => {
  withEnv({ NODE_ENV: "production", APP_URL: "https://folio.example.com/" }, () => {
    assert.equal(emailOrigin(post({ host: "evil.example.net" })), "https://folio.example.com");
  });
  withEnv({ NODE_ENV: "production" }, () => {
    assert.equal(emailOrigin(post({ host: "evil.example.net" })), null);
  });
  withEnv({ NODE_ENV: "development" }, () => {
    assert.equal(emailOrigin(post({ host: "localhost:3000" }, "http://localhost:3000/api/x")), "http://localhost:3000");
  });
});

test("only desktop and local-development origins are accepted for desktop sign-in", () => {
  for (const ok of ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:3000", "http://127.0.0.1:3000"]) {
    assert.equal(isAllowedDesktopOrigin(ok), true, ok);
  }
  for (const bad of ["https://evil.example.net", "https://localhost.evil.net", "http://tauri.localhost.evil.net", "null", ""]) {
    assert.equal(isAllowedDesktopOrigin(bad), false, bad);
  }
});

test("the visitor address cannot be chosen by the visitor", () => {
  // Behind one proxy: the proxy appends the real address at the END. A visitor who sends
  // their own X-Forwarded-For only controls the entries in front of it.
  withEnv({}, () => {
    const request = new Request("https://folio.example.com/", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9" } });
    assert.equal(clientIp(request), "203.0.113.9");
  });
  withEnv({ FOLIO_TRUSTED_PROXY_HOPS: "2" }, () => {
    const request = new Request("https://folio.example.com/", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.1" } });
    assert.equal(clientIp(request), "203.0.113.9");
  });
  withEnv({ VERCEL: "1" }, () => {
    const request = new Request("https://folio.example.com/", { headers: { "x-real-ip": "198.51.100.4", "x-forwarded-for": "6.6.6.6" } });
    assert.equal(clientIp(request), "198.51.100.4");
  });
  withEnv({}, () => assert.equal(clientIp(new Request("https://folio.example.com/")), "unknown"));
});

test("a route calling another route inside the same request is judged the same way", () => {
  const inner = (outer: Request) => new Request("http://folio.internal/api/integrations/google/events", { method: "POST", headers: forwardedSignIn(outer) });
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    const own = post({ origin: "https://folio.example.com", host: "folio.example.com", cookie: "folio_session=abc", "sec-fetch-site": "same-origin" });
    assert.equal(sameOrigin(inner(own)), true);
    assert.equal(inner(own).headers.get("cookie"), "folio_session=abc");
    // A request that would be refused stays refused.
    assert.equal(sameOrigin(inner(post({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }))), false);
    assert.equal(sameOrigin(inner(post({ origin: "https://evil.example" }))), false);
  });
  // A preview address that is not the configured one.
  withEnv({ APP_URL: "https://folio.example.com" }, () => {
    const preview = post({ origin: "https://folio-preview.vercel.app", host: "folio-preview.vercel.app" }, "https://folio-preview.vercel.app/api/ai/actions");
    assert.equal(sameOrigin(preview), true);
    assert.equal(sameOrigin(inner(preview)), true);
  });
});
