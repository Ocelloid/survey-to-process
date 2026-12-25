import { z } from "zod";
import { readJson, route } from "@/server/http";
import { addComment, getOpenReview } from "@/server/pipeline/reviews";

const schema = z.object({
  elementId: z.string().nullish(),
  author: z.string().min(1).max(80),
  authorRole: z.string().max(120).nullish(),
  kind: z.enum(["ok", "issue", "note"]),
  text: z.string().max(2000).default(""),
});

export const POST = route<{ token: string }>(async (req, { token }) => {
  const body = schema.parse(await readJson(req));
  const review = await getOpenReview(token);
  const comment = await addComment({
    processId: review.processId,
    reviewId: review.id,
    elementId: body.elementId ?? null,
    author: body.author,
    authorRole: body.authorRole ?? null,
    kind: body.kind,
    text: body.text,
  });
  return { comment };
});
