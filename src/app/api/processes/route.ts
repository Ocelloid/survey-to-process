import { z } from "zod";
import { badRequest, readJson, route } from "@/server/http";
import { createProcess, listProcesses } from "@/server/pipeline/processes";

export const GET = route(async () => ({ processes: await listProcesses() }));

const createSchema = z.object({
  name: z.string().max(200).default(""),
  description: z.string().max(4000).nullish(),
  xml: z.string().max(5_000_000).optional(),
  surveyId: z.string().nullish(),
});

export const POST = route(async (req) => {
  const body = createSchema.parse(await readJson(req));
  if (body.xml && !body.xml.includes("definitions")) throw badRequest("The file does not look like BPMN");
  return { process: await createProcess(body) };
});
