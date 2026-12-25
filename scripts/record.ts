import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { callOpenAI } from "../src/server/llm/openai";
import { RECORDED_DIR, readRecorded, type RecordedAnswer } from "../src/server/llm/recorded";
import { setAnswerer } from "../src/server/llm/run";
import { runDemo } from "../src/server/pipeline/demo";
import { PROMPTS } from "../src/server/prompts/defs";

/**
 * Fills `data/recorded` with the answers for the bundled sample.
 *
 *   pnpm record            asks the model (needs OPENAI_API_KEY) and replaces the recorded answers
 *   pnpm record --rehash   keeps the answers and updates their fingerprints after an edit of the sample or a prompt
 *
 * The sample is processed in a temporary database, so your own `.data` stays as it is.
 */

const rehash = process.argv.includes("--rehash");
if (!rehash && !process.env.OPENAI_API_KEY) {
  console.error("Set OPENAI_API_KEY to record live answers, or pass --rehash to keep the present ones.");
  process.exit(1);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "survey-to-process-"));
process.env.DATA_DIR = dataDir;

const idOf = (r: { prompt: string; about: string }) => `${r.prompt} / ${r.about}`;
const present = new Map(readRecorded().map((r) => [idOf(r), r.answer]));
const recorded: RecordedAnswer[] = [];

setAnswerer(async (request) => {
  const entry = { prompt: request.key, about: request.about, fingerprint: request.fingerprint };
  if (rehash) {
    const answer = present.get(idOf(entry));
    if (answer === undefined) throw new Error(`There is no recorded answer for ${idOf(entry)}`);
    recorded.push({ ...entry, answer });
    return { text: JSON.stringify(answer), inputTokens: null, outputTokens: null };
  }
  const result = await callOpenAI(request);
  recorded.push({ ...entry, answer: JSON.parse(result.text) });
  return result;
});

const say = async (message?: string) => void (message && console.log(message));
try {
  await runDemo({ id: "record", setTotal: async () => {}, progress: (_done, message) => say(message), tick: say });
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
}

// Old files are replaced only after the whole run has succeeded. A retried call leaves its last answer.
const latest = new Map(recorded.map((r) => [idOf(r), r]));
for (const { file } of readRecorded()) fs.rmSync(path.join(RECORDED_DIR, file));
fs.mkdirSync(RECORDED_DIR, { recursive: true });
for (const r of latest.values()) {
  const about = r.about.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const file = `${PROMPTS[r.prompt].order}-${r.prompt}-${about}.json`;
  fs.writeFileSync(path.join(RECORDED_DIR, file), `${JSON.stringify(r, null, 2)}\n`);
}
console.log(`Recorded ${latest.size} answers`);
process.exit(0);
