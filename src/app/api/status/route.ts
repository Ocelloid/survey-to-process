import { env } from "@/server/env";
import { route } from "@/server/http";

/** Whether answers come from a model or from the recorded sample. */
export const GET = route(async () => ({ mode: env.llm.mode, model: env.llm.model }));
