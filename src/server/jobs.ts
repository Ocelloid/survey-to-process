import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { JobState } from "@/lib/types";
import { getDb, nowIso, schema } from "./db";

/**
 * Background jobs inside the server process: model calls take tens of seconds,
 * so the route returns an id at once and the interface polls the state.
 */

export type JobCtx = {
  id: string;
  setTotal(total: number): Promise<void>;
  progress(done: number, message?: string): Promise<void>;
  tick(message?: string): Promise<void>;
};

export async function startJob(
  kind: string,
  title: string,
  total: number,
  fn: (ctx: JobCtx) => Promise<unknown>,
): Promise<string> {
  const db = await getDb();
  const id = nanoid(12);
  await db.insert(schema.jobs).values({
    id,
    kind,
    title,
    status: "running",
    done: 0,
    total,
    message: null,
    error: null,
    result: null,
    createdAt: nowIso(),
    finishedAt: null,
  });

  let done = 0;
  const ctx: JobCtx = {
    id,
    async setTotal(t) {
      await db.update(schema.jobs).set({ total: t }).where(eq(schema.jobs.id, id));
    },
    async progress(d, message) {
      done = d;
      await db
        .update(schema.jobs)
        .set({ done: d, ...(message !== undefined ? { message } : {}) })
        .where(eq(schema.jobs.id, id));
    },
    async tick(message) {
      await ctx.progress(done + 1, message);
    },
  };

  void (async () => {
    try {
      const result = await fn(ctx);
      await db
        .update(schema.jobs)
        .set({ status: "done", result: (result ?? null) as never, finishedAt: nowIso() })
        .where(eq(schema.jobs.id, id));
    } catch (e) {
      console.error(`[job ${kind}]`, e);
      await db
        .update(schema.jobs)
        .set({ status: "error", error: e instanceof Error ? e.message : String(e), finishedAt: nowIso() })
        .where(eq(schema.jobs.id, id));
    }
  })();

  return id;
}

export async function getJob(id: string): Promise<JobState | null> {
  const db = await getDb();
  const row = await db.query.jobs.findFirst({ where: eq(schema.jobs.id, id) });
  if (!row) return null;
  return { ...row, status: row.status as JobState["status"] };
}
