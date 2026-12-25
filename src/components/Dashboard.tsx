"use client";

import { ArrowUpRight, FileUp, Play, Plus, Trash2, Users, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, useFetch, useJob } from "@/lib/api";
import type { ProcessMeta } from "@/lib/types";
import { PageTitle } from "./Shell";
import { peopleCount } from "./templates";
import { Button, EmptyState, ErrorNote, Field, Input, JobProgress, Modal, Select, Spinner, formatDate } from "./ui";

type ProcessItem = { id: string; name: string; description: string | null; meta: ProcessMeta; updatedAt: string };
type SurveyItem = { id: string; name: string; persons: number; templates: number };

type CreateMode = "formalize" | "design" | null;

export function Dashboard() {
  const router = useRouter();
  const processes = useFetch<{ processes: ProcessItem[] }>("/api/processes");
  const surveys = useFetch<{ surveys: SurveyItem[] }>("/api/surveys");
  const [mode, setMode] = useState<CreateMode>(null);

  const surveyName = (id?: string | null) => surveys.data?.surveys.find((s) => s.id === id)?.name ?? null;

  async function remove(p: ProcessItem) {
    if (!window.confirm(`Delete the diagram “${p.name}” together with its comments?`)) return;
    await api(`/api/processes/${p.id}`, { method: "DELETE" });
    void processes.reload();
  }

  return (
    <>
      <PageTitle
        eyebrow="Process diagrams"
        title="Where do we start?"
        lead="Grow a diagram from surveys when the process already runs and nobody has written it down, or draw it first and then check it with the people who will do the work."
      />

      <SampleStrip />

      <div className="rise mb-14 grid gap-5 md:grid-cols-2" style={{ animationDelay: "120ms" }}>
        <StartCard
          icon={<Users size={20} />}
          eyebrow="The process already runs"
          title="Write it down and scale it"
          text="Load a survey: the tasks people describe become templates, and the templates become a diagram. The analysis shows which roles to merge and what to hand over to agents."
          cta="Build from surveys"
          onClick={() => setMode("formalize")}
        />
        <StartCard
          icon={<Workflow size={20} />}
          eyebrow="There is no process yet"
          title="Design it first"
          text="Draw the diagram, describe it in words or upload a BPMN file. Then send a link to colleagues and let them check it step by step."
          cta="Start with a diagram"
          onClick={() => setMode("design")}
        />
      </div>

      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="font-display text-[16px] font-medium">My diagrams</h2>
        {processes.data && <span className="eyebrow">{processes.data.processes.length} total</span>}
      </div>

      {processes.error && <ErrorNote>{processes.error}</ErrorNote>}
      {processes.loading && !processes.data && <Spinner className="text-ink-faint" />}
      {processes.data && processes.data.processes.length === 0 && (
        <EmptyState title="No diagrams yet">Choose one of the ways above and the diagram will appear here.</EmptyState>
      )}

      <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface empty:hidden">
        {processes.data?.processes.map((p) => (
          <li key={p.id} className="group flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-paper">
            <Link href={`/p/${p.id}`} className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium">{p.name}</div>
              <div className="mt-0.5 truncate text-[12.5px] text-ink-faint">
                changed {formatDate(p.updatedAt)}
                {surveyName(p.meta.surveyId) && <> · survey: {surveyName(p.meta.surveyId)}</>}
                {p.meta.analysis && <> · analysed</>}
              </div>
            </Link>
            <button
              type="button"
              onClick={() => remove(p)}
              title="Delete the diagram"
              className="rounded-lg p-2 text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-bad focus-visible:opacity-100"
            >
              <Trash2 size={15} />
            </button>
            <Link href={`/p/${p.id}`} className="text-ink-faint group-hover:text-brand" aria-label="Open the diagram">
              <ArrowUpRight size={18} />
            </Link>
          </li>
        ))}
      </ul>

      {mode && (
        <CreateDialog
          mode={mode}
          surveys={surveys.data?.surveys ?? []}
          onClose={() => setMode(null)}
          onCreated={(id, openDraft) => router.push(`/p/${id}${openDraft ? "?draft=1" : ""}`)}
        />
      )}
    </>
  );
}

