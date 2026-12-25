import { z } from "zod";
import { notFound, readJson, route } from "@/server/http";
import { PROMPTS, type PromptKey } from "@/server/prompts/defs";
import { listPromptVersions, savePrompt } from "@/server/prompts/store";

type P = { key: string };

const isKey = (k: string): k is PromptKey => k in PROMPTS;

export const GET = route<P>(async (_req, { key }) => {
  if (!isKey(key)) throw notFound("Prompt not found");
  return { versions: await listPromptVersions(key), defaults: { system: PROMPTS[key].system, user: PROMPTS[key].user } };
});

const schema = z.object({
  system: z.string().min(20).max(40_000),
  user: z.string().min(5).max(20_000),
  note: z.string().max(300).nullish(),
});

export const PUT = route<P>(async (req, { key }) => {
  if (!isKey(key)) throw notFound("Prompt not found");
  const body = schema.parse(await readJson(req));
  return { prompt: await savePrompt(key, body) };
});
