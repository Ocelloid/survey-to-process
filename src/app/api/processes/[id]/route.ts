import { z } from "zod";
import { whyNotADiagram } from "@/lib/bpmn/xml-to-graph";
import { badRequest, readJson, route } from "@/server/http";
import { deleteProcess, getProcess, updateProcess } from "@/server/pipeline/processes";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => ({ process: await getProcess(id) }));

const patchSchema = z.object({
  name: z.string().max(200).optional(),
  description: z.string().max(4000).nullish(),
  xml: z.string().max(5_000_000).optional(),
  surveyId: z.string().nullish(),
});

export const PUT = route<P>(async (req, { id }) => {
  const body = patchSchema.parse(await readJson(req));
  // Anything else would replace the diagram with a text that the editor cannot open again.
  const problem = body.xml === undefined ? null : await whyNotADiagram(body.xml);
  if (problem) throw badRequest(`Not saved: the text ${problem}`);
  const process = await updateProcess(id, {
    name: body.name,
    description: body.description,
    xml: body.xml,
    meta: body.surveyId !== undefined ? { surveyId: body.surveyId } : undefined,
  });
  return { process: { ...process, xml: undefined } };
});

export const DELETE = route<P>(async (_req, { id }) => {
  await deleteProcess(id);
  return { ok: true };
});
