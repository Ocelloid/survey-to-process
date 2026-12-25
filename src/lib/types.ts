/** Types shared by the server and the interface: people, templates and the process diagram. */

// ───────────────────────── people and templates ─────────────────────────

/** A respondent inside the app. Only the pseudonym is ever sent to the model. */
export type Person = {
  id: string;
  surveyId: string;
  /** Number inside the survey: the model refers to people by it. */
  ordinal: number;
  pseudonym: string; // "Employee 7"
  displayName: string;
  position: string | null;
  level: string | null;
  hasTasks: boolean;
  hasConditions: boolean;
};

/** "stated" is said in the survey, "inferred" is the model's guess. */
export type Provenance = "stated" | "inferred";

/** Answer of prompt 1 for one task of one person. */
export type TaskElement = {
  taskId: string;
  title: string;
  action: string;
  object: string;
  summary: string;
  trigger: { text: string; provenance: Provenance } | null;
  inputs: Array<{ text: string; provenance: Provenance }>;
  outputs: Array<{ text: string; provenance: Provenance }>;
  counterparties: Array<{ who: string; direction: "from" | "to" | "both"; provenance: Provenance }>;
  tools: string[];
  automation: Automation;
};

export type Automation = { level: "none" | "partial" | "full"; rationale: string };

export type Severity = "low" | "medium" | "high";

/** Answer of prompt 2 for one person. Severity comes from the ratings, the quote is checked against the survey. */
export type WorkConditions = {
  blockers: Array<{
    title: string;
    condition: string;
    severity: Severity;
    quote: string;
    relatedTaskIds: string[];
  }>;
  energizers: string[];
  drainers: string[];
};

/** Averages on the 1–5 scale, weighted by time share. */
export type Metrics = { difficulty: number; interest: number };

export type TaskTemplateData = {
  action: string;
  object: string;
  summary: string;
  inputs: string[];
  outputs: string[];
  counterparties: string[];
  tools: string[];
  automation: Automation;
  /** Where the template comes from: people and their tasks in the survey. */
  members: Array<{ personId: string; taskId: string; taskName: string; share: number }>;
  metrics: Metrics | null;
  avgTimeShare: number | null;
  roleTemplateIds: string[];
  quotes: string[];
};

export type RoleTemplateData = {
  summary: string;
  personIds: string[];
  taskTemplateIds: string[];
  positions: string[];
  divergences: string[];
};

export type PersonTemplateData = {
  personId: string;
  position: string | null;
  level: string | null;
  metrics: Metrics | null;
  topTasks: Array<{ name: string; share: number; interest: number | null }>;
  energizers: string[];
  drainers: string[];
};

export type BlockerTemplateData = {
  condition: string;
  severity: Severity;
  personIds: string[];
  quotes: string[];
  taskTemplateIds: string[];
  roleTemplateIds: string[];
};

export type Template =
  | { id: string; surveyId: string; kind: "task"; title: string; data: TaskTemplateData }
  | { id: string; surveyId: string; kind: "role"; title: string; data: RoleTemplateData }
  | { id: string; surveyId: string; kind: "person"; title: string; data: PersonTemplateData }
  | { id: string; surveyId: string; kind: "blocker"; title: string; data: BlockerTemplateData };

// ───────────────────────── process diagram ─────────────────────────

export type ExecutorType = "human" | "agent" | "system";

export type StepProps = {
  executorType?: ExecutorType;
  action?: string;
  inputs?: string;
  outputs?: string;
  tools?: string;
  frequency?: string;
  timeShare?: number;
  automation?: Automation["level"];
  automationNote?: string;
  metrics?: Metrics;
  templateId?: string;
  sources?: Array<{ personId: string; taskId: string }>;
  hypothesis?: boolean;
  notes?: string;
};

export type PNodeType = "start" | "end" | "task" | "xor" | "and" | "or" | "event" | "subprocess";

export type PGraph = {
  name: string;
  lanes: Array<{
    id: string;
    name: string;
    roleKind: "human" | "agent" | "external";
    assignees: string[];
    headcount: number | null;
    templateId: string | null;
  }>;
  nodes: Array<{
    id: string;
    type: PNodeType;
    bpmnType: string;
    name: string;
    laneId: string | null;
    props: StepProps;
  }>;
  flows: Array<{ id: string; from: string; to: string; name: string | null; hypothesis: boolean }>;
  annotations: Array<{ id: string; text: string; kind: string | null; targets: string[] }>;
};

export type Recommendation = {
  id: string;
  type: "merge_roles" | "extend_role" | "split_role" | "automate" | "agent" | "bottleneck" | "risk" | "gap";
  title: string;
  rationale: string;
  expectedEffect: string;
  elementIds: string[];
  confidence: "low" | "medium" | "high";
};

export type Analysis = {
  summary: string;
  recommendations: Recommendation[];
  createdAt: string;
};

export type ProcessMeta = {
  surveyId?: string | null;
  analysis?: Analysis | null;
  /** What the model left out of the draft and what it wants the team to confirm. */
  draft?: { notes: string[]; leftOut: string[]; createdAt: string } | null;
};

export type CommentKind = "ok" | "issue" | "note";

export type ReviewComment = {
  id: string;
  processId: string;
  reviewId: string | null;
  elementId: string | null;
  author: string;
  authorRole: string | null;
  kind: CommentKind;
  text: string;
  resolved: boolean;
  createdAt: string;
};

export type JobState = {
  id: string;
  kind: string;
  status: "running" | "done" | "error";
  title: string;
  done: number;
  total: number;
  message: string | null;
  error: string | null;
  result: unknown;
  createdAt: string;
  finishedAt: string | null;
};
