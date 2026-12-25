import { route } from "@/server/http";
import { startJob } from "@/server/jobs";
import { analyzeProcess } from "@/server/pipeline/analysis";
import { getProcess } from "@/server/pipeline/processes";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const process = await getProcess(id);
  const jobId = await startJob("analysis", `Analysis of “${process.name}”`, 1, async (job) => {
    await job.progress(0, "The model is reading the diagram and the survey data");
    const analysis = await analyzeProcess(id);
    await job.progress(1, "Done");
    return { recommendations: analysis.recommendations.length };
  });
  return { jobId };
});
