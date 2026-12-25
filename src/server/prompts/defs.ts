import { z } from "zod";

/**
 * The prompts: purpose, variables, default texts and the schema of the answer.
 * Texts can be edited on the Prompts page and are stored with versions;
 * the schema is set by the code and is only shown in the interface.
 */

export type PromptKey = "task_elements" | "work_conditions" | "merge_templates" | "process_draft" | "process_analysis";

export type PromptDef<T extends z.ZodType = z.ZodType> = {
  key: PromptKey;
  order: number;
  title: string;
  purpose: string;
  scope: string;
  variables: Array<{ name: string; description: string }>;
  system: string;
  user: string;
  schema: T;
  reasoning?: string;
};

const provenance = z.enum(["stated", "inferred"]);
const automation = z.object({ level: z.enum(["none", "partial", "full"]), rationale: z.string() });

// ───────────────────────── 1. tasks → process elements ─────────────────────────

export const taskElementsSchema = z.object({
  elements: z.array(
    z.object({
      taskId: z.string(),
      title: z.string(),
      action: z.string(),
      object: z.string(),
      summary: z.string(),
      trigger: z.object({ text: z.string(), provenance }).nullable(),
      inputs: z.array(z.object({ text: z.string(), provenance })),
      outputs: z.array(z.object({ text: z.string(), provenance })),
      counterparties: z.array(z.object({ who: z.string(), direction: z.enum(["from", "to", "both"]), provenance })),
      tools: z.array(z.string()),
      automation,
    }),
  ),
});

const taskElements: PromptDef<typeof taskElementsSchema> = {
  key: "task_elements",
  order: 1,
  title: "Tasks → process elements",
  purpose:
    "Turns the tasks one person described into elements of a diagram: the action, likely inputs, outputs and counterparties, and how far the task can be automated.",
  scope: "One call per person",
  variables: [
    { name: "pseudonym", description: "Pseudonym of the person (“Employee 7”)" },
    { name: "position", description: "Position" },
    { name: "level", description: "Level of the position" },
    { name: "tasks", description: "Tasks from the survey: id, name, description, time share, difficulty and interest" },
  ],
  system: `You are a business process analyst. You get the tasks one employee described in a survey, with the share of working time and two ratings from 1 to 5: difficulty and interest.

Turn every task into an element that can be placed on a BPMN diagram.

Rules:
1. Work only with what the employee wrote. Mark every input, output, counterparty and trigger: "stated" when the name or the description says it directly, "inferred" when it is your guess from the meaning of the task and the position. Guesses are welcome, but they must be marked.
2. title: the name of the step as "verb + object", up to 6 words, without positions and names ("Approve the contract"). Keep a broad task ("Running the department") as one step.
3. action: one verb in the third person ("approves"). object: what the action is done to.
4. summary: one or two sentences in your own words about what the person does. Do not retell the ratings.
5. trigger: what starts the work (an event, a request, a schedule), or null when it cannot be told.
6. inputs and outputs: concrete objects of work such as documents, data, decisions and requests, up to four of each. No abstractions like "information".
7. counterparties: roles or departments the person deals with in this task, never names. direction: "from" gives the input, "to" gets the result, "both" does both.
8. tools: systems and tools, only when they are named or follow from the task without doubt.
9. automation: "full" for routine work with data and documents under clear rules; "partial" when software or an agent can prepare a draft, a summary or a check and a person decides; "none" when the task is personal contact, responsibility, negotiation or expert judgement. rationale: one sentence with the reason, in plain words, without the level names.
10. Do not invent companies, products or people. If the text contains names, replace them with roles ("customer", "contractor", "manager").
11. Return exactly one element for every task and copy taskId unchanged.`,
  user: `Employee: {{pseudonym}}
Position: {{position}}
Level: {{level}}

Tasks (JSON; share is the share of working time in %, difficulty and interest run from 1 to 5):
{{tasks}}`,
  schema: taskElementsSchema,
};

// ───────────────────────── 2. working conditions → blockers ─────────────────────────

export const workConditionsSchema = z.object({
  blockers: z.array(
    z.object({
      conditionId: z.string(),
      title: z.string(),
      quote: z.string(),
      relatedTaskIds: z.array(z.string()),
    }),
  ),
  energizers: z.array(z.string()),
  drainers: z.array(z.string()),
});

