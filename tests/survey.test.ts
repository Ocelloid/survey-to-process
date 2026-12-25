import assert from "node:assert/strict";
import { test } from "node:test";
import { surveySchema, type SurveyCondition } from "../src/lib/survey";
import { canBeBlocker, severityOf, verifiedQuote } from "../src/server/pipeline/blockers";
import { weightedMetrics } from "../src/server/pipeline/extract";
import { importSurvey } from "../src/server/pipeline/surveys";
import { readSample, useTempDatabase } from "./helpers";

useTempDatabase();

const condition = (importance: number, satisfaction: number): SurveyCondition => ({
  id: "c",
  name: "Good tools",
  importance,
  satisfaction,
  comment: "The labels are printed on a computer in another room.",
});

test("a survey file with repeated ids or ratings outside the scale is rejected", () => {
  assert.ok(surveySchema.safeParse(readSample()).success);

  const twice = readSample();
  twice.respondents[1].id = twice.respondents[0].id;
  assert.match(surveySchema.safeParse(twice).error!.issues[0]!.message, /share the id/);

  const sameTask = readSample();
  sameTask.respondents[0].tasks[1].id = sameTask.respondents[0].tasks[0].id;
  assert.match(surveySchema.safeParse(sameTask).error!.issues[0]!.message, /two tasks with the id/);

  const offScale = readSample();
  offScale.respondents[0].tasks[0].interest = 6;
  assert.deepEqual(surveySchema.safeParse(offScale).error!.issues[0]!.path, ["respondents", 0, "tasks", 0, "interest"]);
});

test("numbers follow positions and survive a repeated import", async () => {
  const first = await importSurvey(readSample());
  assert.deepEqual(
    first.persons.map((p) => p.position),
    ["Accountant", "Head Roaster", "Sales Coordinator", "Warehouse Lead", "Wholesale Account Manager"],
  );

  const changed = readSample();
  changed.respondents = changed.respondents.filter((r: { position: string }) => r.position !== "Accountant");
  changed.respondents.push({ ...changed.respondents[0], id: "r6", position: "Barista Trainer" });
  const second = await importSurvey(changed);
  const numberOf = new Map(second.persons.map((p) => [p.position, p.ordinal]));
  assert.equal(numberOf.get("Head Roaster"), 2, "people who stay keep their number");
  assert.equal(numberOf.get("Barista Trainer"), 6, "a new person does not take the number of someone who left");
});

test("only an important and poorly met condition can be a blocker", () => {
  assert.ok(canBeBlocker(condition(5, 2)));
  assert.ok(canBeBlocker(condition(4, 3)));
  assert.ok(!canBeBlocker(condition(3, 3)), "satisfied as much as it matters");
  assert.ok(!canBeBlocker(condition(5, 4)), "satisfied well enough");
});

test("severity comes from the ratings", () => {
  assert.equal(severityOf(condition(5, 1)), "high");
  assert.equal(severityOf(condition(4, 2)), "high");
  assert.equal(severityOf(condition(5, 3)), "medium");
  assert.equal(severityOf(condition(3, 2)), "medium");
  assert.equal(severityOf(condition(2, 1)), "medium");
});

test("a quote stays only when the person wrote it", () => {
  const comment = "The labels are printed on a computer in another room.";
  assert.equal(verifiedQuote("the labels are printed  on a computer", comment), "the labels are printed  on a computer");
  assert.equal(verifiedQuote("“The labels are printed on a computer in another room”", comment).length > 0, true);
  assert.equal(verifiedQuote("Labels should be printed closer", comment), "");
  assert.equal(verifiedQuote("", comment), "");
  assert.equal(verifiedQuote("anything", null), "");
});

test("averages are weighted by time share and skip unrated tasks", () => {
  const task = (share: number, difficulty: number | null, interest: number | null) => ({
    id: "t",
    name: "Task",
    description: null,
    share,
    difficulty,
    interest,
  });
  assert.deepEqual(weightedMetrics([task(75, 1, 5), task(25, 5, 1)]), { difficulty: 2, interest: 4 });
  assert.deepEqual(weightedMetrics([task(50, 2, 2), task(50, null, 5)]), { difficulty: 2, interest: 2 });
  assert.equal(weightedMetrics([task(100, null, null)]), null);
});
