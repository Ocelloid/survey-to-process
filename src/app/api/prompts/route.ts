import { route } from "@/server/http";
import { toStrictJsonSchema } from "@/server/llm/json-schema";
import { env } from "@/server/env";
import { PROMPT_LIST } from "@/server/prompts/defs";
import { getPrompt } from "@/server/prompts/store";

export const GET = route(async () => {
  const prompts = [];
  for (const def of PROMPT_LIST) {
    const stored = await getPrompt(def.key);
    prompts.push({
      key: def.key,
      order: def.order,
      title: def.title,
      purpose: def.purpose,
      scope: def.scope,
      variables: def.variables,
      version: stored.version,
      updatedAt: stored.updatedAt,
      system: stored.system,
      user: stored.user,
      isDefault: stored.system === def.system && stored.user === def.user,
      schema: toStrictJsonSchema(def.schema),
    });
  }
  return { prompts, mode: env.llm.mode, model: env.llm.model };
});
