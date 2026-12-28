import { isDeepStrictEqual } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { surveySchema, type Respondent, type Survey } from "@/lib/survey";
import type { Person, TaskElement, Template, WorkConditions } from "@/lib/types";
import { getDb, nowIso, schema } from "../db";
import { notFound } from "../errors";

/** A loaded survey together with the people in it. */
export type SurveyBundle = {
  id: string;
  name: string;
  organization: string | null;
  importedAt: string;
  payload: Survey;
  persons: Person[];
};

/** Ids in a survey file are only unique inside it; in the database they carry the survey and the person. */
function withGlobalIds(survey: Survey): Survey {
  return {
    ...survey,
    respondents: survey.respondents.map((r) => {
      const id = `${survey.id}/${r.id}`;
      return { ...r, id, tasks: r.tasks.map((t) => ({ ...t, id: `${id}/${t.id}` })) };
    }),
  };
}

/**
 * Loads a survey file. Everyone gets a pseudonym, and only pseudonyms are sent to the model.
 * A new version of a survey keeps the numbers people already have; the same file again changes nothing.
 */
export async function importSurvey(input: unknown): Promise<SurveyBundle> {
  const payload = withGlobalIds(surveySchema.parse(input));
  const db = await getDb();
  const surveyId = payload.id;
  const stored = await db.query.surveys.findFirst({ where: eq(schema.surveys.id, surveyId) });
  if (stored && isDeepStrictEqual(stored.payload, payload)) return loadSurvey(surveyId);

  const existing = await db.query.persons.findMany({ where: eq(schema.persons.surveyId, surveyId) });
  const ordinalOf = new Map(existing.map((p) => [p.id, p.ordinal]));
  let nextOrdinal = Math.max(0, ...existing.map((p) => p.ordinal)) + 1;
  // Numbers follow positions, not the order of the file, so that they say nothing about who is who.
  const sorted = [...payload.respondents].sort(
    (a, b) => (a.position ?? "").localeCompare(b.position ?? "", "en") || a.id.localeCompare(b.id, "en"),
  );

  const row = { id: surveyId, name: payload.name, organization: payload.organization, payload, importedAt: nowIso() };
  await db.insert(schema.surveys).values(row).onConflictDoUpdate({ target: schema.surveys.id, set: row });

  // The answers have changed, so what was built from the old ones is no longer valid.
  await db.delete(schema.extractions).where(eq(schema.extractions.surveyId, surveyId));
  await db.delete(schema.templates).where(eq(schema.templates.surveyId, surveyId));
  await db.delete(schema.persons).where(eq(schema.persons.surveyId, surveyId));
  for (const r of sorted) {
    const ordinal = ordinalOf.get(r.id) ?? nextOrdinal++;
    await db.insert(schema.persons).values({
      id: r.id,
      surveyId,
      ordinal,
      pseudonym: `Employee ${ordinal}`,
      displayName: r.displayName,
      position: r.position,
      level: r.level,
      hasTasks: r.tasks.length > 0,
      hasConditions: r.conditions.length > 0,
    });
  }
  return loadSurvey(surveyId);
}

export async function loadSurvey(surveyId: string): Promise<SurveyBundle> {
  const db = await getDb();
  const row = await db.query.surveys.findFirst({ where: eq(schema.surveys.id, surveyId) });
  if (!row) throw notFound("Survey not found");
  const persons = await db.query.persons.findMany({
    where: eq(schema.persons.surveyId, surveyId),
    orderBy: asc(schema.persons.ordinal),
  });
  return { ...row, payload: row.payload as Survey, persons };
}

export async function listSurveys() {
  const db = await getDb();
  const rows = await db.query.surveys.findMany({ columns: { payload: false } });
  const persons = await db.query.persons.findMany();
  const templates = await db.query.templates.findMany({ columns: { data: false } });
  return rows
    .map((s) => ({
      ...s,
      persons: persons.filter((p) => p.surveyId === s.id).length,
      templates: templates.filter((t) => t.surveyId === s.id && t.kind !== "person").length,
    }))
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}

export async function deleteSurvey(surveyId: string) {
  const db = await getDb();
  await db.delete(schema.templates).where(eq(schema.templates.surveyId, surveyId));
  await db.delete(schema.extractions).where(eq(schema.extractions.surveyId, surveyId));
  await db.delete(schema.persons).where(eq(schema.persons.surveyId, surveyId));
  await db.delete(schema.surveys).where(eq(schema.surveys.id, surveyId));
}

export function respondentOf(bundle: SurveyBundle, personId: string): Respondent {
  const respondent = bundle.payload.respondents.find((r) => r.id === personId);
  if (!respondent) throw notFound("Person not found in the survey");
  return respondent;
}

// ───────────────────────── processed answers ─────────────────────────

export type ExtractionKind = "task_elements" | "work_conditions";

export async function loadExtractions(surveyId: string) {
  const db = await getDb();
  const rows = await db.query.extractions.findMany({ where: eq(schema.extractions.surveyId, surveyId) });
  const elements = new Map<string, TaskElement[]>();
  const conditions = new Map<string, WorkConditions>();
  for (const r of rows) {
    if (r.kind === "task_elements") elements.set(r.personId, r.result as TaskElement[]);
    if (r.kind === "work_conditions") conditions.set(r.personId, r.result as WorkConditions);
  }
  return { elements, conditions };
}

export async function saveExtraction(
  surveyId: string,
  personId: string,
  kind: ExtractionKind,
  promptVersion: number,
  result: TaskElement[] | WorkConditions,
) {
  const db = await getDb();
  await db
    .delete(schema.extractions)
    .where(and(eq(schema.extractions.personId, personId), eq(schema.extractions.kind, kind)));
  await db
    .insert(schema.extractions)
    .values({ id: `${personId}:${kind}`, surveyId, personId, kind, promptVersion, result, createdAt: nowIso() });
}

export async function loadTemplates(surveyId: string): Promise<Template[]> {
  const db = await getDb();
  const rows = await db.query.templates.findMany({
    where: eq(schema.templates.surveyId, surveyId),
    orderBy: asc(schema.templates.position),
  });
  return rows.map((r) => ({ id: r.id, surveyId: r.surveyId, kind: r.kind, title: r.title, data: r.data }) as Template);
}

/** Puts a new library in place of the old one. When any template cannot be saved, the old library stays as it was. */
export async function replaceTemplates(surveyId: string, templates: Template[]) {
  const db = await getDb();
  const createdAt = nowIso();
  // A batch is one transaction.
  await db.batch([
    db.delete(schema.templates).where(eq(schema.templates.surveyId, surveyId)),
    ...templates.map((t, position) =>
      db.insert(schema.templates).values({ id: t.id, surveyId, position, kind: t.kind, title: t.title, data: t.data, createdAt }),
    ),
  ]);
}