/** The quickest way to see the whole path: one click from a survey file to an analysed diagram. */
function SampleStrip() {
  const router = useRouter();
  const job = useJob();

  async function open() {
    const state = await job.run(() => api<{ jobId: string }>("/api/demo", { method: "POST" }));
    if (state.status === "done") router.push(`/p/${(state.result as { processId: string }).processId}`);
  }

  return (
    <div
      className="rise mb-5 rounded-2xl border border-brand-line bg-brand-soft px-6 py-5 text-brand-deep"
      style={{ animationDelay: "60ms" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="max-w-[68ch]">
          <div className="font-display text-[16px] font-medium">See it on a sample first</div>
          <p className="mt-1 text-[13.5px] leading-relaxed">
            A fictional coffee roastery: five people describe what they do all week. The app turns their answers into templates, drafts
            the process, collects remarks from colleagues and suggests what to change first.
          </p>
        </div>
        <Button variant="primary" onClick={open} disabled={job.running} icon={job.running ? <Spinner /> : <Play size={14} />}>
          Open the sample
        </Button>
      </div>
      {(job.running || job.job?.status === "error") && (
        <div className="mt-4">
          <JobProgress job={job.job} running={job.running} />
        </div>
      )}
    </div>
  );
}

function StartCard(props: { icon: React.ReactNode; eyebrow: string; title: string; text: string; cta: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="group flex flex-col rounded-2xl border border-line bg-surface p-6 text-left shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand"
    >
      <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">{props.icon}</div>
      <div className="eyebrow mb-1.5">{props.eyebrow}</div>
      <div className="font-display text-[18px] leading-snug font-medium">{props.title}</div>
      <p className="mt-2.5 flex-1 text-[13.5px] leading-relaxed text-ink-soft">{props.text}</p>
      <span className="mt-5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand">
        {props.cta}
        <ArrowUpRight size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </button>
  );
}

function CreateDialog({
  mode,
  surveys,
  onClose,
  onCreated,
}: {
  mode: Exclude<CreateMode, null>;
  surveys: SurveyItem[];
  onClose: () => void;
  onCreated: (id: string, openDraft: boolean) => void;
}) {
  const withTemplates = surveys.filter((s) => s.templates > 0);
  const [name, setName] = useState("");
  const [surveyId, setSurveyId] = useState<string>(
    mode === "formalize" ? (withTemplates[0]?.id ?? surveys[0]?.id ?? "") : "",
  );
  const [file, setFile] = useState<{ name: string; xml: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const formalizeBlocked = mode === "formalize" && surveys.length === 0;

  async function create(openDraft: boolean) {
    setBusy(true);
    setError(null);
    try {
      const { process } = await api<{ process: { id: string } }>("/api/processes", {
        body: {
          name: name.trim() || (file ? file.name.replace(/\.(bpmn|xml)$/i, "") : "New process"),
          surveyId: surveyId || null,
          xml: file?.xml,
        },
      });
      onCreated(process.id, openDraft && !file);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      eyebrow={mode === "formalize" ? "The process already runs" : "There is no process yet"}
      title={mode === "formalize" ? "Diagram from surveys" : "New diagram"}
      onClose={onClose}
      footer={
        formalizeBlocked ? (
          <Link href="/surveys">
            <Button variant="primary">Go to surveys</Button>
          </Link>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            {mode === "design" && (
              <Button onClick={() => create(false)} disabled={busy} icon={<Plus size={15} />}>
                {file ? "Upload the file" : "Empty diagram"}
              </Button>
            )}
            {!file && (
              <Button variant="primary" onClick={() => create(true)} disabled={busy} icon={busy ? <Spinner /> : undefined}>
                {mode === "formalize" ? "Create and draft it" : "Create and describe it in words"}
              </Button>
            )}
          </>
        )
      }
    >
      {formalizeBlocked ? (
        <p className="text-[14px] leading-relaxed text-ink-soft">
          Load a survey first and build templates from it. This is done in “Surveys”.
        </p>
      ) : (
        <div className="space-y-4">
          <Field label="Process name" hint="You can leave it empty: the draft will suggest one.">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: wholesale order" />
          </Field>
          <Field
            label="Survey"
            hint={
              mode === "formalize"
                ? "Task templates, role templates and people come from it."
                : "Optional. Needed to put people and task templates on the diagram."
            }
          >
            <Select
              value={surveyId}
              onChange={setSurveyId}
              options={[
                ...(mode === "design" ? [{ value: "", label: "No survey" }] : []),
                ...surveys.map((s) => ({
                  value: s.id,
                  label: `${s.name}: ${peopleCount(s.persons)}${s.templates ? "" : ", no templates yet"}`,
                })),
              ]}
            />
          </Field>
          {mode === "design" && (
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".bpmn,.xml"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setFile({ name: f.name, xml: await f.text() });
                }}
              />
              <Button size="sm" variant="ghost" icon={<FileUp size={14} />} onClick={() => fileRef.current?.click()}>
                {file ? `File: ${file.name}` : "Upload a file in BPMN"}
              </Button>
            </div>
          )}
          {mode === "formalize" && surveyId && !surveys.find((s) => s.id === surveyId)?.templates && (
            <ErrorNote>
              This survey has no templates yet. Open it in “Surveys” and process the answers, otherwise
              there is nothing to build the draft from.
            </ErrorNote>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>
      )}
    </Modal>
  );
}
