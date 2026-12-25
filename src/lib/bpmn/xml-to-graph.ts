import { BpmnModdle } from "bpmn-moddle";
import type { PGraph, PNodeType } from "../types";
import { readRoleProps, readStepProps, extensionModdle, type BoLike } from "./extension";

/**
 * BPMN → a compact process graph.
 * Used on the server (input for the analysis prompt)
 * and for the walk-through with colleagues.
 */

// bpmn-moddle does not ship full model types; only what we read is described here.
type Bo = BoLike & {
  id: string;
  $type: string;
  name?: string;
  text?: string;
  flowElements?: Bo[];
  artifacts?: Bo[];
  laneSets?: Array<{ lanes?: Bo[] }>;
  childLaneSet?: { lanes?: Bo[] };
  flowNodeRef?: Bo[];
  participants?: Bo[];
  processRef?: Bo;
  sourceRef?: Bo;
  targetRef?: Bo;
  rootElements?: Bo[];
};

const TYPE_MAP: Array<[RegExp, PNodeType]> = [
  [/StartEvent$/, "start"],
  [/EndEvent$/, "end"],
  [/Event$/, "event"],
  [/ExclusiveGateway$|EventBasedGateway$|ComplexGateway$/, "xor"],
  [/ParallelGateway$/, "and"],
  [/InclusiveGateway$/, "or"],
  [/SubProcess$|Transaction$|CallActivity$/, "subprocess"],
  [/Task$/, "task"],
];

function nodeType(bpmnType: string): PNodeType | null {
  for (const [re, t] of TYPE_MAP) if (re.test(bpmnType)) return t;
  return null;
}

function collectLanes(lanes: Bo[] | undefined, acc: Bo[]): Bo[] {
  for (const lane of lanes ?? []) {
    // Nested lanes: the deepest one is the role.
    if (lane.childLaneSet?.lanes?.length) collectLanes(lane.childLaneSet.lanes, acc);
    else acc.push(lane);
  }
  return acc;
}

export async function bpmnXmlToGraph(xml: string): Promise<PGraph> {
  const moddle = new BpmnModdle({ stp: extensionModdle });
  const { rootElement } = (await moddle.fromXML(xml)) as unknown as { rootElement: Bo };
  const roots = rootElement.rootElements ?? [];
  const collaboration = roots.find((r) => r.$type === "bpmn:Collaboration");
  const processes = roots.filter((r) => r.$type === "bpmn:Process");

  const graph: PGraph = { name: "", lanes: [], nodes: [], flows: [], annotations: [] };
  const participantOf = new Map<string, Bo>();
  for (const p of collaboration?.participants ?? []) if (p.processRef) participantOf.set(p.processRef.id, p);
  graph.name = collaboration?.participants?.[0]?.name ?? processes[0]?.name ?? "";

  const associations: Array<{ source: string; target: string }> = [];
  const annotationBos: Bo[] = [];

  for (const process of processes) {
    const participant = participantOf.get(process.id);
    const laneBos = collectLanes(
      (process.laneSets ?? []).flatMap((s) => s.lanes ?? []),
      [],
    );
    const laneOfNode = new Map<string, string>();

    if (laneBos.length) {
      for (const lane of laneBos) {
        const role = readRoleProps(lane);
        graph.lanes.push({
          id: lane.id,
          name: lane.name ?? "Untitled",
          roleKind: role.roleKind,
          assignees: role.assignees,
          headcount: role.headcount,
          templateId: role.roleTemplateId,
        });
        for (const ref of lane.flowNodeRef ?? []) laneOfNode.set(ref.id, lane.id);
      }
    } else if (participant) {
      // A pool without lanes is a role itself.
      const role = readRoleProps(participant);
      graph.lanes.push({
        id: participant.id,
        name: participant.name ?? "Untitled",
        roleKind: role.roleKind,
        assignees: role.assignees,
        headcount: role.headcount,
        templateId: role.roleTemplateId,
      });
    }

    for (const el of process.flowElements ?? []) {
      if (el.$type === "bpmn:SequenceFlow") {
        if (el.sourceRef && el.targetRef) {
          graph.flows.push({
            id: el.id,
            from: el.sourceRef.id,
            to: el.targetRef.id,
            name: el.name ?? null,
            hypothesis: el.get("stp:flowHypothesis") === "true",
          });
        }
        continue;
      }
      const type = nodeType(el.$type);
      if (!type) continue;
      graph.nodes.push({
        id: el.id,
        type,
        bpmnType: el.$type,
        name: el.name ?? "",
        laneId: laneOfNode.get(el.id) ?? (laneBos.length ? null : (participant?.id ?? null)),
        props: readStepProps(el),
      });
    }

    for (const art of process.artifacts ?? []) {
      if (art.$type === "bpmn:TextAnnotation") annotationBos.push(art);
      if (art.$type === "bpmn:Association" && art.sourceRef && art.targetRef) {
        associations.push({ source: art.sourceRef.id, target: art.targetRef.id });
      }
    }
  }

  for (const art of collaboration?.artifacts ?? []) {
    if (art.$type === "bpmn:TextAnnotation") annotationBos.push(art);
    if (art.$type === "bpmn:Association" && art.sourceRef && art.targetRef) {
      associations.push({ source: art.sourceRef.id, target: art.targetRef.id });
    }
  }

  for (const note of annotationBos) {
    const kind = note.get("stp:noteKind");
    const targets = associations
      .filter((a) => a.source === note.id || a.target === note.id)
      .map((a) => (a.source === note.id ? a.target : a.source));
    graph.annotations.push({
      id: note.id,
      text: note.text ?? "",
      kind: typeof kind === "string" ? kind : null,
      targets,
    });
  }

  return graph;
}

/**
 * The order of the walk-through: from start events along the links, each step once.
 * Gateways and events are included, so that a colleague sees where the process branches.
 */
export function walkOrder(graph: PGraph): string[] {
  const out = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const n of graph.nodes) {
    out.set(n.id, []);
    indeg.set(n.id, 0);
  }
  for (const f of graph.flows) {
    if (!out.has(f.from) || !out.has(f.to)) continue;
    out.get(f.from)!.push(f.to);
    indeg.set(f.to, indeg.get(f.to)! + 1);
  }
  const starts = graph.nodes.filter((n) => n.type === "start").map((n) => n.id);
  const orphans = graph.nodes.filter((n) => indeg.get(n.id) === 0 && n.type !== "start").map((n) => n.id);
  const queue = [...starts, ...orphans];
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    order.push(id);
    for (const next of out.get(id) ?? []) queue.push(next);
  };
  while (queue.length) visit(queue.shift()!);
  for (const n of graph.nodes) visit(n.id);
  return order;
}
