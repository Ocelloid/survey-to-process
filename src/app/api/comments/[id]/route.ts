import { readJson, route } from "@/server/http";
import { deleteComment, patchComment } from "@/server/pipeline/reviews";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const { resolved } = await readJson<{ resolved?: boolean }>(req);
  await patchComment(id, { resolved });
  return { ok: true };
});

export const DELETE = route<P>(async (_req, { id }) => {
  await deleteComment(id);
  return { ok: true };
});
