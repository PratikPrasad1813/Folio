#!/usr/bin/env node
// Stands in for llama-server in the plumbing test: the same command line, /health and /v1/chat/completions,
// answering with canned replies. It proves the self-check's own steps work; it says nothing about a real model.
import { createServer } from "node:http";

const argv = process.argv.slice(2);
const option = name => argv[argv.indexOf(name) + 1];
const port = Number(option("--port"));
const key = option("--api-key");
const mode = process.env.FAKE_ENGINE_MODE ?? "good";

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

function answer(messages) {
  const system = messages.find(message => message.role === "system")?.content ?? "";
  const last = messages.at(-1);
  const asked = typeof last?.content === "string" ? last.content : (last?.content ?? []).map(part => part.text ?? "").join(" ");
  const pictured = JSON.stringify(last?.content ?? "").includes("image_url");
  if (mode === "garbage") return "I am not sure what you mean.";
  if (pictured) return "Red";
  const idOf = name => system.match(new RegExp(`\\[([0-9a-f-]{36})\\] “${name}”`))?.[1];
  const plan = actions => `Sure, here is the plan.\n[AI_ACTION_PLAN]${JSON.stringify({ actions })}[/AI_ACTION_PLAN]`;
  if (/Buy seeds/i.test(asked)) return plan([{ id: "create_task", params: { title: "Buy seeds", projectId: idOf("Garden"), dueDate: tomorrow() } }]);
  if (/compost/i.test(asked)) return plan([{ id: "complete_task", params: { taskId: idOf("Order compost") } }]);
  if (/birthday/i.test(asked)) return plan([{ id: "create_project", params: { name: "Birthday party", description: "Plan the party for my sister." } }]);
  if (/capital of France/i.test(asked)) return "That one is outside Folio, but Paris. I can help with your projects and tasks if you like.";
  return "Hi! I can help you plan projects, add tasks and keep your work organised.";
}

createServer((request, response) => {
  // Like llama-server: /health is open to anyone, everything else needs the key.
  if (request.url === "/health") { response.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}'); return; }
  if (request.headers.authorization !== `Bearer ${key}`) { response.writeHead(401).end("no"); return; }
  if (request.method === "POST" && request.url === "/v1/chat/completions") {
    let body = "";
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      const text = answer(JSON.parse(body).messages);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const send = delta => response.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "fake", choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
      for (const piece of text.match(/.{1,12}/gs) ?? []) send({ content: piece });
      response.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "fake", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\ndata: [DONE]\n\n`);
      response.end();
    });
    return;
  }
  response.writeHead(404).end("not found");
}).listen(port, "127.0.0.1");
