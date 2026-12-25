import { route } from "@/server/http";
import { deleteSurvey, loadExtractions, loadSurvey, loadTemplates, respondentOf } from "@/server/pipeline/surveys";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => {
  const bundle = await loadSurvey(id);
  const { elements, conditions } = await loadExtractions(id);
  return {
    survey: { id: bundle.id, name: bundle.name, organization: bundle.organization, importedAt: bundle.importedAt },
    persons: bundle.persons.map((p) => {
      const answers = respondentOf(bundle, p.id);
      return {
        ...p,
        tasks: answers.tasks.length,
        conditions: answers.conditions.length,
        processed: { tasks: elements.has(p.id), conditions: conditions.has(p.id) },
      };
    }),
    templates: await loadTemplates(id),
  };
});

export const DELETE = route<P>(async (_req, { id }) => {
  await deleteSurvey(id);
  return { ok: true };
});
