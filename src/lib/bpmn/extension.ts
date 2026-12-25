import type { ExecutorType, Metrics, StepProps } from "../types";

/**
 * BPMN extension: step and role parameters that the standard does not have.
 * They are stored as attributes in a separate namespace, so the file stays
 * valid BPMN 2.0 and opens in any other editor.
 */
export const EXTENSION_NS = "https://github.com/Ocelloid/survey-to-process/schema/1.0";

const attr = (name: string, type = "String") => ({ name, isAttr: true, type });

export const extensionModdle = {
  name: "SurveyToProcess",
  uri: EXTENSION_NS,
  prefix: "stp",
  xml: { tagAlias: "lowerCase" },
  types: [
    {
      name: "StepExt",
      extends: ["bpmn:FlowNode"],
      properties: [
        attr("executorType"),
        attr("action"),
        attr("inputs"),
        attr("outputs"),
        attr("tools"),
        attr("frequency"),
        attr("timeShare"),
        attr("automation"),
        attr("automationNote"),
        attr("metrics"),
        attr("templateId"),
        attr("sources"),
        attr("hypothesis"),
        attr("notes"),
      ],
    },
    {
      name: "RoleExt",
      extends: ["bpmn:Lane", "bpmn:Participant"],
      properties: [
        attr("roleKind"),
        attr("assignees"),
        attr("headcount"),
        attr("roleTemplateId"),
        attr("roleNotes"),
      ],
    },
    {
      name: "FlowExt",
      extends: ["bpmn:SequenceFlow"],
      properties: [attr("flowHypothesis"), attr("artifact")],
    },
    {
      name: "NoteExt",
      extends: ["bpmn:TextAnnotation"],
      properties: [attr("noteKind"), attr("noteTemplateId"), attr("noteSeverity")],
    },
  ],
};

/** The minimal interface of a business object in bpmn-js / bpmn-moddle. */
export type BoLike = { get: (name: string) => unknown; $type?: string };

const str = (bo: BoLike, name: string): string | undefined => {
  const v = bo.get(`stp:${name}`);
  return typeof v === "string" && v !== "" ? v : undefined;
};

function parseJson<T>(raw: string | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

const EXECUTORS: ExecutorType[] = ["human", "agent", "system"];
const AUTOMATION = ["none", "partial", "full"] as const;

export function readStepProps(bo: BoLike): StepProps {
  const executor = str(bo, "executorType");
  const automation = str(bo, "automation");
  const timeShare = Number(str(bo, "timeShare"));
  return {
    executorType: EXECUTORS.includes(executor as ExecutorType) ? (executor as ExecutorType) : undefined,
    action: str(bo, "action"),
    inputs: str(bo, "inputs"),
    outputs: str(bo, "outputs"),
    tools: str(bo, "tools"),
    frequency: str(bo, "frequency"),
    timeShare: Number.isFinite(timeShare) && str(bo, "timeShare") ? timeShare : undefined,
    automation: AUTOMATION.includes(automation as (typeof AUTOMATION)[number])
      ? (automation as StepProps["automation"])
      : undefined,
    automationNote: str(bo, "automationNote"),
    metrics: parseJson<Metrics>(str(bo, "metrics")),
    templateId: str(bo, "templateId"),
    sources: parseJson<Array<{ personId: string; taskId: string }>>(str(bo, "sources")),
    hypothesis: str(bo, "hypothesis") === "true" ? true : undefined,
    notes: str(bo, "notes"),
  };
}

/** Step parameters → `stp:*` attributes (undefined removes the attribute). */
export function stepPropsToAttrs(props: StepProps): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  const set = (k: string, v: string | undefined) => {
    out[`stp:${k}`] = v && v !== "" ? v : undefined;
  };
  if ("executorType" in props) set("executorType", props.executorType);
  if ("action" in props) set("action", props.action);
  if ("inputs" in props) set("inputs", props.inputs);
  if ("outputs" in props) set("outputs", props.outputs);
  if ("tools" in props) set("tools", props.tools);
  if ("frequency" in props) set("frequency", props.frequency);
  if ("timeShare" in props) set("timeShare", props.timeShare == null ? undefined : String(props.timeShare));
  if ("automation" in props) set("automation", props.automation);
  if ("automationNote" in props) set("automationNote", props.automationNote);
  if ("metrics" in props) set("metrics", props.metrics ? JSON.stringify(props.metrics) : undefined);
  if ("templateId" in props) set("templateId", props.templateId);
  if ("sources" in props) set("sources", props.sources?.length ? JSON.stringify(props.sources) : undefined);
  if ("hypothesis" in props) set("hypothesis", props.hypothesis ? "true" : undefined);
  if ("notes" in props) set("notes", props.notes);
  return out;
}

export type RoleProps = {
  roleKind: "human" | "agent" | "external";
  assignees: string[];
  headcount: number | null;
  roleTemplateId: string | null;
  roleNotes: string | null;
};

export function readRoleProps(bo: BoLike): RoleProps {
  const kind = str(bo, "roleKind");
  const headcount = Number(str(bo, "headcount"));
  return {
    roleKind: kind === "agent" || kind === "external" ? kind : "human",
    assignees: parseJson<string[]>(str(bo, "assignees")) ?? [],
    headcount: str(bo, "headcount") && Number.isFinite(headcount) ? headcount : null,
    roleTemplateId: str(bo, "roleTemplateId") ?? null,
    roleNotes: str(bo, "roleNotes") ?? null,
  };
}

export function rolePropsToAttrs(props: Partial<RoleProps>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if ("roleKind" in props) out["stp:roleKind"] = props.roleKind && props.roleKind !== "human" ? props.roleKind : undefined;
  if ("assignees" in props) out["stp:assignees"] = props.assignees?.length ? JSON.stringify(props.assignees) : undefined;
  if ("headcount" in props) out["stp:headcount"] = props.headcount == null ? undefined : String(props.headcount);
  if ("roleTemplateId" in props) out["stp:roleTemplateId"] = props.roleTemplateId ?? undefined;
  if ("roleNotes" in props) out["stp:roleNotes"] = props.roleNotes ?? undefined;
  return out;
}
