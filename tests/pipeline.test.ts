import assert from "node:assert/strict";
import { test } from "node:test";
import { bpmnXmlToGraph } from "../src/lib/bpmn/xml-to-graph";
import type { Survey } from "../src/lib/survey";
import type { Template } from "../src/lib/types";
import { getDb } from "../src/server/db";
import { replay } from "../src/server/llm/recorded";
import type { LlmRequest } from "../src/server/llm/request";
import { setAnswerer } from "../src/server/llm/run";
import { runDemo } from "../src/server/pipeline/demo";
import { generateDraft } from "../src/server/pipeline/draft";
import { runExtraction } from "../src/server/pipeline/extract";
import { createProcess, getProcess } from "../src/server/pipeline/processes";
import { listComments, listReviews } from "../src/server/pipeline/reviews";
import { importSurvey, loadExtractions, loadSurvey, loadTemplates, replaceTemplates } from "../src/server/pipeline/surveys";
import { readSample, silentJob, useTempDatabase } from "./helpers";

useTempDatabase();

const ofKind = <K extends Template["kind"]>(templates: Template[], kind: K) =>
  templates.filter((t): t is Extract<Template, { kind: K }> => t.kind === kind);

const says = (answer: unknown) => ({ text: JSON.stringify(answer), inputTokens: null, outputTokens: null });
const nothingMerged = { taskTemplates: [], roleTemplates: [], blockerTemplates: [] };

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

test("processing some of the people keeps the others in the library", async () => {
  const before = await loadTemplates("quillfeather-2026");
  const { persons } = await loadSurvey("quillfeather-2026");
  const requests: LlmRequest[] = [];
  setAnswerer((request) => {
    requests.push(request);
    return replay(request);
  });
  await runExtraction("quillfeather-2026", { personIds: persons.slice(1).map((p) => p.id), force: true }, silentJob);
  setAnswerer(null);
  assert.ok(!requests.some((r) => r.about === "Employee 1"), "only the selected people are sent again");
  assert.deepEqual(await loadTemplates("quillfeather-2026"), before);
});

test("a failed call leaves the earlier result in place", async () => {
  const before = await loadTemplates("quillfeather-2026");
  setAnswerer((request) => {
    if (request.key === "task_elements" && request.about === "Employee 4") throw new Error("the model is down");
    return replay(request);
  });
  const result = await runExtraction("quillfeather-2026", { force: true }, silentJob);
  setAnswerer(null);
  assert.deepEqual(result.failures, ["Employee 4, tasks: the model is down"]);
  assert.deepEqual(await loadTemplates("quillfeather-2026"), before);
});

test("a task the model skips stays in the library as the person wrote it", async () => {
  const survey = readSample() as Survey;
  await importSurvey({ ...survey, id: "skipped" });
  setAnswerer(async (request) => {
    if (request.key === "merge_templates") return says(nothingMerged);
    if (request.key === "work_conditions") return says({ blockers: [], energizers: [], drainers: [] });
    const answer = JSON.parse((await replay(request)).text);
    if (request.about === "Employee 1") answer.elements.shift();
    return says(answer);
  });
  await runExtraction("skipped", {}, silentJob);
  setAnswerer(null);

  const tasks = ofKind(await loadTemplates("skipped"), "task");
  assert.equal(tasks.length, survey.respondents.flatMap((r) => r.tasks).length);
  const skipped = survey.respondents.find((r) => r.position === "Accountant")!.tasks[0]!;
  const kept = tasks.find((t) => t.title === skipped.name)!;
  assert.equal(kept.data.summary, skipped.description);
  assert.equal(kept.data.avgTimeShare, skipped.share);
});

