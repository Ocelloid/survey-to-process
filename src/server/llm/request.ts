import { createHash } from "node:crypto";
import type { PromptKey } from "../prompts/defs";

/** One model call, whoever answers it: the API, a recorded answer or a test. */
export type LlmRequest = {
  key: PromptKey;
  /** What is being processed: "Employee 7", "Draft". Goes to the log and to recorded answers. */
  about: string;
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  reasoningEffort?: string;
  /** See `fingerprint`. */
  fingerprint: string;
  signal?: AbortSignal;
};

export type LlmResult = { text: string; inputTokens: number | null; outputTokens: number | null };

/**
 * Identifies a request by its prompt text and its data, so that a recorded answer
 * is replayed only for exactly the input it was recorded for.
 * The process title is left out: it is the user's own label and does not change what the answer is about.
 */
export function fingerprint(key: PromptKey, prompt: { system: string; user: string }, vars: Record<string, unknown>): string {
  const { processName: _title, ...data } = vars;
  return createHash("sha256").update(JSON.stringify([key, prompt.system, prompt.user, data])).digest("hex").slice(0, 16);
}
