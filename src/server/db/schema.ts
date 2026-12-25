import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const json = <T>(name: string) => text(name, { mode: "json" }).$type<T>();

/** A diagram: BPMN markup plus what the app knows about it (survey, notes to the draft, analysis). */
export const processes = sqliteTable("process", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  xml: text("xml").notNull(),
  meta: json<Record<string, unknown>>("meta").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** An imported survey: the file as it was loaded, with ids that are unique across surveys. */
export const surveys = sqliteTable("survey", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  organization: text("organization"),
  payload: json<unknown>("payload").notNull(),
  importedAt: text("imported_at").notNull(),
});

/** A respondent. The display name is shown in the app and never sent to the model. */
export const persons = sqliteTable("person", {
  id: text("id").primaryKey(),
  surveyId: text("survey_id").notNull(),
  ordinal: integer("ordinal").notNull(),
  pseudonym: text("pseudonym").notNull(),
  displayName: text("display_name").notNull(),
  position: text("position"),
  level: text("level"),
  hasTasks: integer("has_tasks", { mode: "boolean" }).notNull(),
  hasConditions: integer("has_conditions", { mode: "boolean" }).notNull(),
});

/** What a prompt made of one person's answers. Kept, so that a repeated run asks the model only about new people. */
export const extractions = sqliteTable("extraction", {
  id: text("id").primaryKey(),
  surveyId: text("survey_id").notNull(),
  personId: text("person_id").notNull(),
  kind: text("kind").notNull(), // task_elements | work_conditions
  promptVersion: integer("prompt_version").notNull(),
  result: json<unknown>("result").notNull(),
  createdAt: text("created_at").notNull(),
});

export const templates = sqliteTable("template", {
  id: text("id").primaryKey(),
  surveyId: text("survey_id").notNull(),
  /** Order in the library: the model gets templates in a stable order. */
  position: integer("position").notNull(),
  kind: text("kind").notNull(), // task | role | person | blocker
  title: text("title").notNull(),
  data: json<unknown>("data").notNull(),
  createdAt: text("created_at").notNull(),
});

export const prompts = sqliteTable("prompt", {
  key: text("key").primaryKey(),
  version: integer("version").notNull(),
  system: text("system").notNull(),
  user: text("user").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const promptVersions = sqliteTable("prompt_version", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  version: integer("version").notNull(),
  system: text("system").notNull(),
  user: text("user").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

/** Log of model calls, failed ones included. */
export const llmRuns = sqliteTable("llm_run", {
  id: text("id").primaryKey(),
  promptKey: text("prompt_key").notNull(),
  promptVersion: integer("prompt_version").notNull(),
  model: text("model").notNull(),
  context: text("context"),
  input: text("input").notNull(),
  output: text("output"),
  status: text("status").notNull(), // ok | error
  error: text("error"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  durationMs: integer("duration_ms"),
  createdAt: text("created_at").notNull(),
});

export const reviews = sqliteTable("review", {
  id: text("id").primaryKey(), // also the token of the link
  processId: text("process_id").notNull(),
  title: text("title").notNull(),
  createdAt: text("created_at").notNull(),
  closedAt: text("closed_at"),
});

export const comments = sqliteTable("comment", {
  id: text("id").primaryKey(),
  processId: text("process_id").notNull(),
  reviewId: text("review_id"),
  elementId: text("element_id"),
  author: text("author").notNull(),
  authorRole: text("author_role"),
  kind: text("kind").notNull(), // ok | issue | note
  text: text("text").notNull(),
  resolved: integer("resolved", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const jobs = sqliteTable("job", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull(), // running | done | error
  done: integer("done").notNull(),
  total: integer("total").notNull(),
  message: text("message"),
  error: text("error"),
  result: json<unknown>("result"),
  createdAt: text("created_at").notNull(),
  finishedAt: text("finished_at"),
});
