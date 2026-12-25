import { readJson, route } from "@/server/http";
import { createReview, listReviews } from "@/server/pipeline/reviews";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => ({ reviews: await listReviews(id) }));

export const POST = route<P>(async (req, { id }) => {
  const body = await readJson<{ title?: string }>(req).catch(() => ({}) as { title?: string });
  return { review: await createReview(id, body.title) };
});
