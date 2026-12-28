import assert from "node:assert/strict";
import { test } from "node:test";
import { PUT } from "../src/app/api/processes/[id]/route";
import { POST } from "../src/app/api/processes/route";
import { emptyProcessXml } from "../src/lib/bpmn/graph-to-xml";
import { createProcess, getProcess, listProcesses } from "../src/server/pipeline/processes";
import { useTempDatabase } from "./helpers";

useTempDatabase();

const request = (body: unknown) => new Request("http://127.0.0.1:3200/", { method: "POST", body: JSON.stringify(body) });

/** A diagram as another editor writes it: its own attributes, and a link to a step that is not there. */
const FOREIGN = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1">
  <process id="Process_1">
    <userTask id="Task_1" name="Check the invoice" camunda:assignee="accountant" />
    <sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_2" />
  </process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>`;

/** Puts something between the steps. The editor skips what it cannot read there. */
const withInside = (text: string) => FOREIGN.replace("  </process>", `${text}</process>`);

const REFUSED: Array<[xml: string, why: string]> = [
  ...["totally not bpmn", "", "<html><body>definitions</body></html>", emptyProcessXml("Cut short").slice(0, 300)].map(
    (xml): [string, string] => [xml, "does not look like BPMN"],
  ),
  // The database would keep the text only up to this character.
  [FOREIGN.replace("Check", "Check\0"), "does not look like BPMN"],
  // The process without its shapes, and the same with words around it: the editor opens neither.
  ...[
    FOREIGN.replace(/ {2}<bpmndi:BPMNDiagram[^]*<\/bpmndi:BPMNDiagram>\n/, ""),
    'not a diagram <definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" /> at all',
  ].map((xml): [string, string] => [xml, "has no diagram part, only the process itself, so the editor would have nothing to show"]),
  // The parser is slow on what it cannot read: these took from 4 to 40 seconds. With many lines the limit is lower.
  ...[withInside("\n<unknown />".repeat(20_000)), withInside("\n".repeat(1_000_000) + "<unknown />".repeat(2000))].map(
    (xml): [string, string] => [xml, "has too many parts that are not BPMN"],
  ),
];

test("a diagram is replaced only by a diagram that the editor can open", async () => {
  const diagram = await createProcess({ name: "Wholesale order" });
  const put = (body: unknown) => PUT(request(body), { params: Promise.resolve({ id: diagram.id }) });

  for (const [xml, why] of REFUSED) {
    const refused = await put({ xml, name: "Renamed" });
    assert.equal(refused.status, 400, `saved “${xml.slice(0, 40)}”`);
    assert.deepEqual(await refused.json(), { error: `Not saved: the text ${why}` });
  }
  const kept = await getProcess(diagram.id);
  assert.equal(kept.xml, diagram.xml);
  assert.equal(kept.name, "Wholesale order", "a refused request changes nothing");

  for (const xml of [emptyProcessXml("Another one"), withInside("\n<unknown />".repeat(500)), FOREIGN]) {
    assert.equal((await put({ xml })).status, 200);
    assert.equal((await getProcess(diagram.id)).xml, xml);
  }
  assert.equal((await put({ name: "Renamed" })).status, 200);
  const renamed = await getProcess(diagram.id);
  assert.equal(renamed.name, "Renamed");
  assert.equal(renamed.xml, FOREIGN, "a request without a diagram leaves the diagram alone");
});

test("only a file that the editor can open is imported", async () => {
  const post = (body: unknown) => POST(request(body), { params: Promise.resolve({}) });
  const before = await listProcesses();
  for (const [xml, why] of REFUSED) {
    const refused = await post({ name: "Imported", xml });
    assert.equal(refused.status, 400, `imported “${xml.slice(0, 40)}”`);
    assert.deepEqual(await refused.json(), { error: `The file ${why}` });
  }
  assert.deepEqual(await listProcesses(), before);

  const imported = await post({ name: "Imported", xml: FOREIGN });
  assert.equal(imported.status, 200);
  const { process } = (await imported.json()) as { process: { id: string } };
  assert.equal((await getProcess(process.id)).xml, FOREIGN);

  const blank = await post({ name: "Blank" });
  assert.equal(blank.status, 200);
});
