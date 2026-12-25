import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../env";
import type { JobCtx } from "../jobs";
import { analyzeProcess } from "./analysis";
import { generateDraft } from "./draft";
import { runExtraction } from "./extract";
import { createProcess } from "./processes";
import { addComment, createReview } from "./reviews";
import { importSurvey, loadTemplates, type SurveyBundle } from "./surveys";

/** The bundled sample: a fictional coffee roastery, taken from the survey file to an analysed diagram. */

const SAMPLE_FILE = path.join(process.cwd(), "data", "sample-survey.json");

export async function loadSample(): Promise<SurveyBundle> {
  return importSurvey(JSON.parse(await fs.readFile(SAMPLE_FILE, "utf8")));
}

/** Comments of fictional colleagues. They point at steps of the recorded draft, so they are added only to it. */
const SAMPLE_COMMENTS = [
  {
    elementId: "N2",
    author: "Owen Hartley",
    authorRole: "Sales Coordinator",
    kind: "issue" as const,
    text: "Before I enter anything I check whether the café has unpaid invoices. If it does, the order waits for the accountant.",
  },
  {
    elementId: "N11",
    author: "Tomasz Baran",
    authorRole: "Warehouse Lead",
    kind: "issue" as const,
    text: "I book the courier in the morning, before packing: after noon there are no slots left for the same day.",
  },
  { elementId: "N6", author: "Ines Moreau", authorRole: "Head Roaster", kind: "ok" as const, text: "" },
];

const STEPS = 4;

export async function runDemo(job: JobCtx): Promise<{ processId: string; surveyId: string }> {
  await job.setTotal(STEPS);
  // Steps of the pipeline report their own progress; here only their messages are shown.
  const step = (n: number): JobCtx => ({
    id: job.id,
    setTotal: async () => {},
    progress: (_done, message) => job.progress(n, message),
    tick: (message) => job.progress(n, message),
  });

  await job.progress(0, "Loading the sample survey");
  const sampleId = (JSON.parse(await fs.readFile(SAMPLE_FILE, "utf8")) as { id: string }).id;
  // Templates that are already there are kept: diagrams drawn earlier refer to them.
  if (!(await loadTemplates(sampleId)).length) {
    await loadSample();
    await runExtraction(sampleId, {}, step(1));
  }

  await job.progress(2, "Drafting the process");
  const process = await createProcess({ name: "Wholesale order", surveyId: sampleId });
  await generateDraft(process.id, {});

  if (env.llm.mode === "recorded") {
    const review = await createReview(process.id);
    for (const c of SAMPLE_COMMENTS) await addComment({ ...c, processId: process.id, reviewId: review.id });
  }

  await job.progress(3, "Analysing the process");
  await analyzeProcess(process.id);
  await job.progress(STEPS, "Done");
  return { processId: process.id, surveyId: sampleId };
}
