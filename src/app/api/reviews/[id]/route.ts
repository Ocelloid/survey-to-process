import { readJson, route } from "@/server/http";
import { closeReview } from "@/server/pipeline/reviews";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const { closed } = await readJson<{ closed: boolean }>(req);
  await closeReview(id, Boolean(closed));
  return { ok: true };
});
