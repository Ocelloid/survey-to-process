import { eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { notFound, route } from "@/server/http";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const db = await getDb();
  const run = await db.query.llmRuns.findFirst({ where: eq(schema.llmRuns.id, id) });
  if (!run) throw notFound("Call not found");
  return { run };
});
