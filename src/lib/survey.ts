import { z } from "zod";

/**
 * The survey file. Every person answers two short questionnaires:
 * what they do (tasks with a share of working time) and what their working conditions are like.
 * Both scales run from 1 to 5.
 */

const rating = z.number().int().min(1).max(5);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable();

const taskSchema = z.object({
  id: text(40),
  name: text(200),
  /** The person's own words. */
  description: optionalText(2000),
  /** Share of working time, %. */
  share: z.number().min(0).max(100),
  difficulty: rating.nullable(),
  interest: rating.nullable(),
});

const conditionSchema = z.object({
  id: text(40),
  name: text(120),
  importance: rating,
  satisfaction: rating,
  /** What is missing, in the person's own words. */
  comment: optionalText(2000),
});

const respondentSchema = z.object({
  id: text(40),
  displayName: text(120),
  position: optionalText(120),
  level: optionalText(60),
  tasks: z.array(taskSchema).max(20),
  conditions: z.array(conditionSchema).max(20),
  bestTask: optionalText(400),
  worstTask: optionalText(400),
});

function duplicates(ids: string[]): string[] {
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

export const surveySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,60}$/, "Survey id: lowercase letters, digits and hyphens"),
    name: text(200),
    organization: optionalText(200),
    respondents: z.array(respondentSchema).min(1).max(200),
  })
  .superRefine((survey, ctx) => {
    for (const id of duplicates(survey.respondents.map((r) => r.id))) {
      ctx.addIssue({ code: "custom", message: `Two respondents share the id "${id}"` });
    }
    for (const r of survey.respondents) {
      for (const id of duplicates(r.tasks.map((t) => t.id))) {
        ctx.addIssue({ code: "custom", message: `Respondent "${r.id}" has two tasks with the id "${id}"` });
      }
      for (const id of duplicates(r.conditions.map((c) => c.id))) {
        ctx.addIssue({ code: "custom", message: `Respondent "${r.id}" has two conditions with the id "${id}"` });
      }
    }
  });

export type Survey = z.infer<typeof surveySchema>;
export type Respondent = Survey["respondents"][number];
export type SurveyTask = Respondent["tasks"][number];
export type SurveyCondition = Respondent["conditions"][number];
