import { nanoid } from "nanoid";
import { getDb, nowIso, schema } from "../db";
import { env } from "../env";
import { LlmError } from "../errors";
import { PROMPTS, type PromptKey, type PromptOutput } from "../prompts/defs";
import { getPrompt, renderTemplate } from "../prompts/store";
import { toStrictJsonSchema } from "./json-schema";
import { callOpenAI } from "./openai";
import { replay } from "./recorded";
import { fingerprint, type LlmRequest, type LlmResult } from "./request";

const MAX_ATTEMPTS = 3;

export type Answerer = (request: LlmRequest) => Promise<LlmResult>;

let answerer: Answerer | null = null;

/** Replaces the source of answers: used by the recording script and the tests. `null` restores the default. */
export function setAnswerer(fn: Answerer | null) {
  answerer = fn;
}

/**
 * Runs a prompt: takes its text from the store, fills in the variables, gets an answer,
 * checks it against the schema and writes the call to the log. Network failures and answers
 * that do not match the schema are retried.
 */
export async function runPrompt<K extends PromptKey>(
  key: K,
  vars: Record<string, unknown>,
  options: { about: string; signal?: AbortSignal },
): Promise<{ data: PromptOutput<K>; promptVersion: number }> {
  const def = PROMPTS[key];
  const stored = await getPrompt(key);
  const live = env.llm.mode === "live";
  const answer = answerer ?? (live ? callOpenAI : replay);
  const request: LlmRequest = {
    key,
    about: options.about,
    system: stored.system,
    user: renderTemplate(stored.user, vars),
    jsonSchema: toStrictJsonSchema(def.schema),
    reasoningEffort: def.reasoning,
    fingerprint: fingerprint(key, stored, vars),
    signal: options.signal,
  };
  const entry = {
    promptKey: key,
    promptVersion: stored.version,
    model: live ? env.llm.model : "recorded",
    context: options.about,
    input: request.user,
  };

  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    try {
      const res = await answer(request);
      const data = parseAnswer(def.schema, res.text) as PromptOutput<K>;
      await log({ ...entry, ...res, output: res.text, status: "ok", durationMs: Date.now() - started });
      return { data, promptVersion: stored.version };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await log({ ...entry, output: null, status: "error", error: message, durationMs: Date.now() - started });
      const again = e instanceof LlmError && e.retryable && !options.signal?.aborted && attempt < MAX_ATTEMPTS;
      if (!again) throw e;
      await new Promise((r) => setTimeout(r, env.llm.retryDelayMs * attempt));
    }
  }
}

function parseAnswer(answerSchema: (typeof PROMPTS)[PromptKey]["schema"], text: string): unknown {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LlmError("The answer is not JSON", true);
  }
  const parsed = answerSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new LlmError(`The answer does not match the schema: ${issue?.path.join(".")} ${issue?.message ?? ""}`, true);
  }
  return parsed.data;
}

type LogEntry = {
  promptKey: string;
  promptVersion: number;
  model: string;
  context: string;
  input: string;
  output: string | null;
  status: "ok" | "error";
  error?: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  durationMs: number;
};

async function log(entry: LogEntry) {
  try {
    const db = await getDb();
    await db.insert(schema.llmRuns).values({
      id: nanoid(),
      promptKey: entry.promptKey,
      promptVersion: entry.promptVersion,
      model: entry.model,
      context: entry.context,
      input: entry.input,
      output: entry.output,
      status: entry.status,
      error: entry.error ?? null,
      inputTokens: entry.inputTokens ?? null,
      outputTokens: entry.outputTokens ?? null,
      durationMs: entry.durationMs,
      createdAt: nowIso(),
    });
  } catch (e) {
    // The log must not break the call itself.
    console.warn("[llm] could not write to the log", e);
  }
}

export type Settled<R> = { ok: true; value: R } | { ok: false; error: string };

/** Runs `fn` over the items with a limit on simultaneous calls; one failure does not stop the rest. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<Array<Settled<R>>> {
  const results: Array<Settled<R>> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await fn(items[i]!) };
      } catch (e) {
        results[i] = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
