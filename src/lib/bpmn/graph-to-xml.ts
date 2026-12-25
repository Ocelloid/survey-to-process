import type { PGraph, PNodeType } from "../types";
import { EXTENSION_NS, rolePropsToAttrs, stepPropsToAttrs } from "./extension";

/**
 * Process graph → BPMN 2.0 laid out by lanes.
 *
 * The model returns only the graph (lanes, steps, links). The markup and the coordinates
 * are built by this code, because every step has to stay on the lane of its role.
 * Algorithm: the column of a step is the length of the longest path from the start, the row is its lane;
 * steps of one lane in the same column are stacked.
 */

const SIZE: Record<"task" | "event" | "gateway", { w: number; h: number }> = {
  task: { w: 150, h: 80 },
  event: { w: 36, h: 36 },
  gateway: { w: 50, h: 50 },
};

const COL_W = 210;
const ROW_H = 110;
const LANE_PAD_Y = 20;
const PAD_X = 60;
const POOL_X = 160;
const POOL_Y = 80;
const POOL_LABEL_W = 30;
const MIN_LANE_H = 150;
const LABEL_W = 120;
const LABEL_LINE_H = 14;

const BPMN_TYPE: Record<PNodeType, string> = {
  start: "bpmn:startEvent",
  end: "bpmn:endEvent",
  event: "bpmn:intermediateThrowEvent",
  task: "bpmn:task",
  subprocess: "bpmn:subProcess",
  xor: "bpmn:exclusiveGateway",
  and: "bpmn:parallelGateway",
  or: "bpmn:inclusiveGateway",
};

const sizeOf = (type: PNodeType) =>
  type === "task" || type === "subprocess"
    ? SIZE.task
    : type === "xor" || type === "and" || type === "or"
      ? SIZE.gateway
      : SIZE.event;

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, "&#10;");

/** An identifier that is valid in XML. */
export function safeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.-]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `${prefix}_${cleaned}`;
}

function attrs(map: Record<string, string | undefined>): string {
  return Object.entries(map)
    .filter((e): e is [string, string] => e[1] !== undefined && e[1] !== "")
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join("");
}

function taskTag(type: PNodeType, executor: string | undefined): string {
  if (type !== "task") return BPMN_TYPE[type];
  if (executor === "human") return "bpmn:userTask";
  if (executor === "agent" || executor === "system") return "bpmn:serviceTask";
  return "bpmn:task";
}

type Box = { x: number; y: number; w: number; h: number };

export type LayoutResult = {
  pool: Box;
  lanes: Record<string, Box>;
  nodes: Record<string, Box>;
  edges: Record<string, Array<{ x: number; y: number }>>;
};

/** Makes the graph fit for layout: unique ids, existing references, a lane for every step. */
export function normalizeGraph(input: PGraph): PGraph {
  const lanes = input.lanes.length
    ? input.lanes.map((l) => ({ ...l, id: safeId(l.id, "Lane") }))
    : [
        {
          id: "Lane_1",
          name: "Executor",
          roleKind: "human" as const,
          assignees: [],
          headcount: null,
          templateId: null,
        },
      ];
  const laneIds = new Set(lanes.map((l) => l.id));
  const laneAlias = new Map(input.lanes.map((l) => [l.id, safeId(l.id, "Lane")]));

  const seen = new Set<string>();
  const nodeAlias = new Map<string, string>();
  const nodes = input.nodes.map((n) => {
    let id = safeId(n.id, "Node");
    while (seen.has(id) || laneIds.has(id)) id = `${id}_x`;
    seen.add(id);
    nodeAlias.set(n.id, id);
    const laneId = n.laneId ? (laneAlias.get(n.laneId) ?? null) : null;
    return { ...n, id, laneId: laneId && laneIds.has(laneId) ? laneId : null };
  });

  const flowSeen = new Set<string>();
  const flows = input.flows
    .map((f, i) => ({
      ...f,
      id: safeId(f.id || `Flow_${i + 1}`, "Flow"),
      from: nodeAlias.get(f.from) ?? "",
      to: nodeAlias.get(f.to) ?? "",
    }))
    .filter((f) => f.from && f.to && f.from !== f.to)
    .filter((f) => {
      const key = `${f.from}→${f.to}`;
      if (flowSeen.has(key)) return false;
      flowSeen.add(key);
      return true;
    })
    .map((f, i) => {
      // A link id must not clash with a step, a lane or another link.
      let id = f.id;
      if (seen.has(id) || laneIds.has(id)) id = `Flow_${i + 1}`;
      while (seen.has(id) || laneIds.has(id)) id = `${id}_x`;
      seen.add(id);
      return { ...f, id };
    });

  // A step without a lane inherits its neighbour's lane, otherwise it goes to the first one.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (let pass = 0; pass < 3; pass++) {
    for (const n of nodes) {
      if (n.laneId) continue;
      const neighbour =
        flows.find((f) => f.from === n.id && byId.get(f.to)?.laneId) ??
        flows.find((f) => f.to === n.id && byId.get(f.from)?.laneId);
      const other = neighbour ? byId.get(neighbour.from === n.id ? neighbour.to : neighbour.from) : undefined;
      if (other?.laneId) n.laneId = other.laneId;
    }
  }
  for (const n of nodes) if (!n.laneId) n.laneId = lanes[0]!.id;

  return { name: input.name, lanes, nodes, flows, annotations: [] };
}

