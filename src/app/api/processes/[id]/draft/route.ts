import { z } from "zod";
import { readJson, route } from "@/server/http";
import { startJob } from "@/server/jobs";
import { generateDraft } from "@/server/pipeline/draft";
import { getProcess } from "@/server/pipeline/processes";

const schema = z.object({
  focus: z.string().max(500).nullish(),
  description: z.string().max(20_000).nullish(),
  roleTemplateIds: z.array(z.string()).optional(),
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const body = schema.parse(await readJson(req));
  const process = await getProcess(id);
  const jobId = await startJob("draft", `Draft of “${process.name}”`, 1, async (job) => {
    await job.progress(0, "The model is working out the order of steps");
    const result = await generateDraft(id, body);
    await job.progress(1, "Done");
    return result;
  });
  return { jobId };
});
