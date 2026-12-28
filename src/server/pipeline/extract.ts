import { createHash } from "node:crypto";
import type { SurveyTask } from "@/lib/survey";
import type {
  BlockerTemplateData,
  Metrics,
  Person,
  PersonTemplateData,
  RoleTemplateData,
  TaskElement,
  TaskTemplateData,
  Template,
  WorkConditions,
} from "@/lib/types";
import { env } from "../env";
import type { JobCtx } from "../jobs";
import { mapLimit, runPrompt } from "../llm/run";
import type { PromptOutput } from "../prompts/defs";
import { canBeBlocker, severityOf, verifiedQuote } from "./blockers";
import { loadExtractions, loadSurvey, replaceTemplates, respondentOf, saveExtraction, type SurveyBundle } from "./surveys";

/**
 * Surveys → templates:
 *   1. for every person: process elements from the tasks they described;
 *   2. for every person: blockers from their working conditions;
 *   3. for the whole survey: merging into templates of tasks, roles and blockers.
 * The model words and groups things. Ratings, time shares and membership are computed here.
 */

const SEVERITY_RANK = { low: 0, medium: 1, high: 2 } as const;

/** Short task ids for the model: fewer tokens and fewer copying mistakes. */
const alias = (i: number) => `t${i + 1}`;

/** A task the model has skipped: only what the person wrote, with nothing added. */
const asWritten = (t: SurveyTask): TaskElement => ({
  taskId: t.id,
  title: t.name,
  action: "",
  object: "",
  summary: t.description ?? "",
  trigger: null,
  inputs: [],
  outputs: [],
  counterparties: [],
  tools: [],
  automation: { level: "none", rationale: "Not assessed: the model skipped this task." },
});

async function extractTasks(bundle: SurveyBundle, person: Person): Promise<TaskElement[]> {
  const { tasks } = respondentOf(bundle, person.id);
  const { data, promptVersion } = await runPrompt(
    "task_elements",
    {
      pseudonym: person.pseudonym,
      position: person.position,
      level: person.level,
      tasks: tasks.map((t, i) => ({
        id: alias(i),
        name: t.name,
        description: t.description,
        share: t.share,
        difficulty: t.difficulty,
        interest: t.interest,
      })),
    },
    { about: person.pseudonym },
  );
  // Real ids come back in place of aliases; unknown and repeated ones are dropped.
  const idOf = new Map(tasks.map((t, i) => [alias(i), t.id]));
  const elements = new Map<string, TaskElement>();
  for (const el of data.elements) {
    const taskId = idOf.get(el.taskId);
    if (taskId && !elements.has(taskId)) elements.set(taskId, { ...el, taskId });
  }
  const result = tasks.map((t) => elements.get(t.id) ?? asWritten(t));
  await saveExtraction(bundle.id, person.id, "task_elements", promptVersion, result);
  return result;
}

async function extractConditions(
  bundle: SurveyBundle,
  person: Person,
  elements: TaskElement[] | undefined,
): Promise<WorkConditions> {
  const { tasks, conditions, bestTask, worstTask } = respondentOf(bundle, person.id);
  const { data, promptVersion } = await runPrompt(
    "work_conditions",
    {
      pseudonym: person.pseudonym,
      position: person.position,
      conditions: conditions.map((c) => ({
        id: c.id,
        name: c.name,
        importance: c.importance,
        satisfaction: c.satisfaction,
        comment: c.comment,
        canBeBlocker: canBeBlocker(c),
      })),
      bestTask,
      worstTask,
      tasks: tasks.map((t, i) => ({ id: alias(i), title: elements?.find((e) => e.taskId === t.id)?.title ?? t.name })),
    },
    { about: person.pseudonym },
  );
  const taskIdOf = new Map(tasks.map((t, i) => [alias(i), t.id]));
  const conditionOf = new Map(conditions.filter(canBeBlocker).map((c) => [c.id, c]));
  const result: WorkConditions = {
    energizers: data.energizers,
    drainers: data.drainers,
    blockers: data.blockers.flatMap((b) => {
      const condition = conditionOf.get(b.conditionId);
      if (!condition) return [];
      return {
        title: b.title,
        condition: condition.name,
        severity: severityOf(condition),
        quote: verifiedQuote(b.quote, condition.comment),
        relatedTaskIds: b.relatedTaskIds.flatMap((id) => taskIdOf.get(id) ?? []),
      };
    }),
  };
  await saveExtraction(bundle.id, person.id, "work_conditions", promptVersion, result);
  return result;
}

// ───────────────────────── building templates ─────────────────────────

