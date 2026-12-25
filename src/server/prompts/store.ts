import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, nowIso, schema } from "../db";
import { PROMPTS, type PromptKey } from "./defs";

export type StoredPrompt = { key: PromptKey; version: number; system: string; user: string; updatedAt: string };

/** The current text of a prompt. On first access the default text is stored as version 1. */
export async function getPrompt(key: PromptKey): Promise<StoredPrompt> {
  const db = await getDb();
  const row = await db.query.prompts.findFirst({ where: eq(schema.prompts.key, key) });
  if (row) return { ...row, key };
  const def = PROMPTS[key];
  const now = nowIso();
  await db
    .insert(schema.prompts)
    .values({ key, version: 1, system: def.system, user: def.user, updatedAt: now })
    .onConflictDoNothing();
  // People are processed in parallel, so several first calls may get here at once: the id keeps one row.
  await db
    .insert(schema.promptVersions)
    .values({ id: `${key}:1`, key, version: 1, system: def.system, user: def.user, note: "Default text", createdAt: now })
    .onConflictDoNothing();
  return { key, version: 1, system: def.system, user: def.user, updatedAt: now };
}

export async function savePrompt(
  key: PromptKey,
  next: { system: string; user: string; note?: string | null },
): Promise<StoredPrompt> {
  const db = await getDb();
  const current = await getPrompt(key);
  if (current.system === next.system && current.user === next.user) return current;
  const version = current.version + 1;
  const now = nowIso();
  await db
    .update(schema.prompts)
    .set({ version, system: next.system, user: next.user, updatedAt: now })
    .where(eq(schema.prompts.key, key));
  await db.insert(schema.promptVersions).values({
    id: nanoid(),
    key,
    version,
    system: next.system,
    user: next.user,
    note: next.note?.trim() || null,
    createdAt: now,
  });
  return { key, version, system: next.system, user: next.user, updatedAt: now };
}

export async function listPromptVersions(key: PromptKey) {
  const db = await getDb();
  await getPrompt(key);
  return db.query.promptVersions.findMany({
    where: eq(schema.promptVersions.key, key),
    orderBy: desc(schema.promptVersions.version),
  });
}

/** Fills in variables like {{name}}; objects and arrays are serialised to JSON. */
export function renderTemplate(template: string, vars: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, name: string) => {
    const v = vars[name];
    if (v === undefined || v === null || v === "") return "—";
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    return JSON.stringify(v, null, 1);
  });
}
