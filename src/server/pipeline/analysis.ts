import { nanoid } from "nanoid";
import { bpmnXmlToGraph } from "@/lib/bpmn/xml-to-graph";
import type { Analysis, PGraph, Template } from "@/lib/types";
import { nowIso } from "../db";
import { badRequest } from "../errors";
import { runPrompt } from "../llm/run";
import { getProcess, updateProcess } from "./processes";
import { loadSurvey, loadTemplates } from "./surveys";

/** Analysis of a finished diagram: the graph and the survey data behind it go to the model together. */

type BlockerT = Extract<Template, { kind: "blocker" }>;

const stepView = (n: PGraph["nodes"][number], role: string | null) => ({
  id: n.id,
  type: n.type,
  name: n.name || null,
  role,
  executor: n.type === "task" ? (n.props.executorType ?? "human") : null,
  inputs: n.props.inputs ?? null,
  outputs: n.props.outputs ?? null,
  timeSharePct: n.props.timeShare ?? null,
  difficulty: n.props.metrics?.difficulty ?? null,
  interest: n.props.metrics?.interest ?? null,
  automation: n.props.automation ?? null,
  automationNote: n.props.automationNote ?? null,
  performers: n.props.sources ? new Set(n.props.sources.map((s) => s.personId)).size : null,
  hypothesis: n.props.hypothesis ?? false,
  notes: n.props.notes ?? null,
});

/** Blockers from the library land on the steps and lanes whose templates they are tied to. */
function placeBlockers(graph: PGraph, blockers: BlockerT[]) {
  return blockers.flatMap((b) => {
    const steps = graph.nodes.filter((n) => n.props.templateId && b.data.taskTemplateIds.includes(n.props.templateId));
    const lanes = graph.lanes.filter((l) => l.templateId && b.data.roleTemplateIds.includes(l.templateId));
    const elementIds = [...steps, ...lanes].map((e) => e.id);
    if (!elementIds.length) return [];
    return {
      title: b.title,
      condition: b.data.condition,
      severity: b.data.severity,
      people: b.data.personIds.length,
      quote: b.data.quotes[0] ?? null,
      elementIds: elementIds.slice(0, 6),
    };
  });
}

export async function analyzeProcess(processId: string): Promise<Analysis> {
  const process = await getProcess(processId);
  const graph = await bpmnXmlToGraph(process.xml);
  if (!graph.nodes.some((n) => n.type === "task")) throw badRequest("The diagram has no steps, so there is nothing to analyse");

  const surveyId = process.meta.surveyId;
  const bundle = surveyId ? await loadSurvey(surveyId).catch(() => null) : null; // the survey may have been deleted
  const templates = bundle ? await loadTemplates(bundle.id) : [];
  const drainersOf = new Map(templates.flatMap((t) => (t.kind === "person" ? [[t.data.personId, t.data.drainers] as const] : [])));
  const personOf = new Map(bundle?.persons.map((p) => [p.id, p]));
  const laneName = new Map(graph.lanes.map((l) => [l.id, l.name]));

  const { data } = await runPrompt(
    "process_analysis",
    {
      processName: process.name,
      lanes: graph.lanes.map((l) => ({
        id: l.id,
        name: l.name,
        kind: l.roleKind,
        headcount: l.assignees.length || l.headcount || null,
        steps: graph.nodes.filter((n) => n.laneId === l.id && n.type === "task").length,
        people: l.assignees.flatMap((id) => {
          const p = personOf.get(id);
          return p ? { n: p.ordinal, position: p.position, drainers: drainersOf.get(id) ?? [] } : [];
        }),
      })),
      nodes: graph.nodes.map((n) => stepView(n, n.laneId ? (laneName.get(n.laneId) ?? null) : null)),
      flows: graph.flows.map((f) => ({ from: f.from, to: f.to, label: f.name, hypothesis: f.hypothesis })),
      blockers: placeBlockers(graph, templates.filter((t): t is BlockerT => t.kind === "blocker")),
      notes: graph.annotations.map((a) => ({ text: a.text, elementIds: a.targets })),
    },
    { about: "Analysis" },
  );

  // Recommendations may only point at what is on the diagram.
  const known = new Set([...graph.nodes, ...graph.lanes].map((e) => e.id));
  const analysis: Analysis = {
    summary: data.summary,
    recommendations: data.recommendations
      .map((r) => ({ ...r, id: nanoid(8), elementIds: r.elementIds.filter((id) => known.has(id)) }))
      .filter((r) => r.elementIds.length > 0),
    createdAt: nowIso(),
  };
  await updateProcess(processId, { meta: { analysis } });
  return analysis;
}
