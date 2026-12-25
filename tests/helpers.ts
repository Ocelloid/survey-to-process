import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { JobCtx } from "../src/server/jobs";

/** Every test file works with its own empty database and without a key from the environment. */
export function useTempDatabase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "survey-to-process-test-"));
  process.env.DATA_DIR = dir;
  delete process.env.OPENAI_API_KEY;
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
}

export const silentJob: JobCtx = { id: "test", setTotal: async () => {}, progress: async () => {}, tick: async () => {} };

export const readSample = () => JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "sample-survey.json"), "utf8"));
