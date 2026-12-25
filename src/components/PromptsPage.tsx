"use client";

import clsx from "clsx";
import { RotateCcw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { api, useFetch } from "@/lib/api";
import { KeylessNote, PageTitle } from "./Shell";
import { Button, Chip, ErrorNote, Field, Input, Modal, Spinner, Textarea, formatDate } from "./ui";

type PromptItem = {
  key: string;
  order: number;
  title: string;
  purpose: string;
  scope: string;
  variables: Array<{ name: string; description: string }>;
  version: number;
  updatedAt: string;
  system: string;
  user: string;
  isDefault: boolean;
  schema: unknown;
};

type Version = { id: string; version: number; system: string; user: string; note: string | null; createdAt: string };
type Run = {
  id: string;
  promptVersion: number;
  model: string;
  context: string | null;
  status: string;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  createdAt: string;
};

/**
 * Prompts are working material: they are edited here, and every model call
 * stays in the log with its input and answer, so you can see what an edit changed.
 */
export function PromptsPage() {
  const list = useFetch<{ prompts: PromptItem[]; mode: "live" | "recorded"; model: string }>("/api/prompts");
  const [key, setKey] = useState<string | null>(null);
  const current = list.data?.prompts.find((p) => p.key === key) ?? list.data?.prompts[0] ?? null;

  return (
    <>
      <PageTitle
        eyebrow="Prompts"
        title="How surveys become a diagram"
        lead="Five prompts: three turn surveys into templates, one drafts the diagram, one analyses the finished diagram. Every answer is checked against a strict schema, and all numbers are computed by code."
        action={
          list.data && (
            <Chip tone="brand" className="h-7 px-3 font-mono text-[12px]">
              {list.data.mode === "live" ? list.data.model : "recorded answers"}
            </Chip>
          )
        }
      />
      {list.error && <ErrorNote>{list.error}</ErrorNote>}
      {!list.data && !list.error && <Spinner className="text-ink-faint" />}

      {list.data && current && (
        <div className="grid gap-6 lg:grid-cols-[290px_minmax(0,1fr)]">
          <nav className="space-y-1.5 self-start lg:sticky lg:top-20">
            {list.data.prompts.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setKey(p.key)}
                className={clsx(
                  "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                  current.key === p.key ? "border-brand bg-surface shadow-[var(--shadow-card)]" : "border-transparent hover:bg-paper-deep",
                )}
              >
                <span className="mt-px font-mono text-[12px] text-ink-faint">{p.order}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] leading-snug font-medium">{p.title}</span>
                  <span className="mt-0.5 block text-[11.5px] text-ink-faint">
                    {p.scope} · v{p.version}
                    {!p.isDefault && " · edited"}
                  </span>
                </span>
              </button>
            ))}
          </nav>
          <PromptEditor key={current.key} prompt={current} recorded={list.data.mode === "recorded"} onSaved={list.reload} />
        </div>
      )}
    </>
  );
}