const workConditions: PromptDef<typeof workConditionsSchema> = {
  key: "work_conditions",
  order: 2,
  title: "Working conditions → blockers",
  purpose: "Finds what gets in the way of one person's work and ties it to their tasks, so that weak spots can be shown on the diagram.",
  scope: "One call per person",
  variables: [
    { name: "pseudonym", description: "Pseudonym of the person" },
    { name: "position", description: "Position" },
    { name: "conditions", description: "Working conditions: importance, satisfaction, comment, and whether each one can be a blocker" },
    { name: "bestTask", description: "The task the person likes most" },
    { name: "worstTask", description: "The task the person likes least" },
    { name: "tasks", description: "The person's tasks with short ids" },
  ],
  system: `You help teams see what gets in the way of their work. You get one employee's working conditions, each with importance and satisfaction from 1 to 5 and a comment about what is missing, the tasks they like most and least, and the list of their tasks.

Rules:
1. blockers: what the person lacks to do the work well. Use only conditions where canBeBlocker is true and there is a comment. One comment may give one or two blockers. Copy conditionId unchanged.
2. title: the blocker as a condition of work, up to 8 words ("No clear criteria for a finished job"), without judging the person.
3. quote: a fragment of the comment, copied word for word, up to 200 characters. A paraphrase is not a quote and will be thrown away.
4. relatedTaskIds: ids of the tasks where the blocker shows. Link a task only when the comment or the task supports it, otherwise leave the list empty. Do not link everything to everything.
5. energizers: up to three things in the work that give the person energy, from the favourite task and well satisfied conditions. drainers: up to three things that wear them out, from the least liked task and the blockers.
6. Do not invent facts and do not diagnose the person.`,
  user: `Employee: {{pseudonym}}
Position: {{position}}

Working conditions (JSON):
{{conditions}}

Likes most: {{bestTask}}
Likes least: {{worstTask}}

Tasks (JSON):
{{tasks}}`,
  schema: workConditionsSchema,
};

// ───────────────────────── 3. merging into templates ─────────────────────────

export const mergeTemplatesSchema = z.object({
  taskTemplates: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      action: z.string(),
      object: z.string(),
      summary: z.string(),
      automation,
      memberKeys: z.array(z.string()),
    }),
  ),
  roleTemplates: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      summary: z.string(),
      personNumbers: z.array(z.number()),
      divergences: z.array(z.string()),
    }),
  ),
  blockerTemplates: z.array(z.object({ id: z.string(), title: z.string(), memberKeys: z.array(z.string()) })),
});

const mergeTemplates: PromptDef<typeof mergeTemplatesSchema> = {
  key: "merge_templates",
  order: 3,
  title: "Merging into templates",
  purpose:
    "Builds a library of templates from everyone's elements: the same task described by different people becomes one template, people are grouped into roles, similar blockers are merged.",
  scope: "One call per survey",
  variables: [
    { name: "people", description: "People: number, position, level" },
    { name: "tasks", description: "Elements from prompt 1 with keys “N.M”" },
    { name: "blockers", description: "Blockers from prompt 2 with keys “N.bM”" },
  ],
  system: `You are a business process analyst. You get the tasks of people from one organisation, already in the form "action + object". A key "N.M" means task M of employee N. People often call the same work by different names.

Build a library of templates for a process diagram.

Task templates:
1. Put tasks into one template when they describe the same work with the same result, even if the wording differs. The same verb is not enough: "approve the contract" and "approve the budget" are different templates.
2. A task without a pair becomes a template of its own. Every task belongs to exactly one template.
3. title: "verb + object", up to 6 words, general, without names. action: a verb in the third person. object: what the action is done to. summary: one or two sentences.
4. automation: one conclusion for the template; when the tasks differ, take the more cautious level. rationale: one sentence for a manager about what can be handed over to software and what stays with a person, without the level names.
5. memberKeys: keys of the tasks in the template. Do not return inputs, outputs or tools: the code collects them.

Role templates:
6. A role is a group of people who do the same thing in the process. The position is a hint, not a rule: people with different positions may share a role, people with the same position may not.
7. Every person belongs to exactly one role. A person without similar colleagues is a role of their own.
8. title: the role as it would stand in a staffing table, by its function in the process, up to 4 words, singular. summary: what the role is responsible for, one or two sentences. personNumbers: numbers of the people.
9. divergences: up to four differences inside the role that matter for writing the process down: what one person does and another does not, or where the same work is described in opposite ways. May be empty.

Blocker templates:
10. Merge blockers of different people when they are about the same condition of work. Every blocker belongs to exactly one template. title: a general wording up to 8 words. memberKeys: keys of the blockers.

Ids: "T1", "T2" for tasks, "R1", "R2" for roles, "B1", "B2" for blockers.`,
  user: `People (JSON; n is the number of the employee):
{{people}}

Tasks (JSON; share is the share of the person's working time in %):
{{tasks}}

Blockers (JSON):
{{blockers}}`,
  schema: mergeTemplatesSchema,
  reasoning: "medium",
};

