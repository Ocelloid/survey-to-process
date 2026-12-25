import { route } from "@/server/http";
import { startJob } from "@/server/jobs";
import { runDemo } from "@/server/pipeline/demo";

/** The bundled sample from the survey file to an analysed diagram, in one go. */
export const POST = route(async () => ({ jobId: await startJob("demo", "Sample: from a survey to a process", 4, runDemo) }));
