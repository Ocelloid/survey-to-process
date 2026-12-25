"use client";

import { Bot, Check, Cpu, HelpCircle, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { readRoleProps, readStepProps } from "@/lib/bpmn/extension";
import { api, useFetch } from "@/lib/api";
import { AUTOMATION_LABEL } from "@/lib/labels";
import type { ExecutorType, ReviewComment, StepProps } from "@/lib/types";
import { peopleCount, personLabel, type BlockerT, type TaskT } from "../templates";
import { Chip, Field, MetricBars, Segmented, Select, formatDate } from "../ui";
import type { EditorApi } from "./Editor";
import { kindOf, type El } from "./studio";

const inputClass =
  "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink placeholder:text-ink-faint/70 focus:border-brand focus:outline-none";

/**
 * A field bound to the diagram: an edit reaches the model when the field loses focus,
 * so that every keystroke does not become a separate undo step.
 */
function Bound({
  value,
  onCommit,
  multiline,
  placeholder,
  type = "text",
  rows = 2,
}: {
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  type?: "text" | "number";
  rows?: number;
}) {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setLocal(value);
  }, [value]);
  const commit = () => {
    focused.current = false;
    if (local !== value) onCommit(local);
  };
  const common = {
    value: local,
    placeholder,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: commit,
    className: `${inputClass} ${multiline ? "resize-y leading-snug" : ""}`,
  };
  return multiline ? (
    <textarea {...common} rows={rows} onChange={(e) => setLocal(e.target.value)} />
  ) : (
    <input
      {...common}
      type={type}
      onChange={(e) => setLocal(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line-soft px-4 py-4 last:border-b-0">
      <div className="eyebrow mb-3">{title}</div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

const KIND_TITLE = {
  step: "Step",
  gateway: "Gateway",
  event: "Event",
  role: "Role",
  flow: "Link",
  note: "Note",
  data: "Document",
  other: "Element",
} as const;

export function PropertiesPanel({ api: ed }: { api: EditorApi }) {
  const el = ed.selected && ed.studio.element(ed.selected.id) ? ed.selected : null;
  if (!el || el === ed.studio.get("canvas").getRootElement()) return <ProcessCard ed={ed} />;
  const kind = kindOf(el);
  const name = (kind === "note" ? el.businessObject.text : el.businessObject.name) ?? "";

  return (
    <div>
      <div className="flex items-center justify-between border-b border-line-soft px-4 pt-4 pb-3">
        <div>
          <div className="eyebrow">{KIND_TITLE[kind]}</div>
          <div className="mt-0.5 line-clamp-2 font-display text-[14.5px] leading-snug font-medium">{name || "Untitled"}</div>
        </div>
        <button
          type="button"
          title="Delete the element"
          onClick={() => ed.studio.remove(el)}
          className="rounded-lg p-2 text-ink-faint hover:bg-paper-deep hover:text-bad"
        >
          <Trash2 size={15} />
        </button>
      </div>

      <Section title="Basics">
        <Field label={kind === "note" ? "Text" : kind === "flow" ? "Condition" : "Name"}>
          <Bound
            key={el.id}
            value={name}
            multiline={kind !== "flow"}
            placeholder={kind === "flow" ? "For example: yes / no / over the limit" : "Verb + object"}
            onCommit={(v) => ed.studio.setName(el, v)}
          />
        </Field>
        {kind === "step" && <StepMain ed={ed} el={el} />}
        {kind === "flow" && <FlowFields ed={ed} el={el} />}
        {(kind === "gateway" || kind === "event") && <NoteAndHypothesis ed={ed} el={el} />}
        {kind === "note" && el.businessObject.get("stp:noteKind") === "blocker" && <BlockerInfo ed={ed} el={el} />}
      </Section>

      {kind === "step" && <StepDetails ed={ed} el={el} />}
      {kind === "role" && <RoleFields ed={ed} el={el} />}
      <ElementComments ed={ed} elementId={el.id} />
    </div>
  );
}

// ───────────────────────── step ─────────────────────────

function StepMain({ ed, el }: { ed: EditorApi; el: El }) {
  const p = readStepProps(el.businessObject);
  const role = ed.studio.roleOf(el);
  return (
    <>
      <Field label="Executor" group>
        <Segmented<ExecutorType>
          value={p.executorType ?? "human"}
          onChange={(v) => ed.studio.setExecutor(el, v)}
          options={[
            { value: "human", label: "Person", icon: <UserRound size={13} /> },
            { value: "agent", label: "AI agent", icon: <Bot size={13} /> },
            { value: "system", label: "System", icon: <Cpu size={13} /> },
          ]}
        />
      </Field>
      <div className="flex items-center justify-between text-[12.5px]">
        <span className="text-ink-faint">Role</span>
        {role ? (
          <button type="button" onClick={() => ed.studio.select(role.id)} className="font-medium text-brand hover:underline">
            {role.businessObject.name ?? "Untitled"}
          </button>
        ) : (
          <span className="text-ink-faint">outside any lane</span>
        )}
      </div>
      <Field label="Action" hint="What exactly the executor does, in one verb.">
        <Bound key={el.id} value={p.action ?? ""} placeholder="approves" onCommit={(v) => ed.studio.setStepProps(el, { action: v })} />
      </Field>
    </>
  );
}

function StepDetails({ ed, el }: { ed: EditorApi; el: El }) {
  const p = readStepProps(el.businessObject);
  const set = (patch: StepProps) => ed.studio.setStepProps(el, patch);
  const template = p.templateId ? (ed.templateById.get(p.templateId) as TaskT | undefined) : undefined;
  const performers = [...new Set((p.sources ?? []).map((s) => s.personId))];

  return (
    <>
      <Section title="Step parameters">
        <Field label="Input">
          <Bound key={el.id} value={p.inputs ?? ""} multiline placeholder="Customer request; billing details" onCommit={(v) => set({ inputs: v })} />
        </Field>
        <Field label="Output">
          <Bound key={el.id} value={p.outputs ?? ""} multiline placeholder="Approved contract" onCommit={(v) => set({ outputs: v })} />
        </Field>
        <Field label="Tools and systems">
          <Bound key={el.id} value={p.tools ?? ""} placeholder="CRM; spreadsheet" onCommit={(v) => set({ tools: v })} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="How often">
            <Bound key={el.id} value={p.frequency ?? ""} placeholder="daily" onCommit={(v) => set({ frequency: v })} />
          </Field>
          <Field label="Time share, %">
            <Bound
              key={el.id}
              type="number"
              value={p.timeShare != null ? String(p.timeShare) : ""}
              placeholder="—"
              onCommit={(v) => {
                const n = Number(v);
                set({ timeShare: v.trim() && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : undefined });
              }}
            />
          </Field>
        </div>
        <Field label="Automation" hint={p.automationNote}>
          <Select
            value={p.automation ?? ""}
            onChange={(v) => set({ automation: (v || undefined) as StepProps["automation"] })}
            options={[
              { value: "", label: "Not rated" },
              { value: "none", label: AUTOMATION_LABEL.none },
              { value: "partial", label: AUTOMATION_LABEL.partial },
              { value: "full", label: AUTOMATION_LABEL.full },
            ]}
          />
        </Field>
        <NoteAndHypothesis ed={ed} el={el} />
      </Section>

      {(p.metrics || performers.length > 0) && (
        <Section title="Survey data">
          {p.metrics && <MetricBars metrics={p.metrics} />}
          {performers.length > 0 && (
            <div>
              <div className="mb-1 text-[12px] text-ink-faint">Who described this task in the survey</div>
              <ul className="space-y-0.5 text-[12.5px]">
                {performers.map((id) => (
                  <li key={id} className="truncate">
                    {personLabel(ed.personById.get(id))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {template?.data.quotes.length ? (
            <div>
              <div className="mb-1 text-[12px] text-ink-faint">How people describe it themselves</div>
              <ul className="space-y-1.5">
                {template.data.quotes.map((q) => (
                  <li key={q} className="border-l-2 border-brand-line pl-2 text-[12px] leading-snug text-ink-soft italic">
                    {q}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>
      )}
    </>
  );
}

function NoteAndHypothesis({ ed, el }: { ed: EditorApi; el: El }) {
  const p = readStepProps(el.businessObject);
  return (
    <>
      <Field label="Note">
        <Bound key={el.id} value={p.notes ?? ""} multiline placeholder="What to remember about this element" onCommit={(v) => ed.studio.setStepProps(el, { notes: v })} />
      </Field>
      <HypothesisToggle
        checked={Boolean(p.hypothesis)}
        onChange={(v) => ed.studio.setStepProps(el, { hypothesis: v })}
        label="Hypothesis: not confirmed by the people who do the work"
      />
    </>
  );
}

function HypothesisToggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2 text-[12.5px] leading-snug text-ink-soft">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function FlowFields({ ed, el }: { ed: EditorApi; el: El }) {
  const bo = el.businessObject;
  return (
    <>
      <Field label="What is passed on">
        <Bound
          key={el.id}
          value={(bo.get("stp:artifact") as string) ?? ""}
          placeholder="A document, a decision, a request"
          onCommit={(v) => ed.studio.setAttr(el, "stp:artifact", v || undefined)}
        />
      </Field>
      <HypothesisToggle
        checked={bo.get("stp:flowHypothesis") === "true"}
        onChange={(v) => ed.studio.setAttr(el, "stp:flowHypothesis", v ? "true" : undefined)}
        label="Hypothesis: the order of steps is not confirmed yet"
      />
    </>
  );
}

function BlockerInfo({ ed, el }: { ed: EditorApi; el: El }) {
  const id = el.businessObject.get("stp:noteTemplateId") as string | undefined;
  const t = id ? (ed.templateById.get(id) as BlockerT | undefined) : undefined;
  if (!t) return <Chip tone="danger">Blocker</Chip>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        <Chip tone="danger">Blocker</Chip>
        <Chip>{t.data.condition}</Chip>
        <Chip>{peopleCount(t.data.personIds.length)}</Chip>
      </div>
      {t.data.quotes.map((q) => (
        <p key={q} className="border-l-2 border-bad/50 pl-2 text-[12px] leading-snug text-ink-soft italic">
          {q}
        </p>
      ))}
    </div>
  );
}

// ───────────────────────── role ─────────────────────────

function RoleFields({ ed, el }: { ed: EditorApi; el: El }) {
  const role = readRoleProps(el.businessObject);
  const lane = ed.studio.lanes().find((l) => l.id === el.id);
  const candidates = (ed.library?.persons ?? []).filter((p) => !role.assignees.includes(p.id));

  return (
    <>
      <Section title="Who does it">
        <Segmented
          value={role.roleKind}
          onChange={(v) => ed.studio.setRoleProps(el, { roleKind: v })}
          options={[
            { value: "human" as const, label: "People" },
            { value: "agent" as const, label: "AI agent" },
            { value: "external" as const, label: "External" },
          ]}
        />
        {role.roleKind === "human" && (
          <>
            {role.assignees.length > 0 && (
              <ul className="space-y-1">
                {role.assignees.map((id) => (
                  <li key={id} className="flex items-center justify-between gap-2 rounded-lg bg-paper px-2.5 py-1.5 text-[12.5px]">
                    <span className="truncate">{personLabel(ed.personById.get(id))}</span>
                    <button
                      type="button"
                      title="Remove from the role"
                      onClick={() => ed.studio.setRoleProps(el, { assignees: role.assignees.filter((x) => x !== id) })}
                      className="shrink-0 text-ink-faint hover:text-bad"
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {candidates.length > 0 ? (
              <Select
                value=""
                onChange={(id) => id && ed.studio.setRoleProps(el, { assignees: [...role.assignees, id] })}
                options={[{ value: "", label: "Assign a person from the survey…" }, ...candidates.map((p) => ({ value: p.id, label: personLabel(p) }))]}
              />
            ) : (
              !ed.library && <p className="text-[12px] leading-snug text-ink-faint">Connect a survey to assign people.</p>
            )}
            <Field label="How many people the role needs">
              <Bound
                key={el.id}
                type="number"
                value={role.headcount != null ? String(role.headcount) : ""}
                placeholder={role.assignees.length ? String(role.assignees.length) : "—"}
                onCommit={(v) => {
                  const n = Number(v);
                  ed.studio.setRoleProps(el, { headcount: v.trim() && Number.isFinite(n) ? Math.max(0, Math.round(n)) : null });
                }}
              />
            </Field>
          </>
        )}
        <Field label="Note on the role">
          <Bound key={el.id} value={role.roleNotes ?? ""} multiline placeholder="What the role is responsible for" onCommit={(v) => ed.studio.setRoleProps(el, { roleNotes: v || null })} />
        </Field>
      </Section>

      <Section title={`Steps of the role · ${lane?.steps.length ?? 0}`}>
        {lane?.steps.length ? (
          <ul className="space-y-0.5">
            {lane.steps.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => ed.studio.select(s.id)}
                  onMouseEnter={() => ed.studio.focus([s.id], false)}
                  onMouseLeave={() => ed.studio.focus([], false)}
                  className="w-full truncate rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-paper"
                >
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px] text-ink-faint">No steps on this lane yet.</p>
        )}
      </Section>
    </>
  );
}

// ───────────────────────── comments on an element ─────────────────────────

function ElementComments({ ed, elementId }: { ed: EditorApi; elementId: string }) {
  const list = ed.comments.filter((c) => c.elementId === elementId);
  if (!list.length) return null;
  return (
    <Section title={`Comments · ${list.length}`}>
      {list.map((c) => (
        <CommentItem key={c.id} c={c} onChanged={ed.reloadComments} />
      ))}
    </Section>
  );
}

export function CommentItem({ c, onChanged, onFocus }: { c: ReviewComment; onChanged: () => Promise<void>; onFocus?: () => void }) {
  return (
    <div className={`rounded-lg border px-2.5 py-2 text-[12.5px] ${c.resolved ? "border-line-soft opacity-55" : "border-line bg-paper"}`}>
      <button type="button" onClick={onFocus} className="flex w-full items-start gap-2 text-left">
        <span
          className={`mt-px inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
            c.kind === "issue" ? "bg-bad" : c.kind === "ok" ? "bg-ok" : "bg-ink-faint"
          }`}
        >
          {c.kind === "issue" ? "!" : c.kind === "ok" ? "✓" : "✎"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-medium">{c.author}</span>
            <span className="shrink-0 text-[11px] text-ink-faint">{formatDate(c.createdAt)}</span>
          </span>
          {c.authorRole && <span className="block truncate text-[11.5px] text-ink-faint">{c.authorRole}</span>}
        </span>
      </button>
      {c.text && <p className="mt-1 leading-snug whitespace-pre-wrap text-ink-soft">{c.text}</p>}
      {!c.text && c.kind === "ok" && <p className="mt-1 text-ink-faint">The step is described correctly</p>}
      <div className="mt-1.5 flex gap-3 text-[11.5px]">
        <button
          type="button"
          className="flex items-center gap-1 text-brand hover:underline"
          onClick={async () => {
            await api(`/api/comments/${c.id}`, { method: "PATCH", body: { resolved: !c.resolved } });
            await onChanged();
          }}
        >
          <Check size={12} /> {c.resolved ? "Reopen" : "Resolve"}
        </button>
        <button
          type="button"
          className="text-ink-faint hover:text-bad"
          onClick={async () => {
            await api(`/api/comments/${c.id}`, { method: "DELETE" });
            await onChanged();
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── the whole diagram ─────────────────────────

function ProcessCard({ ed }: { ed: EditorApi }) {
  const stats = ed.studio.stats();
  const surveys = useFetch<{ surveys: Array<{ id: string; name: string }> }>("/api/surveys");
  const draft = ed.process.meta.draft;
  const [description, setDescription] = useState(ed.process.description ?? "");

  return (
    <div>
      <div className="border-b border-line-soft px-4 pt-4 pb-3">
        <div className="eyebrow">Diagram</div>
        <div className="mt-0.5 font-display text-[14.5px] leading-snug font-medium">{ed.process.name}</div>
      </div>

      <Section title="Summary">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 font-mono">
          <Stat value={stats.roles} label="roles" />
          <Stat value={stats.steps} label="steps" />
          <Stat value={stats.agent} label="done by agents and systems" />
          <Stat value={stats.hypotheses} label="hypotheses" warn={stats.hypotheses > 0} />
        </dl>
        {stats.hypotheses > 0 && (
          <p className="flex gap-1.5 text-[12px] leading-snug text-ink-soft">
            <HelpCircle size={14} className="mt-px shrink-0 text-warn" />
            Hypotheses are dashed. Colleagues confirm them in “Review”.
          </p>
        )}
      </Section>

      <Section title="About the process">
        <Field label="Description">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={async () => {
              if (description === (ed.process.description ?? "")) return;
              await api(`/api/processes/${ed.process.id}`, { method: "PUT", body: { description } });
              await ed.reloadProcess();
            }}
            rows={3}
            placeholder="Why this process exists and how it ends"
            className={`${inputClass} resize-y leading-snug`}
          />
        </Field>
        <Field label="Survey" hint="Templates and people come from it.">
          <Select
            value={ed.process.meta.surveyId ?? ""}
            onChange={(id) => void ed.setSurvey(id || null)}
            options={[{ value: "", label: "Not connected" }, ...(surveys.data?.surveys ?? []).map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
      </Section>

      {draft && (draft.notes.length > 0 || draft.leftOut.length > 0) && (
        <Section title="What to ask the team">
          {draft.notes.length > 0 && (
            <ul className="list-disc space-y-1.5 pl-4 text-[12.5px] leading-snug text-ink-soft">
              {draft.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {draft.leftOut.length > 0 && (
            <div>
              <div className="mb-1 text-[12px] text-ink-faint">Left out: tasks without a place in the flow</div>
              <div className="flex flex-wrap gap-1">
                {draft.leftOut.map((n) => (
                  <Chip key={n} className="h-auto py-1 whitespace-normal">
                    {n}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

function Stat({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return (
    <div>
      <dd className={`text-[22px] leading-none font-semibold tabular-nums ${warn ? "text-warn" : "text-ink"}`}>{value}</dd>
      <dt className="mt-1 font-sans text-[11.5px] text-ink-faint">{label}</dt>
    </div>
  );
}