test("a blocker the model gives twice is kept once, with the tasks and the quotes of both", async () => {
  await importSurvey({ ...readSample(), id: "repeated" });
  setAnswerer(async (request) => {
    if (request.key === "merge_templates") return says(nothingMerged);
    const answer = JSON.parse((await replay(request)).text);
    // The same blocker again, this time tied to another task and with other words of the same comment.
    if (request.key === "work_conditions" && request.about === "Employee 1") {
      answer.blockers.push({ ...answer.blockers[0], relatedTaskIds: ["t2"], quote: "I look for the right one by hand" });
    }
    return says(answer);
  });
  const result = await runExtraction("repeated", {}, silentJob);
  assert.deepEqual(result.failures, []);

  const templates = await loadTemplates("repeated");
  assert.equal(ofKind(templates, "person").length, 5, "the library is whole");
  const blockers = ofKind(templates, "blocker");
  assert.equal(blockers.length, 12);
  const [twice, ...more] = blockers.filter((b) => b.title === "Two documents disagree about the weight");
  assert.deepEqual(more, []);
  assert.equal(twice!.data.taskTemplateIds.length, 2);
  assert.equal(twice!.data.quotes.length, 2);

  // The answer is stored as it came, with both copies, as the earlier versions stored it,
  // and the next run builds the same library from it.
  const first = (await loadSurvey("repeated")).persons.find((p) => p.ordinal === 1)!.id;
  const stored = (await loadExtractions("repeated")).conditions.get(first)!.blockers;
  assert.equal(stored.filter((b) => b.title === twice!.title).length, 2);
  await runExtraction("repeated", {}, silentJob);
  setAnswerer(null);
  assert.deepEqual(await loadTemplates("repeated"), templates);
});

test("copies of a blocker that the model puts into different templates stay there, under the ids they always had", async () => {
  await importSurvey({ ...readSample(), id: "apart" });
  setAnswerer(async (request) => {
    if (request.key === "merge_templates") {
      return says({
        ...nothingMerged,
        blockerTemplates: [
          { id: "B1", title: "Documents disagree", memberKeys: ["1.b1", "2.b1"] },
          { id: "B2", title: "Data is typed twice", memberKeys: ["1.b2", "3.b1"] },
        ],
      });
    }
    const answer = JSON.parse((await replay(request)).text);
    if (request.key === "work_conditions" && request.about === "Employee 1") answer.blockers.push(answer.blockers[0]);
    return says(answer);
  });
  await runExtraction("apart", {}, silentJob);
  setAnswerer(null);
  const blockers = ofKind(await loadTemplates("apart"), "blocker");
  assert.equal(blockers.length, 11);
  // Written down from the first version of the app: diagrams made with it refer to templates by these ids.
  assert.deepEqual(
    blockers.slice(0, 2).map((b) => [b.title, b.id, b.data.personIds.length]),
    [
      ["Documents disagree", "FzvPuBrWBm-B", 2],
      ["Data is typed twice", "kASZOOQgpRM6", 2],
    ],
  );
});

test("two blockers of one person under the same title keep ids of their own in any order", async () => {
  await importSurvey({ ...readSample(), id: "same-title" });
  let merged: unknown = nothingMerged;
  setAnswerer(async (request) => {
    if (request.key === "merge_templates") return says(merged);
    const answer = JSON.parse((await replay(request)).text);
    // Two conditions, one wording.
    if (request.key === "work_conditions" && request.about === "Employee 3") answer.blockers[1].title = answer.blockers[0].title;
    return says(answer);
  });
  const third = (await loadSurvey("same-title")).persons.find((p) => p.ordinal === 3)!.id;
  const idsOf = async () => {
    const own = ofKind(await loadTemplates("same-title"), "blocker").filter((b) => b.data.personIds[0] === third);
    return Object.fromEntries(own.map((b) => [b.data.condition, b.id]));
  };

  await runExtraction("same-title", {}, silentJob);
  const before = await idsOf();
  assert.equal(Object.keys(before).length, 4);
  assert.notEqual(before["Clear priorities"], before["Good tools"]);

  // The model now returns the second of the two first, as a group of its own.
  merged = { ...nothingMerged, blockerTemplates: [{ id: "B1", title: "Orders are typed twice", memberKeys: ["3.b2"] }] };
  await runExtraction("same-title", {}, silentJob);
  setAnswerer(null);
  assert.deepEqual(await idsOf(), before);
});

