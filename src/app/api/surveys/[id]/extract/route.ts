import { z } from "zod";
import { readJson, route } from "@/server/http";
import { startJob } from "@/server/jobs";
import { runExtraction } from "@/server/pipeline/extract";
import { loadSurvey } from "@/server/pipeline/surveys";

const schema = z.object({ personIds: z.array(z.string()).optional(), force: z.boolean().optional() });

export const POST = route<{ id: string }>(async (req, { id }) => {
  const body = schema.parse(await readJson(req));
  const bundle = await loadSurvey(id);
  const jobId = await startJob("extract", `Templates from “${bundle.name}”`, 1, (job) => runExtraction(id, body, job));
  return { jobId };
});