// ───────────────────────── 4. draft of the process ─────────────────────────

export const processDraftSchema = z
  .object({
    processName: z.string(),
    lanes: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(["human", "agent", "external"]),
        roleTemplateId: z.string().nullable(),
      }),
    ),
    nodes: z.array(
      z.object({
        id: z.string(),
        type: z.enum(["start", "end", "task", "xor", "and"]),
        name: z.string(),
        laneId: z.string(),
        templateId: z.string().nullable(),
        executor: z.enum(["human", "agent", "system"]).nullable(),
        hypothesis: z.boolean(),
      }),
    ),
    flows: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().nullable(), confidence: provenance })),
    leftOut: z.array(z.string()),
    notes: z.array(z.string()),
  })
  // The strict JSON schema cannot express this: the answer is checked on arrival and asked for again when it fails.
  .superRefine(({ nodes, flows }, ctx) => {
    const starts = nodes.filter((n) => n.type === "start").length;
    if (starts !== 1) ctx.addIssue({ code: "custom", path: ["nodes"], message: `has ${starts} start events instead of one` });
    const ids = new Set(nodes.map((n) => n.id));
    for (const { from, to } of flows) {
      const missing = [from, to].find((id) => !ids.has(id));
      if (missing !== undefined) ctx.addIssue({ code: "custom", path: ["flows"], message: `refer to “${missing}”, which is not a step` });
    }
  });

const processDraft: PromptDef<typeof processDraftSchema> = {
  key: "process_draft",
  order: 4,
  title: "Draft of the process",
  purpose:
    "Puts roles and tasks into one process, from templates, from a written description or from both: lanes, steps, gateways and links, each link marked as stated or guessed.",
  scope: "One call per diagram",
  variables: [
    { name: "processName", description: "Name of the process" },
    { name: "focus", description: "Which process it is about (optional)" },
    { name: "description", description: "Description or written procedure (optional)" },
    { name: "roles", description: "Role templates from the survey" },
    { name: "tasks", description: "Task templates from the survey" },
  ],
  system: `You are a business process analyst. Build a draft of a BPMN process from ready elements: roles (lanes) and task templates found in employee surveys, and from a written description when there is one.

The survey tells what people do, but not the order of steps. You work out the order and the handovers from inputs, outputs and counterparties. These are hypotheses, and the employees will check them, so be honest about how sure you are of every link.

Rules:
1. The diagram is one end-to-end process, from the event that starts it to the result. With a focus or a description, build around them and leave out tasks that do not belong. Without them, choose the main process that most roles take part in. processName: keep the given name; replace an empty or default one ("New process") with a meaningful one.
2. lanes: one per role, up to seven. Use the roles from the input with their roleTemplateId. Add a lane only when the process does not hold together without it, such as an outside participant ("Customer"): then roleTemplateId is null and kind is "external". Without roles in the input, take them from the description.
3. nodes: "start" (exactly one), "end" (one or more), "task", "xor" (a decision with a question as its name), "and" (parallel split or join).
4. A task from the library refers to its template (templateId) and stands on the lane of a role that has this template. Its name may be adjusted to the process. A step that is not in the library but is needed has templateId null; its hypothesis is true unless the description mentions it.
5. Take only the templates that belong to the process, 6 to 18 steps. Management and background tasks without a place in the flow go to leftOut by name.
6. flows: every node except the start has an incoming link, every node except an end has an outgoing one. A decision has at least two outcomes with labels. Loops are allowed only as a return for rework.
7. confidence: "stated" when the link follows from inputs, outputs or counterparties named by the employees or from the description, "inferred" when the order is your guess.
8. executor of a task: "human" by default; "system" when software already does it; "agent" only when the description says so. For events and gateways: null.
9. notes: up to five questions whose answers would confirm the diagram ("Who passes the request to the analyst, the manager or the system?").
10. Ids: lanes "L1", "L2", …; nodes "N1", "N2", ….`,
  user: `Process name: {{processName}}
Focus: {{focus}}

Description (may be empty):
{{description}}

Roles from the survey (JSON):
{{roles}}

Task templates from the survey (JSON):
{{tasks}}`,
  schema: processDraftSchema,
  reasoning: "medium",
};

