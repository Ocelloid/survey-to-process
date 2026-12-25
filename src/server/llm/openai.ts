import { env } from "../env";
import { LlmError } from "../errors";
import type { LlmRequest, LlmResult } from "./request";

/** OpenAI Chat Completions with a structured answer (`response_format: json_schema`, strict). */

// Merging templates of a large survey takes minutes.
const TIMEOUT_MS = 600_000;

export async function callOpenAI(request: LlmRequest): Promise<LlmResult> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${env.llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.llm.apiKey ?? ""}` },
      body: JSON.stringify({
        model: env.llm.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: request.key, strict: true, schema: request.jsonSchema },
        },
        reasoning_effort: request.reasoningEffort ?? env.llm.reasoningEffort,
      }),
      signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
    });
  } catch (e) {
    const reason = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
    throw new LlmError(`Network: ${reason}`, true);
  }

  const raw = await res.text();
  if (!res.ok) {
    let message = raw.slice(0, 500);
    try {
      message = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      /* the body is not JSON: keep it as is */
    }
    throw new LlmError(`OpenAI ${res.status}: ${message}`, res.status === 429 || res.status >= 500);
  }

  let data: {
    choices?: Array<{ message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    data = JSON.parse(raw);
  } catch {
    throw new LlmError("The API returned something that is not JSON", true);
  }
  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new LlmError(`The model refused to answer: ${choice.message.refusal}`);
  if (choice?.finish_reason === "length") throw new LlmError("The answer was cut off by the length limit");
  const text = choice?.message?.content;
  if (!text) throw new LlmError(`Empty answer (finish_reason: ${choice?.finish_reason ?? "none"})`, true);

  return {
    text,
    inputTokens: data.usage?.prompt_tokens ?? null,
    outputTokens: data.usage?.completion_tokens ?? null,
  };
}