function PromptEditor({ prompt, recorded, onSaved }: { prompt: PromptItem; recorded: boolean; onSaved: () => Promise<void> }) {
  const [system, setSystem] = useState(prompt.system);
  const [user, setUser] = useState(prompt.user);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const meta = useFetch<{ versions: Version[]; defaults: { system: string; user: string } }>(`/api/prompts/${prompt.key}`);
  const runs = useFetch<{ runs: Run[] }>(`/api/prompts/${prompt.key}/runs`);

  useEffect(() => {
    setSystem(prompt.system);
    setUser(prompt.user);
  }, [prompt.system, prompt.user]);

  const dirty = system !== prompt.system || user !== prompt.user;
  const defaults = meta.data?.defaults;
  const isDefault = system === defaults?.system && user === defaults?.user;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/prompts/${prompt.key}`, { method: "PUT", body: { system, user, note } });
      setNote("");
      await Promise.all([onSaved(), meta.reload()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rise min-w-0 space-y-5">
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
        <div className="eyebrow mb-1">
          Prompt {prompt.order} · {prompt.scope}
        </div>
        <h2 className="font-display text-[19px] font-medium">{prompt.title}</h2>
        <p className="mt-2 max-w-[70ch] text-[13.5px] leading-relaxed text-ink-soft">{prompt.purpose}</p>

        <div className="mt-5 space-y-4">
          <Field label="Instructions for the model">
            <Textarea rows={18} value={system} onChange={(e) => setSystem(e.target.value)} className="font-mono text-[12.5px] leading-relaxed" spellCheck={false} />
          </Field>
          <Field label="Input template" hint="Variables in double braces are filled in before the call.">
            <Textarea rows={8} value={user} onChange={(e) => setUser(e.target.value)} className="font-mono text-[12.5px] leading-relaxed" spellCheck={false} />
          </Field>
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-left text-[12.5px]">
              <tbody className="divide-y divide-line-soft">
                {prompt.variables.map((v) => (
                  <tr key={v.name}>
                    <td className="w-[190px] px-3 py-1.5 font-mono text-[12px] text-brand-deep">{`{{${v.name}}}`}</td>
                    <td className="px-3 py-1.5 text-ink-soft">{v.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex flex-wrap items-center gap-2">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed, for the version history" className="max-w-[340px]" />
            <Button
              variant="primary"
              onClick={save}
              disabled={!dirty || saving || (recorded && !isDefault)}
              icon={saving ? <Spinner /> : <Save size={14} />}
            >
              Save as version {prompt.version + 1}
            </Button>
            {defaults && !isDefault && (
              <Button
                variant="ghost"
                icon={<RotateCcw size={14} />}
                onClick={() => {
                  setSystem(defaults.system);
                  setUser(defaults.user);
                }}
              >
                Restore the default text
              </Button>
            )}
          </div>
          <KeylessNote>Recorded answers fit only the default prompts, so an edit cannot be saved.</KeylessNote>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h3 className="mb-3 font-display text-[14px] font-medium">Versions</h3>
          <ul className="space-y-1.5">
            {meta.data?.versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-ink-faint">v{v.version}</span> {v.note ?? "no note"}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-ink-faint">
                  {formatDate(v.createdAt)}
                  <button
                    type="button"
                    className="text-brand hover:underline"
                    onClick={() => {
                      setSystem(v.system);
                      setUser(v.user);
                    }}
                  >
                    open
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setShowSchema(!showSchema)} className="mt-4 text-[12.5px] font-medium text-brand hover:underline">
            {showSchema ? "Hide the answer schema" : "Show the answer schema"}
          </button>
          {showSchema && (
            <pre className="scroll-thin mt-2 max-h-[320px] overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-relaxed text-ink-soft">
              {JSON.stringify(prompt.schema, null, 2)}
            </pre>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-display text-[14px] font-medium">Recent calls</h3>
            <button type="button" onClick={() => runs.reload()} className="text-[12px] text-brand hover:underline">
              refresh
            </button>
          </div>
          {runs.data?.runs.length === 0 && <p className="text-[12.5px] text-ink-faint">This prompt has not been run yet.</p>}
          <ul className="space-y-1">
            {runs.data?.runs.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenRun(r.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-paper">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.status === "ok" ? "bg-ok" : "bg-bad"}`} />
                  <span className="min-w-0 flex-1 truncate">{r.context ?? "no context"}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-faint">
                    v{r.promptVersion} · {r.durationMs != null ? `${(r.durationMs / 1000).toFixed(1)} s` : "—"}
                    {r.outputTokens != null && ` · ${r.inputTokens}→${r.outputTokens}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {openRun && <RunDialog id={openRun} onClose={() => setOpenRun(null)} />}
    </div>
  );
}

function RunDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const run = useFetch<{ run: Run & { input: string; output: string | null } }>(`/api/llm-runs/${id}`);
  const pretty = (s: string | null) => {
    if (!s) return "";
    try {
      return JSON.stringify(JSON.parse(s), null, 2);
    } catch {
      return s;
    }
  };
  return (
    <Modal wide eyebrow="Model call" title={run.data?.run.context ?? "Loading…"} onClose={onClose}>
      {run.data && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="eyebrow mb-1.5">Input</div>
            <pre className="scroll-thin max-h-[60vh] overflow-auto rounded-lg bg-paper p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap">
              {run.data.run.input}
            </pre>
          </div>
          <div>
            <div className="eyebrow mb-1.5">{run.data.run.status === "ok" ? "Answer" : "Error"}</div>
            <pre className="scroll-thin max-h-[60vh] overflow-auto rounded-lg bg-paper p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap">
              {run.data.run.status === "ok" ? pretty(run.data.run.output) : run.data.run.error}
            </pre>
          </div>
        </div>
      )}
    </Modal>
  );
}
