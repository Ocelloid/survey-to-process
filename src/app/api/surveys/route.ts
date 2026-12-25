import { readJson, route } from "@/server/http";
import { loadSample } from "@/server/pipeline/demo";
import { importSurvey, listSurveys } from "@/server/pipeline/surveys";

export const GET = route(async () => ({ surveys: await listSurveys() }));

/** Loads a survey file, or the bundled sample when the body is `{ "sample": true }`. */
export const POST = route(async (req) => {
  const body = await readJson<{ sample?: boolean } | null>(req);
  const bundle = body?.sample === true ? await loadSample() : await importSurvey(body);
  return { survey: { id: bundle.id, name: bundle.name, persons: bundle.persons.length } };
});
