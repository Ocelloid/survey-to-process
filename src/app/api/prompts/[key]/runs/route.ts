import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { route } from "@/server/http";

export const GET = route<{ key: string }>(async (_req, { key }) => {
  const db = await getDb();
  const runs = await db.query.llmRuns.findMany({
    where: eq(schema.llmRuns.promptKey, key),
    columns: { input: false, output: false },
    orderBy: desc(schema.llmRuns.createdAt),
    limit: 30,
  });
  return { runs };
});
