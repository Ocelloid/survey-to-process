import { graphToBpmnXml } from "@/lib/bpmn/graph-to-xml";
import { stepPropsFromTemplate } from "@/lib/template-props";
import type { PGraph, StepProps, Template } from "@/lib/types";
import { nowIso } from "../db";
import { badRequest } from "../errors";
import { runPrompt } from "../llm/run";
import { getProcess, updateProcess } from "./processes";
import { loadTemplates } from "./surveys";

/**
 * A draft of the diagram: the model returns a graph (lanes, steps, links), the code fills
 * the steps with template data and lays the graph out by lanes.
 */

export type DraftInput = {
  focus?: string | null;
  description?: string | null;
  /** Which roles from the library to include: all of them when left out, none when the list is empty. */
  roleTemplateIds?: string[];
};

type TaskT = Extract<Template, { kind: "task" }>;
type RoleT = Extract<Template, { kind: "role" }>;

export async function generateDraft(processId: string, input: DraftInput) {
  const process = await getProcess(processId);
  const surveyId = process.meta.surveyId ?? null;
  const all = surveyId ? await loadTemplates(surveyId) : [];
  const allRoles = all.filter((t): t is RoleT => t.kind === "role");
  const picked = input.roleTemplateIds;
  const roles = picked ? allRoles.filter((r) => picked.includes(r.id)) : allRoles;
  const roleIds = new Set(roles.map((r) => r.id));
  // Without a role nothing is taken from the library, and the draft comes from the description alone.
  const tasks = all.filter((t): t is TaskT => t.kind === "task" && t.data.roleTemplateIds.some((id) => roleIds.has(id)));

  if (!roles.length && !input.description?.trim()) {
    throw badRequest("A draft needs survey templates or a written description of the process");
  }

  // Short ids instead of long ones: fewer tokens and fewer copying mistakes.
  const roleAlias = new Map(roles.map((r, i) => [r.id, `R${i + 1}`]));
  const taskAlias = new Map(tasks.map((t, i) => [t.id, `T${i + 1}`]));
  const roleByAlias = new Map(roles.map((r, i) => [`R${i + 1}`, r]));
  const taskByAlias = new Map(tasks.map((t, i) => [`T${i + 1}`, t]));

  const { data } = await runPrompt(
    "process_draft",
    {
      processName: process.name,
      focus: input.focus?.trim() || null,
      description: input.description?.trim() || null,
      roles: roles.length
        ? roles.map((r) => ({
            id: roleAlias.get(r.id),
            title: r.title,
            summary: r.data.summary,
            people: r.data.personIds.length,
            tasks: r.data.taskTemplateIds.map((id) => taskAlias.get(id)).filter(Boolean),
          }))
        : null,
      tasks: tasks.length
        ? tasks.map((t) => ({
            id: taskAlias.get(t.id),
            title: t.title,
            summary: t.data.summary,
            inputs: t.data.inputs,
            outputs: t.data.outputs,
            counterparties: t.data.counterparties,
            automation: t.data.automation.level,
            performers: new Set(t.data.members.map((m) => m.personId)).size,
            avgTimeShare: t.data.avgTimeShare,
            roles: t.data.roleTemplateIds.map((id) => roleAlias.get(id)).filter(Boolean),
          }))
        : null,
    },
    { about: "Draft" },
  );

  const graph: PGraph = {
    name: data.processName.trim() || process.name,
    lanes: data.lanes.map((l) => {
      const role = l.roleTemplateId ? roleByAlias.get(l.roleTemplateId) : undefined;
      return {
        id: l.id,
        name: l.name,
        roleKind: role ? "human" : l.kind,
        assignees: role?.data.personIds ?? [],
        headcount: role ? role.data.personIds.length : null,
        templateId: role?.id ?? null,
      };
    }),
    nodes: data.nodes.map((n) => {
      const template = n.templateId ? taskByAlias.get(n.templateId) : undefined;
      const executor = n.executor ?? undefined;
      const props: StepProps =
        n.type !== "task"
          ? {}
          : template
            ? { ...stepPropsFromTemplate(template, executor ?? "human"), hypothesis: n.hypothesis || undefined }
            : { executorType: executor ?? "human", hypothesis: n.hypothesis || undefined };
      return { id: n.id, type: n.type, bpmnType: "", name: n.name, laneId: n.laneId, props };
    }),
    flows: data.flows.map((f, i) => ({
      id: `Flow_${i + 1}`,
      from: f.from,
      to: f.to,
      name: f.label,
      hypothesis: f.confidence === "inferred",
    })),
    annotations: [],
  };

  const xml = graphToBpmnXml(graph);
  const renamed = /^(new process|untitled)$/i.test(process.name.trim()) ? graph.name : process.name;
  await updateProcess(processId, {
    xml,
    name: renamed,
    // The analysis referred to the previous diagram.
    meta: {
      draft: { notes: data.notes, leftOut: data.leftOut, createdAt: nowIso() },
      analysis: null,
    },
  });

  return {
    name: renamed,
    steps: graph.nodes.filter((n) => n.type === "task").length,
    lanes: graph.lanes.length,
    hypotheses: graph.flows.filter((f) => f.hypothesis).length,
    flows: graph.flows.length,
    notes: data.notes,
    leftOut: data.leftOut,
  };
}
