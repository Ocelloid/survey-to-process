import type { ExecutorType } from "./types";

/** Captions and colours shared by the editor, the cards and the diagram badges. */

export type InterestBand = "low" | "mid" | "high";

/** Average interest on the 1–5 scale → three bands that are readable at a glance. */
export function interestBand(interest: number | null | undefined): InterestBand | null {
  if (interest == null) return null;
  if (interest < 2.5) return "low";
  return interest < 3.5 ? "mid" : "high";
}

export const INTEREST_LABEL: Record<InterestBand, string> = {
  low: "low interest",
  mid: "medium interest",
  high: "high interest",
};

export const INTEREST_COLOR: Record<InterestBand, string> = {
  low: "#d6553f",
  mid: "#c9930f",
  high: "#2e9e5b",
};

export const EXECUTOR_LABEL: Record<ExecutorType, string> = { human: "Person", agent: "AI agent", system: "System" };

export const AUTOMATION_LABEL = {
  none: "Leave to a person",
  partial: "Agent can help",
  full: "Can be handed over",
} as const;

export const SEVERITY_LABEL = { low: "low", medium: "medium", high: "high" } as const;
