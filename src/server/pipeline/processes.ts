import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { emptyProcessXml } from "@/lib/bpmn/graph-to-xml";
import type { ProcessMeta } from "@/lib/types";
import { getDb, nowIso, schema } from "../db";
import { notFound } from "../errors";

export type ProcessRow = {
  id: string;
  name: string;
  description: string | null;
  xml: string;
  meta: ProcessMeta;
  createdAt: string;
  updatedAt: string;
};

export async function listProcesses() {
  const db = await getDb();
  const rows = await db.query.processes.findMany({
    columns: { xml: false },
    orderBy: desc(schema.processes.updatedAt),
  });
  return rows.map((r) => ({ ...r, meta: r.meta as ProcessMeta }));
}

export async function getProcess(id: string): Promise<ProcessRow> {
  const db = await getDb();
  const row = await db.query.processes.findFirst({ where: eq(schema.processes.id, id) });
  if (!row) throw notFound("Diagram not found");
  return { ...row, meta: row.meta as ProcessMeta };
}

export async function createProcess(input: {
  name: string;
  description?: string | null;
  xml?: string;
  surveyId?: string | null;
}): Promise<ProcessRow> {
  const db = await getDb();
  const now = nowIso();
  const row = {
    id: nanoid(10),
    name: input.name.trim() || "New process",
    description: input.description?.trim() || null,
    xml: input.xml ?? emptyProcessXml(input.name.trim() || "New process"),
    meta: { surveyId: input.surveyId ?? null } as ProcessMeta,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(schema.processes).values(row);
  return row;
}

export async function updateProcess(
  id: string,
  patch: { name?: string; description?: string | null; xml?: string; meta?: Partial<ProcessMeta> },
): Promise<ProcessRow> {
  const db = await getDb();
  const current = await getProcess(id);
  const next = {
    name: patch.name?.trim() || current.name,
    description: patch.description === undefined ? current.description : patch.description?.trim() || null,
    xml: patch.xml ?? current.xml,
    meta: { ...current.meta, ...(patch.meta ?? {}) },
    updatedAt: nowIso(),
  };
  await db.update(schema.processes).set(next).where(eq(schema.processes.id, id));
  return { ...current, ...next };
}

export async function deleteProcess(id: string) {
  const db = await getDb();
  await db.delete(schema.comments).where(eq(schema.comments.processId, id));
  await db.delete(schema.reviews).where(eq(schema.reviews.processId, id));
  await db.delete(schema.processes).where(eq(schema.processes.id, id));
}
