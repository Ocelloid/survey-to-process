import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { getDb } from "../src/server/db";
import { toStrictJsonSchema } from "../src/server/llm/json-schema";
import { runPrompt } from "../src/server/llm/run";
import { PROMPT_LIST } from "../src/server/prompts/defs";
import { getPrompt, listPromptVersions, savePrompt } from "../src/server/prompts/store";
import { useTempDatabase } from "./helpers";

useTempDatabase();

/** A stand-in for the API: answers with the queued responses one by one and remembers what it was asked. */
const queue: Array<{ status: number; body: unknown }> = [];
const seen: Array<{ auth: string | undefined; body: any }> = [];
const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  seen.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
  const next = queue.shift() ?? { status: 500, body: { error: { message: "nothing queued" } } };
  res.writeHead(next.status, { "content-type": "application/json" });
  res.end(JSON.stringify(next.body));
});

const says = (content: string) => ({
  status: 200,
  body: { choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
});
const good = JSON.stringify({ blockers: [], energizers: ["Packing"], drainers: [] });

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.LLM_RETRY_DELAY_MS = "0";
});
after(() => server.close());
beforeEach(() => {
  queue.length = 0;
  seen.length = 0;
});

const ask = () => runPrompt("work_conditions", { pseudonym: "Employee 1", conditions: [] }, { about: "Employee 1" });
const logged = async () => (await getDb()).query.llmRuns.findMany();

test("answers that break the schema and server errors are retried, and every attempt is logged", async () => {
  queue.push(says("not json"), { status: 503, body: { error: { message: "overloaded" } } }, says(good));
  const { data, promptVersion } = await ask();
  assert.deepEqual(data.energizers, ["Packing"]);
  assert.equal(promptVersion, 1);
  assert.equal(seen.length, 3);

  const [first] = seen;
  assert.equal(first!.auth, "Bearer test-key");
  assert.equal(first!.body.response_format.json_schema.strict, true);
  assert.match(first!.body.messages[1].content, /Employee: Employee 1/);

  const runs = await logged();
  assert.deepEqual(runs.map((r) => r.status).sort(), ["error", "error", "ok"]);
  assert.equal(runs.find((r) => r.status === "ok")!.outputTokens, 5);
});

test("it gives up after three attempts", async () => {
  for (let i = 0; i < 5; i++) queue.push(says(JSON.stringify({ blockers: "none" })));
  await assert.rejects(ask, /does not match the schema/);
  assert.equal(seen.length, 3);
});

test("a wrong key and a refusal are not retried", async () => {
  queue.push({ status: 401, body: { error: { message: "Incorrect API key" } } });
  await assert.rejects(ask, /OpenAI 401: Incorrect API key/);
  assert.equal(seen.length, 1);

  queue.push({ status: 200, body: { choices: [{ message: { content: null, refusal: "I cannot help with this" } }] } });
  await assert.rejects(ask, /refused to answer/);
  assert.equal(seen.length, 2);
});

test("an edited prompt is stored as a new version and used by the next call", async () => {
  await savePrompt("work_conditions", { system: "Find what gets in the way of this work.", user: "{{pseudonym}}", note: "shorter" });
  queue.push(says(good));
  assert.equal((await ask()).promptVersion, 2);
  assert.equal(seen[0]!.body.messages[0].content, "Find what gets in the way of this work.");
  assert.equal(seen[0]!.body.messages[1].content, "Employee 1");
});

test("first calls made at once store the default text as one version", async () => {
  await Promise.all(Array.from({ length: 4 }, () => getPrompt("task_elements")));
  assert.deepEqual((await listPromptVersions("task_elements")).map((v) => v.version), [1]);
});

test("answer schemas follow the strict mode: every property is required and extra ones are forbidden", () => {
  const check = (node: any, where: string) => {
    if (Array.isArray(node)) return node.forEach((n, i) => check(n, `${where}[${i}]`));
    if (!node || typeof node !== "object") return;
    if (node.type === "object") {
      assert.equal(node.additionalProperties, false, where);
      assert.deepEqual(node.required, Object.keys(node.properties), where);
    }
    for (const [key, value] of Object.entries(node)) check(value, `${where}.${key}`);
  };
  for (const prompt of PROMPT_LIST) check(toStrictJsonSchema(prompt.schema), prompt.key);
});