/** Share-weighted averages over the tasks that have both ratings. */
export function weightedMetrics(tasks: SurveyTask[]): Metrics | null {
  const rated = tasks.filter((t) => t.difficulty != null && t.interest != null);
  if (!rated.length) return null;
  const weight = (t: SurveyTask) => t.share || 1;
  const total = rated.reduce((sum, t) => sum + weight(t), 0);
  const average = (pick: (t: SurveyTask) => number) =>
    Math.round((rated.reduce((sum, t) => sum + pick(t) * weight(t), 0) / total) * 10) / 10;
  return { difficulty: average((t) => t.difficulty!), interest: average((t) => t.interest!) };
}

const uniq = <T>(items: T[]) => [...new Set(items)];

function mostFrequent(lists: string[][], max: number): string[] {
  const count = new Map<string, { n: number; text: string }>();
  for (const list of lists) {
    for (const item of uniq(list.map((s) => s.trim()).filter(Boolean))) {
      const key = item.toLowerCase();
      const known = count.get(key);
      if (known) known.n++;
      else count.set(key, { n: 1, text: item });
    }
  }
  return [...count.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((v) => v.text);
}

const shorten = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

type TaskRef = { key: string; person: Person; task: SurveyTask; element: TaskElement };
type BlockerRef = { key: string; person: Person; blocker: WorkConditions["blockers"][number] };
type Merged = PromptOutput<"merge_templates">;

/** Takes the model's groups, drops unknown and repeated keys, and adds what the model has forgotten. */
function assignOnce<G extends { memberKeys: string[] }, R extends { key: string }>(
  groups: G[],
  refs: R[],
  single: (ref: R) => G,
): Array<{ group: G; members: R[] }> {
  const free = new Map(refs.map((r) => [r.key, r]));
  const out: Array<{ group: G; members: R[] }> = [];
  for (const group of groups) {
    const members = uniq(group.memberKeys).flatMap((key) => {
      const ref = free.get(key);
      free.delete(key);
      return ref ?? [];
    });
    if (members.length) out.push({ group, members });
  }
  for (const ref of free.values()) out.push({ group: single(ref), members: [ref] });
  return out;
}

/**
 * The id of a template follows from who and what is in it, so rebuilding the library
 * with the same groups keeps the ids and the diagrams drawn earlier stay linked to it.
 */
function templateId(surveyId: string, kind: Template["kind"], members: string[]): string {
  return createHash("sha256").update(JSON.stringify([surveyId, kind, [...members].sort()])).digest("base64url").slice(0, 12);
}

/**
 * Gives every blocker template its id: it follows from the person and the title of every member.
 * That may be the same for two templates, and two templates with one id cannot both be saved:
 *   - the model gave a blocker twice and left the copies apart: they become one template;
 *   - a person has one title for two conditions: the condition goes into the ids of both templates.
 */
function withOwnIds<T extends { members: BlockerRef[] }>(surveyId: string, groups: T[]): Array<T & { id: string }> {
  const idOf = (members: BlockerRef[], key: (ref: BlockerRef) => string) => templateId(surveyId, "blocker", members.map(key));
  // By id, and under it by the id that also has the conditions in it.
  const alike = new Map<string, Map<string, T>>();
  for (const group of groups) {
    const id = idOf(group.members, ({ person, blocker }) => `${person.id}/${blocker.title}`);
    const fullId = idOf(group.members, ({ person, blocker }) => JSON.stringify([person.id, blocker.title, blocker.condition]));
    const same = alike.get(id) ?? new Map<string, T>();
    const copy = same.get(fullId);
    same.set(fullId, copy ? { ...copy, members: [...copy.members, ...group.members] } : group);
    alike.set(id, same);
  }
  return [...alike].flatMap(([id, same]) => [...same].map(([fullId, group]) => ({ ...group, id: same.size > 1 ? fullId : id })));
}

/**
 * Turns the merged answer into templates. Whatever the model returns, every task and every blocker
 * ends up in exactly one template and every person in exactly one role.
 */
export function buildTemplates(
  bundle: SurveyBundle,
  conditions: Map<string, WorkConditions>,
  merged: Merged,
  refs: { tasks: TaskRef[]; blockers: BlockerRef[] },
): Template[] {
  const surveyId = bundle.id;
  const tasks = assignOnce(merged.taskTemplates, refs.tasks, ({ key, element: e }) => ({
    id: "",
    title: e.title,
    action: e.action,
    object: e.object,
    summary: e.summary,
    automation: e.automation,
    memberKeys: [key],
  })).map((t) => ({ ...t, id: templateId(surveyId, "task", t.members.map((m) => m.task.id)) }));
  const templateOfTask = new Map(tasks.flatMap((t) => t.members.map((m) => [m.task.id, t.id] as const)));

  const people = bundle.persons.filter((p) => refs.tasks.some((r) => r.person.id === p.id));
  const roles = assignOnce(
    merged.roleTemplates.map((r) => ({ ...r, memberKeys: r.personNumbers.map(String) })),
    people.map((person) => ({ key: String(person.ordinal), person })),
    ({ key, person }) => ({
      id: "",
      title: person.position?.trim() || person.pseudonym,
      summary: "",
      divergences: [],
      personNumbers: [person.ordinal],
      memberKeys: [key],
    }),
  ).map((r) => ({ ...r, id: templateId(surveyId, "role", r.members.map((m) => m.person.id)) }));
  const roleOfPerson = new Map(roles.flatMap((r) => r.members.map((m) => [m.person.id, r.id] as const)));
  const rolesOf = (persons: Person[]) => uniq(persons.flatMap((p) => roleOfPerson.get(p.id) ?? []));

  const blockers = withOwnIds(
    surveyId,
    assignOnce(merged.blockerTemplates, refs.blockers, ({ key, blocker }) => ({
      id: "",
      title: blocker.title,
      memberKeys: [key],
    })),
  );

  const taskTemplates = tasks.map(({ id, group, members }): Template => {
    const own = members.map((m) => m.task);
    const data: TaskTemplateData = {
      action: group.action,
      object: group.object,
      summary: group.summary,
      // Inputs, outputs, counterparties and tools are the union over the merged tasks, the most frequent first.
      inputs: mostFrequent(members.map((m) => m.element.inputs.map((x) => x.text)), 5),
      outputs: mostFrequent(members.map((m) => m.element.outputs.map((x) => x.text)), 5),
      counterparties: mostFrequent(members.map((m) => m.element.counterparties.map((x) => x.who)), 5),
      tools: mostFrequent(members.map((m) => m.element.tools), 5),
      automation: group.automation,
      members: members.map((m) => ({ personId: m.person.id, taskId: m.task.id, taskName: m.task.name, share: m.task.share })),
      metrics: weightedMetrics(own),
      avgTimeShare: Math.round(own.reduce((sum, t) => sum + t.share, 0) / own.length),
      roleTemplateIds: rolesOf(members.map((m) => m.person)),
      quotes: uniq(own.flatMap((t) => t.description ?? [])).slice(0, 3).map((q) => shorten(q, 280)),
    };
    return { id, surveyId, kind: "task", title: group.title, data };
  });

  const roleTemplates = roles.map(({ id, group, members }): Template => {
    const personIds = members.map((m) => m.person.id);
    // Which tasks are typical for a role is counted from its people, not taken from the model's answer.
    const load = tasks
      .map((t) => ({ id: t.id, share: t.members.filter((m) => personIds.includes(m.person.id)).reduce((s, m) => s + m.task.share, 0) }))
      .filter((t) => tasks.find((x) => x.id === t.id)!.members.some((m) => personIds.includes(m.person.id)))
      .sort((a, b) => b.share - a.share);
    const data: RoleTemplateData = {
      summary: group.summary,
      personIds,
      taskTemplateIds: load.map((t) => t.id),
      positions: uniq(members.flatMap((m) => m.person.position ?? [])),
      divergences: group.divergences.slice(0, 4),
    };
    return { id, surveyId, kind: "role", title: group.title, data };
  });

  const blockerTemplates = blockers.map(({ id, group, members }): Template => {
    const data: BlockerTemplateData = {
      condition: mostFrequent(members.map((m) => [m.blocker.condition]), 1)[0] ?? "",
      severity: members.map((m) => m.blocker.severity).sort((a, b) => SEVERITY_RANK[b] - SEVERITY_RANK[a])[0]!,
      personIds: uniq(members.map((m) => m.person.id)),
      quotes: uniq(members.map((m) => m.blocker.quote).filter(Boolean)).slice(0, 5),
      taskTemplateIds: uniq(members.flatMap((m) => m.blocker.relatedTaskIds.flatMap((id) => templateOfTask.get(id) ?? []))),
      roleTemplateIds: rolesOf(members.map((m) => m.person)),
    };
    return { id, surveyId, kind: "blocker", title: group.title, data };
  });

  // Cards of people need no model: they come straight from the survey.
  const personTemplates = bundle.persons.map((p): Template => {
    const own = respondentOf(bundle, p.id).tasks;
    const data: PersonTemplateData = {
      personId: p.id,
      position: p.position,
      level: p.level,
      metrics: weightedMetrics(own),
      topTasks: [...own]
        .sort((a, b) => b.share - a.share)
        .slice(0, 4)
        .map((t) => ({ name: t.name, share: t.share, interest: t.interest })),
      energizers: conditions.get(p.id)?.energizers ?? [],
      drainers: conditions.get(p.id)?.drainers ?? [],
    };
    return { id: `person:${p.id}`, surveyId, kind: "person", title: p.pseudonym, data };
  });

  return [...taskTemplates, ...roleTemplates, ...blockerTemplates, ...personTemplates];
}

// ───────────────────────── the whole run ─────────────────────────

/** `personIds`: whom to process now, everyone when empty. `force`: send their answers again. */
export type ExtractOptions = { personIds?: string[]; force?: boolean };

export type ExtractResult = { people: number; tasks: number; roles: number; blockers: number; failures: string[] };

export async function runExtraction(surveyId: string, options: ExtractOptions, job: JobCtx): Promise<ExtractResult> {
  const bundle = await loadSurvey(surveyId);
  const selected = options.personIds?.length
    ? bundle.persons.filter((p) => options.personIds!.includes(p.id))
    : bundle.persons;
  // Results that are already there stay until new ones replace them, so a failed call loses nothing.
  const { elements, conditions } = await loadExtractions(surveyId);
  const needTasks = selected.filter((p) => p.hasTasks && (options.force || !elements.has(p.id)));
  const needConditions = selected.filter((p) => p.hasConditions && (options.force || !conditions.has(p.id)));
  await job.setTotal(needTasks.length + needConditions.length + 1);
  const failures: string[] = [];

  const r1 = await mapLimit(needTasks, env.llm.concurrency, async (person) => {
    elements.set(person.id, await extractTasks(bundle, person));
    await job.tick(`Tasks → process elements: ${person.pseudonym}`);
  });
  // Blockers are tied to tasks, so this step starts after the first one.
  const r2 = await mapLimit(needConditions, env.llm.concurrency, async (person) => {
    conditions.set(person.id, await extractConditions(bundle, person, elements.get(person.id)));
    await job.tick(`Working conditions → blockers: ${person.pseudonym}`);
  });
  r1.forEach((r, i) => !r.ok && failures.push(`${needTasks[i]!.pseudonym}, tasks: ${r.error}`));
  r2.forEach((r, i) => !r.ok && failures.push(`${needConditions[i]!.pseudonym}, conditions: ${r.error}`));

  // The library covers everyone processed so far, not only the people selected this time.
  const included = bundle.persons.filter((p) => elements.get(p.id)?.length);
  if (!included.length) {
    throw new Error(failures[0] ?? "None of the selected people described their tasks");
  }
  await job.progress(needTasks.length + needConditions.length, "Merging into templates");

  const refs = { tasks: [] as TaskRef[], blockers: [] as BlockerRef[] };
  for (const person of included) {
    respondentOf(bundle, person.id).tasks.forEach((task, i) => {
      const element = elements.get(person.id)!.find((e) => e.taskId === task.id);
      if (element) refs.tasks.push({ key: `${person.ordinal}.${i + 1}`, person, task, element });
    });
    conditions.get(person.id)?.blockers.forEach((blocker, i) => {
      refs.blockers.push({ key: `${person.ordinal}.b${i + 1}`, person, blocker });
    });
  }

  const { data: merged } = await runPrompt(
    "merge_templates",
    {
      people: included.map((p) => ({ n: p.ordinal, position: p.position, level: p.level })),
      tasks: refs.tasks.map((r) => ({
        key: r.key,
        title: r.element.title,
        action: r.element.action,
        object: r.element.object,
        summary: shorten(r.element.summary, 180),
        inputs: r.element.inputs.map((x) => x.text),
        outputs: r.element.outputs.map((x) => x.text),
        automation: r.element.automation.level,
        share: r.task.share,
      })),
      blockers: refs.blockers.map((r) => ({ key: r.key, title: r.blocker.title, condition: r.blocker.condition })),
    },
    { about: `Merging ${included.length} people` },
  );

  const templates = buildTemplates({ ...bundle, persons: included }, conditions, merged, refs);
  await replaceTemplates(surveyId, templates);
  await job.tick("Done");

  const count = (kind: Template["kind"]) => templates.filter((t) => t.kind === kind).length;
  return { people: included.length, tasks: count("task"), roles: count("role"), blockers: count("blocker"), failures };
}
