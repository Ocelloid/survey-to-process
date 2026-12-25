# Survey to Process

People can easily tell you what they do all week. Few can draw the process they are part of. This app starts from what they
can tell: employee surveys go in, a BPMN diagram comes out with every guess marked as a guess, and the people who do the work
correct it by link.

![A process drafted from five surveys, with recommendations on the left](docs/editor.png)

## Try it

You need Node 22.9 or newer and pnpm.

```sh
pnpm install
pnpm dev
```

Open http://127.0.0.1:3200 and press **Open the sample**. No API key is needed: without one the app replays answers recorded
for a fictional coffee roastery with five employees.

To use your own surveys, copy `.env.example` to `.env.local`, set `OPENAI_API_KEY` and restart the app. The Surveys page shows
the file format, and [data/sample-survey.json](data/sample-survey.json) is a complete example.

## How it works

| Step | Done by | Result |
|---|---|---|
| Tasks → process elements | model, one call per person | action, inputs, outputs, counterparties, how far the task can be automated |
| Working conditions → blockers | model, one call per person | what gets in the way, tied to the person's tasks |
| Merging into templates | model, one call per survey | a library of tasks, roles and blockers shared by several people |
| Draft | model, one call per diagram | lanes, steps and links; guessed links are dashed |
| Review by link | colleagues, no account needed | “correct” or “something is wrong”, with a comment, for every step |
| Analysis | model, one call per diagram | what to hand over, merge or fix first; every point leads to steps on the diagram |

![A colleague checks the diagram step by step](docs/review.png)

The prompts are open on the Prompts page. An edit becomes a new version, and every call is logged with its input and answer. Saving an
edit takes an API key, because recorded answers fit only the default prompts.

## What is not left to the model

- **Numbers.** Averages, time shares and the severity of a blocker are computed from the ratings by code.
- **Completeness.** Every task lands in exactly one template and every person in exactly one role, even when the model forgets,
  repeats or invents something. When a call about a person fails, the result says so, and the person can be processed again.
- **Quotes.** A quote that is not in the person's own comment is dropped.
- **Certainty.** The model has to say which links follow from the surveys and which are its guesses. Guesses are dashed on the
  diagram until the author clears the mark.
- **Layout.** The model returns a graph. Code turns it into BPMN 2.0 and places every step on the lane of its role.
- **Names.** The model gets “Employee 3” instead of a name. Answers in free text are sent as they are written, so a name
  inside an answer does reach the model.

Answers are requested with a strict JSON schema and checked against it again on arrival. An answer that does not fit is asked for
again, three attempts in total. So is a draft without a start or with a link to a step that does not exist.

## Code

| Where | What |
|---|---|
| `src/lib/survey.ts` | the survey file |
| `src/server/pipeline` | surveys → templates → draft → analysis, and the review by link |
| `src/server/prompts/defs.ts` | the five prompts with the schemas of their answers |
| `src/server/llm` | the model call, retries, the log and recorded answers |
| `src/lib/bpmn` | process graph → BPMN with coordinates, and back |
| `src/components` | the interface; the diagram editor is [bpmn-js](https://github.com/bpmn-io/bpmn-js) |

Next.js 15, React 19, Drizzle with SQLite, Zod, Tailwind CSS 4.

`pnpm check` runs the type check, the tests and the build. The tests take the sample through the whole pipeline on recorded
answers, then do it again with broken ones. A recorded answer belongs to an exact prompt and input; only the name of the diagram may
differ. After editing the sample or a prompt in the code, run `pnpm record` to ask the model again, or `pnpm record --rehash` to keep
the present answers.

## Limits

- There is no sign-in, so the app listens on 127.0.0.1 only. `pnpm dev --hostname 0.0.0.0` opens it to your network: colleagues
  can use review links, and anyone there can open everything else too. Do not put it on the internet as it is.
- It is a prototype for one team: one SQLite file, and jobs run inside the server process, so a restart interrupts them.
- It speaks the OpenAI Chat Completions API with strict JSON schemas. `OPENAI_BASE_URL` points it at another service that does the
  same.
- The editor needs a wide screen.

## Where it comes from

This is a smaller, open version of a prototype I made in December 2026 for a product I work on. The product's name, its data and its
survey method are not here: the scales are plain ones, the prompts were adapted to them, and the sample was written for this
repository. The roastery does not exist. Coding agents wrote the code under my direction. The recorded answers were composed with
Claude for the sample: they show how the app works and say nothing about how well a model does this job.

## License

[MIT](LICENSE). bpmn-js has its own license, which requires the bpmn.io mark on diagrams to stay visible.
