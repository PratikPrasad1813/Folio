// Stand-in for @tauri-apps/plugin-http in tests: the "AI provider" is whatever the test puts in `provider.handler`.
export const provider = {
  /** Every request the app sent: { url, method, headers, body }. */
  requests: [],
  /** (request) => Response | Promise<Response>. */
  handler: async () => new Response("not configured", { status: 500 }),
};

export async function fetch(input, init = {}) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const headers = Object.fromEntries(new Headers(init.headers ?? (typeof input === "object" && "headers" in input ? input.headers : {})));
  const body = typeof init.body === "string" ? init.body : null;
  const request = { url, method: (init.method ?? "GET").toUpperCase(), headers, body, signal: init.signal };
  provider.requests.push(request);
  return provider.handler(request);
}