export function layoutGraph(graph: PGraph): LayoutResult {
  const { nodes, flows, lanes } = graph;
  const out = new Map<string, string[]>();
  const inc = new Map<string, string[]>();
  for (const n of nodes) {
    out.set(n.id, []);
    inc.set(n.id, []);
  }
  for (const f of flows) {
    out.get(f.from)?.push(f.to);
    inc.get(f.to)?.push(f.from);
  }

  // Back edges (“return for rework” loops) are left out when columns are computed.
  const back = new Set<string>();
  const color = new Map<string, 0 | 1 | 2>();
  const roots = [...nodes.filter((n) => inc.get(n.id)!.length === 0), ...nodes].map((n) => n.id);
  for (const root of roots) {
    if (color.get(root)) continue;
    const stack: Array<{ id: string; i: number }> = [{ id: root, i: 0 }];
    color.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = out.get(top.id)![top.i];
      if (next === undefined) {
        color.set(top.id, 2);
        stack.pop();
        continue;
      }
      top.i++;
      const c = color.get(next) ?? 0;
      if (c === 1) back.add(`${top.id}→${next}`);
      else if (c === 0) {
        color.set(next, 1);
        stack.push({ id: next, i: 0 });
      }
    }
  }

  const layer = new Map<string, number>();
  const visiting = new Set<string>();
  const layerOf = (id: string): number => {
    const known = layer.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let best = 0;
    for (const p of inc.get(id) ?? []) {
      if (back.has(`${p}→${id}`)) continue;
      best = Math.max(best, layerOf(p) + 1);
    }
    visiting.delete(id);
    layer.set(id, best);
    return best;
  };
  for (const n of nodes) layerOf(n.id);

  // Rows inside a lane: steps of one column are stacked.
  const rowOf = new Map<string, number>();
  const laneRows = new Map<string, number>();
  for (const lane of lanes) {
    const cells = new Map<number, number>();
    let rows = 1;
    for (const n of nodes) {
      if (n.laneId !== lane.id) continue;
      const col = layer.get(n.id)!;
      const row = cells.get(col) ?? 0;
      cells.set(col, row + 1);
      rowOf.set(n.id, row);
      rows = Math.max(rows, row + 1);
    }
    laneRows.set(lane.id, rows);
  }

  const maxLayer = Math.max(0, ...nodes.map((n) => layer.get(n.id)!));
  const laneX = POOL_X + POOL_LABEL_W;
  const laneW = PAD_X * 2 + (maxLayer + 1) * COL_W;
  const laneBoxes: Record<string, Box> = {};
  let y = POOL_Y;
  for (const lane of lanes) {
    const h = Math.max(MIN_LANE_H, laneRows.get(lane.id)! * ROW_H + LANE_PAD_Y * 2);
    laneBoxes[lane.id] = { x: laneX, y, w: laneW, h };
    y += h;
  }
  const pool: Box = { x: POOL_X, y: POOL_Y, w: laneW + POOL_LABEL_W, h: y - POOL_Y };

  const nodeBoxes: Record<string, Box> = {};
  for (const n of nodes) {
    const lane = laneBoxes[n.laneId!]!;
    const rows = laneRows.get(n.laneId!)!;
    const { w, h } = sizeOf(n.type);
    const cx = laneX + PAD_X + layer.get(n.id)! * COL_W + SIZE.task.w / 2;
    const blockH = rows * ROW_H;
    const cy = lane.y + (lane.h - blockH) / 2 + rowOf.get(n.id)! * ROW_H + ROW_H / 2;
    nodeBoxes[n.id] = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h };
  }

  const edges: LayoutResult["edges"] = {};
  for (const f of flows) {
    const s = nodeBoxes[f.from];
    const t = nodeBoxes[f.to];
    if (!s || !t) continue;
    const sc = { x: s.x + s.w / 2, y: s.y + s.h / 2 };
    const tc = { x: t.x + t.w / 2, y: t.y + t.h / 2 };
    if (t.x >= s.x + s.w) {
      // A normal left-to-right link: when the row changes, it bends in the gap between columns.
      if (Math.abs(sc.y - tc.y) < 2) {
        edges[f.id] = [
          { x: s.x + s.w, y: sc.y },
          { x: t.x, y: tc.y },
        ];
      } else {
        const midX = Math.round(s.x + s.w + Math.min(30, (t.x - s.x - s.w) / 2));
        edges[f.id] = [
          { x: s.x + s.w, y: sc.y },
          { x: midX, y: sc.y },
          { x: midX, y: tc.y },
          { x: t.x, y: tc.y },
        ];
      }
    } else if (Math.abs(sc.x - tc.x) < 2) {
      // Same column: a vertical link.
      const down = tc.y > sc.y;
      edges[f.id] = [
        { x: sc.x, y: down ? s.y + s.h : s.y },
        { x: tc.x, y: down ? t.y : t.y + t.h },
      ];
    } else {
      // A link back: goes around from below.
      const bottom = Math.max(s.y + s.h, t.y + t.h) + 22;
      edges[f.id] = [
        { x: sc.x, y: s.y + s.h },
        { x: sc.x, y: bottom },
        { x: tc.x, y: bottom },
        { x: tc.x, y: t.y + t.h },
      ];
    }
  }

  return { pool, lanes: laneBoxes, nodes: nodeBoxes, edges };
}

