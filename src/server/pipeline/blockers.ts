import type { SurveyCondition } from "@/lib/survey";
import type { Severity } from "@/lib/types";

/**
 * Rules the code applies to what the model says about working conditions.
 * The model finds and words the blockers; ratings and quotes are not left to it.
 */

/** A condition can be a blocker when it matters to the person more than it is satisfied. */
export function canBeBlocker(c: SurveyCondition): boolean {
  return c.satisfaction <= 3 && c.importance > c.satisfaction;
}

export function severityOf(c: SurveyCondition): Severity {
  if (c.importance >= 4 && c.satisfaction <= 2) return "high";
  if (c.importance >= 4 || c.satisfaction <= 2) return "medium";
  return "low";
}

const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”«»"'’`]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.…\s]+$/, "")
    .trim();

/** Keeps a quote only when the person really wrote it; an invented or paraphrased one becomes empty. */
export function verifiedQuote(quote: string, comment: string | null): string {
  const q = normalise(quote);
  return q && comment && normalise(comment).includes(q) ? quote.trim() : "";
}
