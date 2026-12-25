import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError, LlmError, badRequest } from "./errors";

export { badRequest, notFound } from "./errors";

type Ctx<P> = { params: Promise<P> };

/** Route handler wrapper: one error format, `{ error }`. */
export function route<P = Record<string, string>>(
  fn: (req: Request, params: P) => Promise<unknown>,
): (req: Request, ctx: Ctx<P>) => Promise<Response> {
  return async (req, ctx) => {
    try {
      const result = await fn(req, await ctx.params);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof ZodError) {
        const issue = e.issues[0];
        const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
        return NextResponse.json({ error: `Invalid data: ${where}${issue?.message ?? ""}` }, { status: 400 });
      }
      if (e instanceof LlmError) return NextResponse.json({ error: e.message }, { status: 502 });
      console.error("[api]", e);
      return NextResponse.json({ error: e instanceof Error ? e.message : "Internal error" }, { status: 500 });
    }
  };
}

const MAX_BODY = 6_000_000;

export async function readJson<T = unknown>(req: Request): Promise<T> {
  const body = await req.text();
  if (body.length > MAX_BODY) throw new HttpError(413, "The request is too large");
  try {
    return JSON.parse(body) as T;
  } catch {
    throw badRequest("The request body must be JSON");
  }
}
