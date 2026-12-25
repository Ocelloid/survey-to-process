"use client";

import { ArrowUpRight, FileUp, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, useFetch } from "@/lib/api";
import { PageTitle } from "./Shell";
import { peopleCount } from "./templates";
import { Button, Chip, EmptyState, ErrorNote, Spinner, formatDate, plural } from "./ui";

type SurveyItem = {
  id: string;
  name: string;
  organization: string | null;
  importedAt: string;
  persons: number;
  templates: number;
};

const FORMAT = `{
  "id": "team-2027",              // lowercase letters, digits, hyphens
  "name": "What we do all week",
  "organization": null,
  "respondents": [
    {
      "id": "r1",
      "displayName": "Jo Doe",    // stays in the app, the model gets "Employee 1"
      "position": "Accountant",
      "level": "specialist",
      "tasks": [
        { "id": "a", "name": "Issue invoices", "description": "In their own words",
          "share": 40, "difficulty": 2, "interest": 3 }   // ratings from 1 to 5
      ],
      "conditions": [
        { "id": "tools", "name": "Good tools", "importance": 5, "satisfaction": 2,
          "comment": "What is missing, in their own words" }
      ],
      "bestTask": null,
      "worstTask": null
    }
  ]
}`;

export function SurveysPage() {
  const router = useRouter();
  const surveys = useFetch<{ surveys: SurveyItem[] }>("/api/surveys");
  const [busy, setBusy] = useState<"file" | "sample" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load(kind: "file" | "sample", read: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      const { survey } = await api<{ survey: { id: string } }>("/api/surveys", { body: await read() });
      router.push(`/surveys/${survey.id}`);
    } catch (e) {
      setError(e instanceof SyntaxError ? `The file is not valid JSON: ${e.message}` : e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  async function remove(s: SurveyItem) {
    if (!window.confirm(`Delete the survey “${s.name}” with its templates? Diagrams built from it stay.`)) return;
    await api(`/api/surveys/${s.id}`, { method: "DELETE" });
    void surveys.reload();
  }

  return (
    <>
      <PageTitle
        eyebrow="Surveys"
        title="What people say about their work"
        lead="A survey is one JSON file: the tasks each person does with a share of working time, and what their working conditions are like. Names stay in the app: the language model gets “Employee 1”, “Employee 2” and so on. Free-text answers go to it as they are written."
        action={
          <div className="flex gap-2">
            <Button
              onClick={() => load("sample", async () => ({ sample: true }))}
              disabled={busy !== null}
              icon={busy === "sample" ? <Spinner /> : undefined}
            >
              Load the sample
            </Button>
            <Button
              variant="primary"
              onClick={() => fileRef.current?.click()}
              disabled={busy !== null}
              icon={busy === "file" ? <Spinner /> : <FileUp size={15} />}
            >
              Load a file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void load("file", async () => JSON.parse(await file.text()) as unknown);
              }}
            />
          </div>
        }
      />

      {error && (
        <div className="mb-5">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      {surveys.error && <ErrorNote>{surveys.error}</ErrorNote>}
      {surveys.loading && !surveys.data && <Spinner className="text-ink-faint" />}
      {surveys.data?.surveys.length === 0 && (
        <EmptyState title="No surveys yet">Load the sample to look around, or a file with your own answers.</EmptyState>
      )}

      <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface empty:hidden">
        {surveys.data?.surveys.map((s) => (
          <li key={s.id} className="group flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-paper">
            <Link href={`/surveys/${s.id}`} className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium">{s.name}</div>
              <div className="mt-0.5 truncate text-[12.5px] text-ink-faint">
                {s.organization && <>{s.organization} · </>}
                {peopleCount(s.persons)} · loaded {formatDate(s.importedAt)}
              </div>
            </Link>
            <Chip tone={s.templates ? "brand" : "neutral"}>
              {s.templates ? `${s.templates} ${plural(s.templates, "template", "templates")}` : "no templates yet"}
            </Chip>
            <button
              type="button"
              onClick={() => remove(s)}
              title="Delete the survey"
              className="rounded-lg p-2 text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
            >
              <Trash2 size={15} />
            </button>
            <Link href={`/surveys/${s.id}`} className="text-ink-faint group-hover:text-brand" aria-label="Open the survey">
              <ArrowUpRight size={18} />
            </Link>
          </li>
        ))}
      </ul>

      <details className="mt-8 rounded-2xl border border-line bg-surface px-5 py-4">
        <summary className="cursor-pointer text-[13.5px] font-medium">What the file looks like</summary>
        <pre className="scroll-thin mt-3 overflow-x-auto rounded-lg bg-paper p-4 font-mono text-[11.5px] leading-relaxed text-ink-soft">
          {FORMAT}
        </pre>
        <p className="mt-2 text-[12.5px] text-ink-faint">Comments are only for reading: a real file is plain JSON.</p>
      </details>
    </>
  );
}
