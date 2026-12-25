import assert from "node:assert/strict";
import { test } from "node:test";
import { bpmnXmlToGraph } from "../src/lib/bpmn/xml-to-graph";
import type { Survey } from "../src/lib/survey";
import type { Template } from "../src/lib/types";
import { replay } from "../src/server/llm/recorded";
import type { LlmRequest } from "../src/server/llm/request";
import { setAnswerer } from "../src/server/llm/run";
import { runDemo } from "../src/server/pipeline/demo";
import { runExtraction } from "../src/server/pipeline/extract";
import { getProcess } from "../src/server/pipeline/processes";
import { listComments } from "../src/server/pipeline/reviews";
import { importSurvey, loadTemplates } from "../src/server/pipeline/surveys";
import { readSample, silentJob, useTempDatabase } from "./helpers";

useTempDatabase();

const ofKind = <K extends Template["kind"]>(templates: Template[], kind: K) =>
  templates.filter((t): t is Extract<Template, { kind: K }> => t.kind === kind);

test("the sample goes from the survey to an analysed diagram, and names never reach the model", async () => {
  const survey = readSample() as Survey;
  const requests: LlmRequest[] = [];
  setAnswerer((request) => {
    requests.push(request);
    return replay(request);
  });
  const { processId, surveyId } = await runDemo(silentJob);
  setAnswerer(null);

  // Two calls per person, one to merge, one to draft, one to analyse.
  assert.equal(requests.length, survey.respondents.length * 2 + 3);
  const sent = requests.map((r) => `${r.system}\n${r.user}`).join("\n");
  assert.match(sent, /Employee 5/);
  for (const { displayName } of survey.respondents) {
    for (const part of displayName.split(" ")) assert.ok(!sent.includes(part), `“${part}” was sent to the model`);
  }

  const templates = await loadTemplates(surveyId);
  const tasks = ofKind(templates, "task");
  assert.equal(tasks.length, 20);
  assert.equal(ofKind(templates, "role").length, 4);
  assert.equal(ofKind(templates, "blocker").length, 6);
  assert.equal(ofKind(templates, "person").length, 5);

  // Two people enter orders: 35% of time with ratings 2 and 2, 50% with ratings 1 and 1.
  const entry = tasks.find((t) => t.title === "Enter the wholesale order")!;
  assert.deepEqual(entry.data.metrics, { difficulty: 1.4, interest: 1.4 });
  assert.equal(entry.data.avgTimeShare, 43);

  const process = await getProcess(processId);
  const graph = await bpmnXmlToGraph(process.xml);
  assert.equal(graph.lanes.length, 5);
  assert.equal(graph.nodes.length, 13);
  assert.equal(graph.flows.length, 14);
  assert.equal(graph.flows.filter((f) => f.hypothesis).length, 5);
  const libraryIds = new Set(templates.map((t) => t.id));
  for (const n of graph.nodes) if (n.props.templateId) assert.ok(libraryIds.has(n.props.templateId));

  const elementIds = new Set([...graph.nodes, ...graph.lanes].map((e) => e.id));
  const recommendations = process.meta.analysis!.recommendations;
  assert.equal(recommendations.length, 6);
  for (const r of recommendations) for (const id of r.elementIds) assert.ok(elementIds.has(id), `${id} is on the diagram`);
  for (const c of await listComments(processId)) assert.ok(elementIds.has(c.elementId!), `a comment points at ${c.elementId}`);
});

test("rebuilding the library with the same groups keeps the ids that diagrams refer to", async () => {
  const before = await loadTemplates("quillfeather-2026");
  await runExtraction("quillfeather-2026", { force: true }, silentJob);
  assert.deepEqual(await loadTemplates("quillfeather-2026"), before);
});

test("whatever the model returns, every task and person lands in exactly one template", async () => {
  await importSurvey({ ...readSample(), id: "messy" });
  setAnswerer(async (request) => {
    const answer = JSON.parse((await replay(request)).text);
    if (request.key === "merge_templates") {
      const [first, second, ...rest] = answer.taskTemplates;
      // One group is forgotten, one key is repeated, one key does not exist.
      answer.taskTemplates = [first, { ...second, memberKeys: [...second.memberKeys, first.memberKeys[0], "9.9"] }, ...rest.slice(1)];
      answer.roleTemplates = [{ ...answer.roleTemplates[0], personNumbers: [5, 3, 3, 42] }];
      answer.blockerTemplates = [];
    }
    return { text: JSON.stringify(answer), inputTokens: null, outputTokens: null };
  });
  const result = await runExtraction("messy", {}, silentJob);
  setAnswerer(null);
  assert.deepEqual(result.failures, []);

  const survey = readSample() as Survey;
  const templates = await loadTemplates("messy");
  const placed = ofKind(templates, "task").flatMap((t) => t.data.members.map((m) => m.taskId));
  const expected = survey.respondents.flatMap((r) => r.tasks.map((t) => `messy/${r.id}/${t.id}`));
  assert.deepEqual([...placed].sort(), [...expected].sort());

  const people = ofKind(templates, "role").flatMap((t) => t.data.personIds);
  assert.deepEqual([...people].sort(), survey.respondents.map((r) => `messy/${r.id}`).sort());
  assert.equal(ofKind(templates, "blocker").length, 12, "blockers the model left out become templates of their own");
});

test("one failed answer does not stop the others", async () => {
  await importSurvey({ ...readSample(), id: "partial" });
  setAnswerer((request) => {
    if (request.key === "work_conditions" && request.about === "Employee 2") throw new Error("the model is down");
    if (request.key !== "merge_templates") return replay(request);
    return Promise.resolve({
      text: JSON.stringify({ taskTemplates: [], roleTemplates: [], blockerTemplates: [] }),
      inputTokens: null,
      outputTokens: null,
    });
  });
  const result = await runExtraction("partial", {}, silentJob);
  setAnswerer(null);
  assert.equal(result.people, 5);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0]!, /Employee 2, conditions: the model is down/);
});