test("a library that cannot be saved leaves the previous one in place", async () => {
  const before = await loadTemplates("quillfeather-2026");
  // Two templates with one id cannot both be saved.
  await assert.rejects(replaceTemplates("quillfeather-2026", [before[0]!, before[0]!]));
  assert.deepEqual(await loadTemplates("quillfeather-2026"), before);
});

test("the same file again keeps the library, a changed one starts it over", async () => {
  const survey = { ...(readSample() as Survey), id: "again" };
  await importSurvey(survey);
  setAnswerer(async (request) => (request.key === "merge_templates" ? says(nothingMerged) : replay(request)));
  await runExtraction("again", {}, silentJob);
  setAnswerer(null);
  const before = await loadTemplates("again");
  assert.ok(before.length > 0);

  await importSurvey(survey);
  assert.deepEqual(await loadTemplates("again"), before);

  await importSurvey({ ...survey, name: "Another week" });
  assert.deepEqual(await loadTemplates("again"), []);
});

test("a draft without a start or with a link to nowhere is asked for again and never saved", async () => {
  process.env.LLM_RETRY_DELAY_MS = "0";
  const diagram = await createProcess({ name: "Wholesale order", surveyId: "quillfeather-2026" });
  let calls = 0;
  setAnswerer(async (request) => {
    const answer = JSON.parse((await replay(request)).text);
    if (++calls === 2) answer.flows[0].to = "N99";
    else answer.nodes.find((n: { type: string }) => n.type === "start").type = "task";
    return says(answer);
  });
  await assert.rejects(generateDraft(diagram.id, {}), /nodes has 0 start events instead of one/);
  setAnswerer(null);
  assert.equal(calls, 3);
  assert.equal((await getProcess(diagram.id)).xml, diagram.xml);

  const errors = (await (await getDb()).query.llmRuns.findMany()).flatMap((r) => (r.promptKey === "process_draft" ? (r.error ?? []) : []));
  assert.ok(errors.some((e) => e.endsWith("flows refer to “N99”, which is not a step")));
});

test("a draft with no role selected takes nothing from the library", async () => {
  const diagram = await createProcess({ name: "Returned bags", surveyId: "quillfeather-2026" });
  await assert.rejects(generateDraft(diagram.id, { roleTemplateIds: [] }), /needs survey templates or a written description/);
  assert.equal((await getProcess(diagram.id)).xml, diagram.xml);

  const requests: LlmRequest[] = [];
  const event = { templateId: null, executor: null, hypothesis: false, laneId: "L1" };
  setAnswerer(async (request) => {
    requests.push(request);
    return says({
      processName: "Returned bags",
      lanes: [{ id: "L1", name: "Warehouse", kind: "human", roleTemplateId: null }],
      nodes: [
        { ...event, id: "N1", type: "start", name: "A café sends a bag back" },
        { ...event, id: "N2", type: "task", name: "Weigh the bag", executor: "human" },
        { ...event, id: "N3", type: "end", name: "The café gets its money back" },
      ],
      flows: [
        { from: "N1", to: "N2", label: null, confidence: "stated" },
        { from: "N2", to: "N3", label: null, confidence: "stated" },
      ],
      leftOut: [],
      notes: [],
    });
  });
  const description = "A café sends a bag back, the warehouse weighs it, and the café gets its money back.";
  const result = await generateDraft(diagram.id, { roleTemplateIds: [], description });
  setAnswerer(null);
  assert.equal(requests.length, 1);
  assert.match(requests[0]!.user, /Roles from the survey \(JSON\):\n—\n\nTask templates from the survey \(JSON\):\n—$/);
  assert.equal(result.lanes, 1);
  assert.equal(result.steps, 1);
});

test("with a key the sample also gets a review link, without the comments on the recorded draft", async () => {
  process.env.OPENAI_API_KEY = "unused";
  setAnswerer(replay);
  const { processId } = await runDemo(silentJob);
  setAnswerer(null);
  delete process.env.OPENAI_API_KEY;
  assert.equal((await listReviews(processId)).length, 1);
  assert.deepEqual(await listComments(processId), []);
});