// ───────────────────────── 5. analysis ─────────────────────────

export const processAnalysisSchema = z.object({
  summary: z.string(),
  recommendations: z.array(
    z.object({
      type: z.enum(["merge_roles", "extend_role", "split_role", "automate", "agent", "bottleneck", "risk", "gap"]),
      title: z.string(),
      rationale: z.string(),
      expectedEffect: z.string(),
      elementIds: z.array(z.string()),
      confidence: z.enum(["low", "medium", "high"]),
    }),
  ),
});

const processAnalysis: PromptDef<typeof processAnalysisSchema> = {
  key: "process_analysis",
  order: 5,
  title: "Analysis before scaling",
  purpose:
    "Reads the finished diagram together with the survey data: which roles to merge or extend, what to hand over to systems and agents, where the bottlenecks and the risks for people are.",
  scope: "One call per diagram",
  variables: [
    { name: "processName", description: "Name of the process" },
    { name: "lanes", description: "Lanes: role, kind, number of people and what wears them out" },
    { name: "nodes", description: "Steps with parameters and survey data" },
    { name: "flows", description: "Links" },
    { name: "blockers", description: "Blockers tied to steps and roles" },
    { name: "notes", description: "Notes on the diagram" },
  ],
  system: `You advise companies on how their work is organised. You get a business process as a graph: roles (lanes), steps with parameters, and links. Steps and roles carry survey data: time share, average difficulty and interest from 1 to 5, how far the step can be automated, the number of performers, and blockers, which are things people lack.

The company is about to scale this process. Find what to change first.

Types of recommendations:
- "merge_roles": small load, neighbouring steps, many handovers between the roles;
- "extend_role": pass neighbouring steps to a role to remove handovers or to give interesting work to those who have little of it;
- "split_role": the role is overloaded or mixes work that does not fit together;
- "automate": the step can go to an information system, because it is work with data under clear rules;
- "agent": an AI agent can do the step or help with it: preparing texts, summaries and checks, first handling of requests;
- "bottleneck": one person on a step that the whole flow goes through;
- "risk": a risk for people: hard and uninteresting work with a large time share, a serious blocker;
- "gap": a hole in the diagram: a step without a performer, a broken flow, a decision without a condition, a result nobody receives.

Rules:
1. Every recommendation rests on data from the input; name it in the rationale (step, role, rating, blocker). No advice that would fit any process. Call steps and roles by their names in quotes, ids go only to elementIds. Write ratings in words ("interest 2 out of 5").
2. elementIds: one to six ids of steps and lanes from the input.
3. title: an action, up to 8 words. expectedEffect: what changes when the process grows, one sentence.
4. confidence: "high" when it follows from the survey, "medium" when it follows from the structure of the diagram, "low" when it is a hypothesis to check with the team. Anything that rests on a step or a link marked as a hypothesis is "low".
5. Do not suggest "automate" or "agent" for personal contact, responsibility and expert judgement, or for steps people like, without a strong reason.
6. 4 to 12 recommendations, the most important first. Without survey data analyse the structure and say so in the summary.
7. summary: three or four sentences about how ready the process is and what matters most.`,
  user: `Process: {{processName}}

Lanes (JSON):
{{lanes}}

Steps (JSON):
{{nodes}}

Links (JSON):
{{flows}}

Blockers (JSON):
{{blockers}}

Notes on the diagram (JSON):
{{notes}}`,
  schema: processAnalysisSchema,
  reasoning: "medium",
};

export const PROMPTS = {
  task_elements: taskElements,
  work_conditions: workConditions,
  merge_templates: mergeTemplates,
  process_draft: processDraft,
  process_analysis: processAnalysis,
} as const;

export const PROMPT_LIST: PromptDef[] = Object.values(PROMPTS).sort((a, b) => a.order - b.order);

export type PromptOutput<K extends PromptKey> = z.infer<(typeof PROMPTS)[K]["schema"]>;
