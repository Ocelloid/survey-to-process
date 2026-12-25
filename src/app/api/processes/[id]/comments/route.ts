import { z } from "zod";
import { readJson, route } from "@/server/http";
import { getProcess } from "@/server/pipeline/processes";
import { addComment, listComments } from "@/server/pipeline/reviews";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => ({ comments: await listComments(id) }));

const schema = z.object({ elementId: z.string().nullish(), text: z.string().min(1).max(2000) });

/** A comment by the diagram's author: a note on an element or an answer to colleagues. */
export const POST = route<P>(async (req, { id }) => {
  const body = schema.parse(await readJson(req));
  await getProcess(id);
  const comment = await addComment({
    processId: id,
    reviewId: null,
    elementId: body.elementId ?? null,
    author: "Diagram author",
    authorRole: null,
    kind: "note",
    text: body.text,
  });
  return { comment };
});