/**
 * The question of a gateway goes above it: links that return for rework run below.
 * A link that leaves upwards passes on the right, so the question moves a little to the left.
 */
function gatewayLabel(name: string, box: Box, linkGoesUp: boolean): Box {
  const lines = Math.min(3, Math.ceil((name.length * 6) / LABEL_W));
  const h = lines * LABEL_LINE_H;
  return { x: box.x + box.w / 2 - LABEL_W / 2 - (linkGoesUp ? 20 : 0), y: box.y - h - 4, w: LABEL_W, h };
}

/** The name of a link that changes the row stands at its first bend, before the border of the lane. */
function bendLabel(name: string, points: LayoutResult["edges"][string]): Box | null {
  const [, from, to] = points;
  if (points.length !== 4 || !from || !to || from.x !== to.x) return null;
  const w = Math.min(LABEL_W, name.length * 6 + 6);
  return { x: from.x + 4, y: to.y > from.y ? from.y + 12 : from.y - 12 - LABEL_LINE_H, w, h: LABEL_LINE_H };
}

export function graphToBpmnXml(input: PGraph): string {
  const graph = normalizeGraph(input);
  const L = layoutGraph(graph);
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const f of graph.flows) {
    (outgoing.get(f.from) ?? outgoing.set(f.from, []).get(f.from)!).push(f.id);
    (incoming.get(f.to) ?? incoming.set(f.to, []).get(f.to)!).push(f.id);
  }

  const lanesXml = graph.lanes
    .map((lane) => {
      const refs = graph.nodes
        .filter((n) => n.laneId === lane.id)
        .map((n) => `        <bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`)
        .join("\n");
      const a = attrs({
        id: lane.id,
        name: lane.name,
        ...rolePropsToAttrs({
          roleKind: lane.roleKind,
          assignees: lane.assignees,
          headcount: lane.headcount,
          roleTemplateId: lane.templateId,
        }),
      });
      return `      <bpmn:lane${a}>\n${refs}\n      </bpmn:lane>`;
    })
    .join("\n");

  const nodesXml = graph.nodes
    .map((n) => {
      const tag = taskTag(n.type, n.props.executorType);
      const a = attrs({ id: n.id, name: n.name || undefined, ...stepPropsToAttrs(n.props) });
      const inc = (incoming.get(n.id) ?? []).map((id) => `      <bpmn:incoming>${id}</bpmn:incoming>`);
      const out = (outgoing.get(n.id) ?? []).map((id) => `      <bpmn:outgoing>${id}</bpmn:outgoing>`);
      const body = [...inc, ...out].join("\n");
      return body ? `    <${tag}${a}>\n${body}\n    </${tag}>` : `    <${tag}${a} />`;
    })
    .join("\n");

  const flowsXml = graph.flows
    .map((f) => {
      const a = attrs({
        id: f.id,
        name: f.name ?? undefined,
        sourceRef: f.from,
        targetRef: f.to,
        "stp:flowHypothesis": f.hypothesis ? "true" : undefined,
      });
      return `    <bpmn:sequenceFlow${a} />`;
    })
    .join("\n");

  const bounds = (b: Box) => `<dc:Bounds x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" />`;
  const goesUp = (id: string) => (outgoing.get(id) ?? []).some((flow) => (L.edges[flow]?.at(-1)?.y ?? Infinity) < L.nodes[id]!.y);
  const shapes = [
    `      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true">${bounds(L.pool)}</bpmndi:BPMNShape>`,
    ...graph.lanes.map(
      (l) =>
        `      <bpmndi:BPMNShape id="${l.id}_di" bpmnElement="${l.id}" isHorizontal="true">${bounds(L.lanes[l.id]!)}</bpmndi:BPMNShape>`,
    ),
    ...graph.nodes.map((n) => {
      const marker = n.type === "xor" ? ' isMarkerVisible="true"' : "";
      const box = L.nodes[n.id]!;
      const label =
        sizeOf(n.type) === SIZE.gateway && n.name
          ? `<bpmndi:BPMNLabel>${bounds(gatewayLabel(n.name, box, goesUp(n.id)))}</bpmndi:BPMNLabel>`
          : "";
      return `      <bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}"${marker}>${bounds(box)}${label}</bpmndi:BPMNShape>`;
    }),
    ...graph.flows
      .filter((f) => L.edges[f.id])
      .map((f) => {
        const points = L.edges[f.id]!.map((p) => `<di:waypoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`).join("");
        const place = f.name ? bendLabel(f.name, L.edges[f.id]!) : null;
        const label = place ? `<bpmndi:BPMNLabel>${bounds(place)}</bpmndi:BPMNLabel>` : "";
        return `      <bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}">${points}${label}</bpmndi:BPMNEdge>`;
      }),
  ].join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:stp="${EXTENSION_NS}" id="Definitions_1" targetNamespace="https://github.com/Ocelloid/survey-to-process">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="${esc(graph.name)}" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:laneSet id="LaneSet_1">
${lanesXml}
    </bpmn:laneSet>
${nodesXml}
${flowsXml}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
${shapes}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

/** An empty diagram: a pool with one lane and a start event. */
export function emptyProcessXml(name: string): string {
  return graphToBpmnXml({
    name,
    lanes: [
      {
        id: "Lane_1",
        name: "Role 1",
        roleKind: "human",
        assignees: [],
        headcount: null,
        templateId: null,
      },
    ],
    nodes: [{ id: "Start_1", type: "start", bpmnType: "bpmn:StartEvent", name: "Start", laneId: "Lane_1", props: {} }],
    flows: [],
    annotations: [],
  });
}
