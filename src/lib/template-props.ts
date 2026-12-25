import type { StepProps, Template } from "./types";

type TaskT = Extract<Template, { kind: "task" }>;

/** Step parameters that a task template brings to the diagram. */
export function stepPropsFromTemplate(t: TaskT, executor?: StepProps["executorType"]): StepProps {
  const d = t.data;
  return {
    executorType: executor ?? "human",
    action: d.action || undefined,
    inputs: d.inputs.join("; ") || undefined,
    outputs: d.outputs.join("; ") || undefined,
    tools: d.tools.join("; ") || undefined,
    timeShare: d.avgTimeShare ?? undefined,
    automation: d.automation.level,
    automationNote: d.automation.rationale || undefined,
    metrics: d.metrics ?? undefined,
    templateId: t.id,
    sources: d.members.map((m) => ({ personId: m.personId, taskId: m.taskId })),
  };
}
