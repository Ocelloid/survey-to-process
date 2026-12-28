import assert from "node:assert/strict";
import { test } from "node:test";
import { BpmnModdle } from "bpmn-moddle";
import { emptyProcessXml, graphToBpmnXml, layoutGraph, normalizeGraph } from "../src/lib/bpmn/graph-to-xml";
import { extensionModdle } from "../src/lib/bpmn/extension";
import { bpmnXmlToGraph, walkOrder } from "../src/lib/bpmn/xml-to-graph";
import type { PGraph } from "../src/lib/types";

const lane = (id: string, name: string) => ({
  id,
  name,
  roleKind: "human" as const,
  assignees: [] as string[],
  headcount: null,
  templateId: null,
});

const sample: PGraph = {
  name: "Order handling",
  lanes: [lane("l1", "Manager"), lane("l2", "Analyst")],
  nodes: [
    { id: "s", type: "start", bpmnType: "", name: "Request received", laneId: "l1", props: {} },
    {
      id: "t1",
      type: "task",
      bpmnType: "",
      name: "Take the request",
      laneId: "l1",
      props: { executorType: "human", action: "takes", timeShare: 20, metrics: { difficulty: 4, interest: 2.5 } },
    },
    { id: "g", type: "xor", bpmnType: "", name: "Enough data?", laneId: "l1", props: {} },
    { id: "t2", type: "task", bpmnType: "", name: "Check <data> & totals", laneId: "l2", props: { executorType: "agent", hypothesis: true } },
    { id: "t3", type: "task", bpmnType: "", name: "Ask for details", laneId: "l1", props: {} },
    { id: "e", type: "end", bpmnType: "", name: "Done", laneId: null, props: {} },
  ],
  flows: [
    { id: "f1", from: "s", to: "t1", name: null, hypothesis: false },
    { id: "f2", from: "t1", to: "g", name: null, hypothesis: false },
    { id: "f3", from: "g", to: "t2", name: "yes", hypothesis: true },
    { id: "f4", from: "g", to: "t3", name: "no", hypothesis: false },
    { id: "f5", from: "t3", to: "t1", name: null, hypothesis: false }, // a loop
    { id: "f6", from: "t2", to: "e", name: null, hypothesis: false },
    { id: "f7", from: "t2", to: "missing", name: null, hypothesis: false }, // a broken reference
  ],
  annotations: [],
};

test("a graph becomes valid BPMN and reads back", async () => {
  const xml = graphToBpmnXml(sample);
  const moddle = new BpmnModdle({ stp: extensionModdle });
  const { warnings } = await moddle.fromXML(xml);
  assert.deepEqual(warnings, []);

  const back = await bpmnXmlToGraph(xml);
  assert.equal(back.name, "Order handling");
  assert.deepEqual(
    back.lanes.map((l) => l.name),
    ["Manager", "Analyst"],
  );
  assert.equal(back.nodes.length, 6);
  assert.equal(back.flows.length, 6, "a link to a missing step is dropped");

  const t1 = back.nodes.find((n) => n.name === "Take the request")!;
  assert.equal(t1.bpmnType, "bpmn:UserTask");
  assert.equal(t1.props.executorType, "human");
  assert.equal(t1.props.timeShare, 20);
  assert.deepEqual(t1.props.metrics, { difficulty: 4, interest: 2.5 });

  const t2 = back.nodes.find((n) => n.name.startsWith("Check"))!;
  assert.equal(t2.name, "Check <data> & totals");
  assert.equal(t2.bpmnType, "bpmn:ServiceTask");
  assert.equal(t2.props.hypothesis, true);
  assert.equal(back.lanes.find((l) => l.id === t2.laneId)!.name, "Analyst");

  const end = back.nodes.find((n) => n.type === "end")!;
  assert.equal(back.lanes.find((l) => l.id === end.laneId)!.name, "Analyst", "a step without a lane inherits its neighbour's lane");
  assert.equal(back.flows.filter((f) => f.hypothesis).length, 1);
});

test("layout: steps do not overlap and stay inside their lanes", () => {
  const g = normalizeGraph(sample);
  const L = layoutGraph(g);
  const boxes = Object.entries(L.nodes);
  for (const [id, b] of boxes) {
    const node = g.nodes.find((n) => n.id === id)!;
    const laneBox = L.lanes[node.laneId!]!;
    assert.ok(b.x >= laneBox.x && b.x + b.w <= laneBox.x + laneBox.w, `${id} fits its lane horizontally`);
    assert.ok(b.y >= laneBox.y && b.y + b.h <= laneBox.y + laneBox.h, `${id} fits its lane vertically`);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]![1];
      const b = boxes[j]![1];
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!overlap, `${boxes[i]![0]} and ${boxes[j]![0]} do not overlap`);
    }
  }
  // The question of a gateway stands above it, out of the way of returning links.
  const label = graphToBpmnXml(sample).match(/bpmnElement="g"[^>]*><dc:Bounds[^>]*y="(\d+)"[^>]*\/><bpmndi:BPMNLabel><dc:Bounds[^>]*y="(\d+)" width="\d+" height="(\d+)"/)!;
  assert.ok(Number(label[2]) + Number(label[3]) <= Number(label[1]));
  // The name of a link to another lane stands inside the lane the link leaves.
  const yes = graphToBpmnXml(sample).match(/bpmnElement="f3">.*?<bpmndi:BPMNLabel><dc:Bounds[^>]*y="(\d+)" width="\d+" height="(\d+)"/)!;
  const from = L.lanes[g.nodes.find((n) => n.id === "g")!.laneId!]!;
  assert.ok(Number(yes[1]) >= from.y && Number(yes[1]) + Number(yes[2]) <= from.y + from.h);
  // A loop does not break the order: “Take the request” is left of the gateway.
  const t1 = g.nodes.find((n) => n.name === "Take the request")!;
  const gw = g.nodes.find((n) => n.type === "xor")!;
  assert.ok(L.nodes[t1.id]!.x < L.nodes[gw.id]!.x);
});

test("the walk-through starts at the beginning and covers every step", async () => {
  const graph = await bpmnXmlToGraph(graphToBpmnXml(sample));
  const order = walkOrder(graph);
  assert.equal(order.length, graph.nodes.length);
  assert.equal(graph.nodes.find((n) => n.id === order[0])!.type, "start");
  assert.equal(new Set(order).size, order.length);
});

test("an empty diagram has a pool, a lane and a start", async () => {
  const graph = await bpmnXmlToGraph(emptyProcessXml("New process"));
  assert.equal(graph.lanes.length, 1);
  assert.equal(graph.nodes.length, 1);
  assert.equal(graph.nodes[0]!.type, "start");
});

test("a stored diagram with too many unreadable parts is given up on, not read for minutes", async () => {
  const withUnknown = (n: number) => graphToBpmnXml(sample).replace("</bpmn:process>", `${"\n<bpmn:unknown />".repeat(n)}</bpmn:process>`);
  assert.equal((await bpmnXmlToGraph(withUnknown(500))).nodes.length, 6);
  await assert.rejects(bpmnXmlToGraph(withUnknown(20_000)), /too many parts that are not BPMN/);
});
