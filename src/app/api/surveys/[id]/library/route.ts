import { route } from "@/server/http";
import { loadSurvey, loadTemplates } from "@/server/pipeline/surveys";

/** Library for the editor: templates and people (real names stay inside the app). */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  const bundle = await loadSurvey(id);
  return { survey: { id: bundle.id, name: bundle.name }, persons: bundle.persons, templates: await loadTemplates(id) };
});
