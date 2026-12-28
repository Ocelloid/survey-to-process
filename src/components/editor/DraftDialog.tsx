"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, useJob } from "@/lib/api";
import { KeylessNote } from "../Shell";
import { peopleCount, type RoleT } from "../templates";
import { Button, ErrorNote, Field, Input, JobProgress, Modal, Spinner, Textarea, plural } from "../ui";
import type { EditorApi } from "./Editor";

type DraftResult = { name: string; steps: number; lanes: number; hypotheses: number; flows: number; notes: string[]; leftOut: string[] };

/**
 * A draft of the diagram by the model: from survey templates, from a description, or from both.
 * The result replaces the current diagram.
 */
export function DraftDialog({ api: ed, onClose }: { api: EditorApi; onClose: () => void }) {
  const roles = useMemo(
    () => (ed.library?.templates ?? []).filter((t): t is RoleT => t.kind === "role"),
    [ed.library],
  );
  const [focus, setFocus] = useState("");
  const [description, setDescription] = useState(ed.process.description ?? "");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(roles.map((r) => r.id)));
  // The library may load after the dialog has opened; then all roles get selected.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setPicked(new Set(roles.map((r) => r.id)));
  }, [roles]);
  const choose = (next: Set<string>) => {
    touched.current = true;
    setPicked(next);
  };
  const [result, setResult] = useState<DraftResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const job = useJob();

  const existingSteps = ed.studio.stats().steps;
  const hasMaterial = picked.size > 0 || description.trim().length > 20;

  async function run() {
    await ed.flush();
    const state = await job.run(() =>
      api<{ jobId: string }>(`/api/processes/${ed.process.id}/draft`, {
        // Always the list, an empty one too: left out, it would mean every role of the survey.
        body: { focus, description, roleTemplateIds: [...picked] },
      }),
    );
    if (state.status === "done") {
      try {
        await ed.reloadProcess(true);
        setResult(state.result as DraftResult);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    }
  }

  if (result) {
    return (
      <Modal
        eyebrow="The draft is ready"
        title={result.name}
        onClose={onClose}
        footer={
          <>
            <Button onClick={() => (onClose(), ed.setMode("review"))}>Review it with colleagues</Button>
            <Button variant="primary" onClick={onClose}>
              Open the diagram
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-3 font-mono">
          <Stat value={result.lanes} label={plural(result.lanes, "role", "roles")} />
          <Stat value={result.steps} label={plural(result.steps, "step", "steps")} />
          <Stat value={result.hypotheses} label={`of ${result.flows} links are hypotheses`} warn />
        </div>
        <p className="mt-4 text-[13.5px] leading-relaxed text-ink-soft">
          Surveys tell what people do, but not in which order. Hypothetical links are dashed: the model worked out the order of steps
          from their meaning, and the people who do the work need to confirm it.
        </p>
        {result.notes.length > 0 && (
          <>
            <div className="eyebrow mt-5 mb-2">What to ask the team</div>
            <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-snug">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </>
        )}
        {result.leftOut.length > 0 && (
          <p className="mt-4 text-[12.5px] leading-snug text-ink-faint">
            Left out as background work: {result.leftOut.join("; ")}. These tasks stay in the library on the left.
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      eyebrow="Draft by the model"
      title="Build a diagram"
      onClose={job.running ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={job.running}>
            Cancel
          </Button>
          <Button variant="primary" onClick={run} disabled={job.running || !hasMaterial} icon={job.running ? <Spinner /> : <Sparkles size={15} />}>
            {existingSteps > 0 ? "Build again" : "Build a draft"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {roles.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-baseline justify-between">
              <span className="text-[12px] font-medium text-ink-soft">Roles from “{ed.library?.survey.name}”</span>
              <button
                type="button"
                className="text-[12px] text-brand hover:underline"
                onClick={() => choose(picked.size === roles.length ? new Set() : new Set(roles.map((r) => r.id)))}
              >
                {picked.size === roles.length ? "clear all" : "select all"}
              </button>
            </div>
            <div className="scroll-thin max-h-[190px] space-y-1 overflow-y-auto rounded-lg border border-line p-1.5">
              {roles.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] hover:bg-paper">
                  <input
                    type="checkbox"
                    checked={picked.has(r.id)}
                    onChange={() => {
                      const next = new Set(picked);
                      if (next.has(r.id)) next.delete(r.id);
                      else next.add(r.id);
                      choose(next);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-faint">
                    {peopleCount(r.data.personIds.length)} · {r.data.taskTemplateIds.length}{" "}
                    {plural(r.data.taskTemplateIds.length, "task", "tasks")}
                  </span>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-lg bg-paper px-3 py-2.5 text-[12.5px] leading-snug text-ink-soft">
            There are no survey templates, so the draft will use only the description below.
          </p>
        )}

        <Field label="Which process is this about" hint="Optional. Without a focus the model picks the main process that most roles take part in.">
          <Input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="For example: from a customer's request to a closed deal" />
        </Field>

        <Field
          label="Description or written procedure"
          hint={roles.length ? "Optional. If you have a written procedure, the order of steps comes from it and not from guesses." : "Describe the process in words: who does what and in which order."}
        >
          <Textarea rows={6} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="The manager receives a request, checks…" />
        </Field>

        {existingSteps > 0 && !job.running && (
          <ErrorNote>
            The diagram already has {existingSteps} {plural(existingSteps, "step", "steps")}. The draft replaces the whole diagram and
            clears the previous analysis. Comments from colleagues stay but may lose their link to steps.
          </ErrorNote>
        )}
        <KeylessNote>Only the sample can be drafted, with every role selected and both fields empty.</KeylessNote>
        <JobProgress job={job.job} running={job.running} />
        {loadError && <ErrorNote>The draft is built but did not open: {loadError}. Refresh the page: the diagram is saved.</ErrorNote>}
      </div>
    </Modal>
  );
}

function Stat({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-paper px-3 py-3">
      <div className={`text-[26px] leading-none font-semibold tabular-nums ${warn && value > 0 ? "text-warn" : "text-ink"}`}>{value}</div>
      <div className="mt-1.5 font-sans text-[11.5px] leading-tight text-ink-faint">{label}</div>
    </div>
  );
}
