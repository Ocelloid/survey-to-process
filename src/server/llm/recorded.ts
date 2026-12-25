import fs from "node:fs";
import path from "node:path";
import { LlmError } from "../errors";
import type { PromptKey } from "../prompts/defs";
import type { LlmRequest, LlmResult } from "./request";

/**
 * Answers recorded for the bundled sample, one file per model call.
 * They let the app run end to end without an API key.
 */

export type RecordedAnswer = { prompt: PromptKey; about: string; fingerprint: string; answer: unknown };

export const RECORDED_DIR = path.join(process.cwd(), "data", "recorded");

export function readRecorded(): Array<RecordedAnswer & { file: string }> {
  if (!fs.existsSync(RECORDED_DIR)) return [];
  return fs
    .readdirSync(RECORDED_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => ({
      file,
      ...(JSON.parse(fs.readFileSync(path.join(RECORDED_DIR, file), "utf8")) as RecordedAnswer),
    }));
}

let cache: Map<string, unknown> | null = null;

export async function replay(request: LlmRequest): Promise<LlmResult> {
  cache ??= new Map(readRecorded().map((r) => [r.fingerprint, r.answer]));
  if (!cache.has(request.fingerprint)) {
    throw new LlmError(
      "No recorded answer for this input. The app runs without an API key, so it can only replay the bundled sample with unchanged prompts and settings. Set OPENAI_API_KEY in .env.local to send your own data to a model.",
    );
  }
  return { text: JSON.stringify(cache.get(request.fingerprint)), inputTokens: null, outputTokens: null };
}
