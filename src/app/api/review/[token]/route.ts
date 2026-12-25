import { route } from "@/server/http";
import { reviewView } from "@/server/pipeline/reviews";

/** What a colleague gets by the link. The id of the review is the only key to it. */
export const GET = route<{ token: string }>(async (_req, { token }) => reviewView(token));
