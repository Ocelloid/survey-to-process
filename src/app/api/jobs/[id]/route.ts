import { notFound, route } from "@/server/http";
import { getJob } from "@/server/jobs";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const job = await getJob(id);
  if (!job) throw notFound("Job not found");
  return { job };
});
