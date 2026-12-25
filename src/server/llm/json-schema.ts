import { z } from "zod";

type JsonSchema = Record<string, unknown>;

/**
 * Zod schema → JSON Schema in the strict mode of OpenAI:
 * every property is required, extra ones are forbidden, unsupported keywords are removed.
 * Optional fields in prompt schemas are therefore described as `.nullable()`.
 */
export function toStrictJsonSchema(schema: z.ZodType): JsonSchema {
  const raw = z.toJSONSchema(schema, { target: "draft-7" }) as JsonSchema;
  delete raw.$schema;
  return tighten(raw) as JsonSchema;
}

const UNSUPPORTED = [
  ...["default", "format", "pattern", "minLength", "maxLength", "minItems", "maxItems"],
  ...["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"],
];

function tighten(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(tighten);
  if (!node || typeof node !== "object") return node;
  const src = node as JsonSchema;
  const out: JsonSchema = {};
  for (const [k, v] of Object.entries(src)) {
    if (UNSUPPORTED.includes(k)) continue;
    out[k] = k === "enum" || k === "const" || k === "required" ? v : tighten(v);
  }
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    out.required = Object.keys(out.properties as object);
    out.additionalProperties = false;
  }
  return out;
}
