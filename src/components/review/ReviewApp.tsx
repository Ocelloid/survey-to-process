/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css";

import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { ArrowLeft, ArrowRight, Bot, Check, Cpu, RefreshCw, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { extensionModdle } from "@/lib/bpmn/extension";
import { api } from "@/lib/api";
import type { CommentKind, ReviewComment } from "@/lib/types";
import { decorateDiagram, watchSize } from "../editor/studio";
import { Mark } from "../Shell";
import { Button, Chip, Field, Input, Select, Spinner, Textarea, plural } from "../ui";

type Step = {
  id: string;
  type: string;
  name: string;
  laneId: string | null;
  laneName: string | null;
  executorType: "human" | "agent" | "system" | null;
  action: string | null;
  inputs: string | null;
  outputs: string | null;
  tools: string | null;
  frequency: string | null;
  hypothesis: boolean;
  next: Array<{ id: string; name: string; label: string | null; hypothesis: boolean }>;
};

type View = {
  review: { id: string; title: string };
  process: { id: string; name: string; description: string | null; updatedAt: string };
  xml: string;
  lanes: Array<{ id: string; name: string }>;
  steps: Step[];
  comments: ReviewComment[];
};

type Me = { name: string; laneId: string };

const TYPE_LABEL: Record<string, string> = {
  start: "Start of the process",
  end: "End of the process",
  task: "Step",
  subprocess: "Sub-process",
  xor: "Decision",
  and: "Parallel branches",
  or: "Decision",
  event: "Event",
};

const STORAGE = "stp-reviewer";

/**
 * A colleague's review of the diagram: opens by link, without sign-in.
 * The person walks through the process step by step and says for each step whether it is right.
 */
export function ReviewApp({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [index, setIndex] = useState(0);
  const [onlyMine, setOnlyMine] = useState(true);
  const [finished, setFinished] = useState(false);
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
    try {
      const v = await api<View>(`/api/review/${token}`);
      setView(v);
      setStale(false);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // The author may edit the diagram while it is being reviewed.
  const updatedAt = view?.process.updatedAt;
  useEffect(() => {
    if (!updatedAt) return;
    const t = setInterval(async () => {
      try {
        const v = await api<View>(`/api/review/${token}`);
        if (v.process.updatedAt !== updatedAt) setStale(true);
        else setView((cur) => (cur ? { ...cur, comments: v.comments } : cur));
      } catch {
        /* the link may have been closed; the next action will tell */
      }
    }, 8000);
    return () => clearInterval(t);
  }, [token, updatedAt]);

  const steps = useMemo(() => {
    if (!view) return [];
    if (me?.laneId && onlyMine) {
      const mine = view.steps.filter((s) => s.laneId === me.laneId);
      if (mine.length) return mine;
    }
    return view.steps;
  }, [view, me, onlyMine]);

  const myMarks = useMemo(() => {
    const map = new Map<string, ReviewComment>();
    if (!view || !me) return map;
    for (const c of view.comments) {
      if (c.author === me.name && c.elementId && c.kind !== "note" && !c.resolved) map.set(c.elementId, c);
    }
    return map;
  }, [view, me]);

  const current = steps[Math.min(index, Math.max(0, steps.length - 1))] ?? null;

  async function mark(kind: CommentKind, text: string, elementId: string | null) {
    if (!me) return;
    const lane = view?.lanes.find((l) => l.id === me.laneId);
    await api(`/api/review/${token}/comments`, {
      body: { elementId, author: me.name, authorRole: lane?.name ?? null, kind, text },
    });
    const v = await api<View>(`/api/review/${token}`);
    setView((cur) => (cur ? { ...cur, comments: v.comments } : v));
  }

  function advance() {
    if (index >= steps.length - 1) setFinished(true);
    else setIndex(index + 1);
  }

  if (error) {
    return (
      <Centered>
        <div className="mb-4 text-brand">
          <Mark size={30} />
        </div>
        <h1 className="font-display text-[20px] font-medium">The diagram is not available</h1>
        <p className="mt-2 max-w-[44ch] text-[14px] text-ink-soft">{error}</p>
      </Centered>
    );
  }
  if (!view) {
    return (
      <Centered>
        <Spinner className="text-ink-faint" />
      </Centered>
    );
  }
  if (!me) return <Intro view={view} onStart={setMe} />;

  const reviewedCount = steps.filter((s) => myMarks.has(s.id)).length;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper">
      <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <span className="text-brand">
          <Mark size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[14px] font-medium">{view.process.name}</div>
        </div>
        {stale && (
          <button
            type="button"
            onClick={load}
            className="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[12.5px] font-medium text-white"
          >
            <RefreshCw size={13} /> The author updated the diagram. Show it
          </button>
        )}
        <span className="text-[12.5px] text-ink-faint">
          {me.name}
          {me.laneId && <> · {view.lanes.find((l) => l.id === me.laneId)?.name}</>}
        </span>
        <button
          type="button"
          className="text-[12.5px] text-brand hover:underline"
          onClick={() => {
            localStorage.removeItem(STORAGE);
            setMe(null);
          }}
        >
          change
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px]">
        <section className="paper-grid relative min-h-0">
          <ReviewCanvas
            xml={view.xml}
            currentId={finished ? null : (current?.id ?? null)}
            doneIds={[...myMarks.keys()]}
            onPick={(id) => {
              const i = steps.findIndex((s) => s.id === id);
              if (i >= 0) {
                setFinished(false);
                setIndex(i);
              }
            }}
          />
        </section>

        <aside className="scroll-thin flex min-h-0 flex-col overflow-y-auto border-l border-line bg-surface">
          <div className="border-b border-line-soft px-5 py-3.5">
            <div className="flex items-center justify-between text-[12px] text-ink-faint">
              <span>
                Checked {reviewedCount} of {steps.length}
              </span>
              {me.laneId && view.steps.some((s) => s.laneId === me.laneId) && (
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={onlyMine}
                    onChange={(e) => {
                      setOnlyMine(e.target.checked);
                      setIndex(0);
                      setFinished(false);
                    }}
                  />
                  only my steps
                </label>
              )}
            </div>
            <div className="mt-2 flex gap-[3px]">
              {steps.map((s, i) => {
                const m = myMarks.get(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    title={s.name || TYPE_LABEL[s.type]}
                    onClick={() => {
                      setFinished(false);
                      setIndex(i);
                    }}
                    className={`h-1.5 min-w-0 flex-1 rounded-full transition-colors ${
                      m?.kind === "ok" ? "bg-ok" : m?.kind === "issue" ? "bg-bad" : i === index && !finished ? "bg-ink" : "bg-paper-deep"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {finished || !current ? (
            <Finish
              reviewed={reviewedCount}
              total={steps.length}
              issues={[...myMarks.values()].filter((c) => c.kind === "issue").length}
              onBack={() => {
                setFinished(false);
                setIndex(0);
              }}
              onNote={(text) => mark("note", text, null)}
            />
          ) : (
            <StepCard
              key={current.id}
              step={current}
              number={index + 1}
              total={steps.length}
              existing={myMarks.get(current.id) ?? null}
              others={view.comments.filter((c) => c.elementId === current.id && c.author !== me.name && c.kind === "issue" && !c.resolved)}
              onMark={async (kind, text) => {
                await mark(kind, text, current.id);
                advance();
              }}
              onPrev={index > 0 ? () => setIndex(index - 1) : undefined}
              onSkip={advance}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="paper-grid flex min-h-screen flex-col items-center justify-center p-8 text-center">{children}</div>;
}

function Intro({ view, onStart }: { view: View; onStart: (me: Me) => void }) {
  const saved = useMemo<Me | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Me | null;
    } catch {
      return null;
    }
  }, []);
  const [name, setName] = useState(saved?.name ?? "");
  const [laneId, setLaneId] = useState(saved?.laneId && view.lanes.some((l) => l.id === saved.laneId) ? saved.laneId : "");
  const tasks = view.steps.filter((s) => s.type === "task").length;

  return (
    <main className="paper-grid flex min-h-screen items-center">
      <div className="rise mx-auto w-full max-w-[560px] px-8 py-12">
        <div className="mb-8 text-brand">
          <Mark size={36} />
        </div>
        <div className="eyebrow mb-3">You are asked to check a process diagram</div>
        <h1 className="font-display text-[32px] leading-[1.1] font-bold tracking-tight">{view.process.name}</h1>
        {view.process.description && <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">{view.process.description}</p>}
        <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
          The diagram has {tasks} {plural(tasks, "step", "steps")} and {view.lanes.length}{" "}
          {plural(view.lanes.length, "role", "roles")}. Walk through it and say for each step whether this is how it happens
          in real life. Part of the diagram is guesswork that only you can correct.
        </p>

        <form
          className="mt-8 space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]"
          onSubmit={(e) => {
            e.preventDefault();
            const me = { name: name.trim(), laneId };
            localStorage.setItem(STORAGE, JSON.stringify(me));
            onStart(me);
          }}
        >
          <Field label="Your name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" />
          </Field>
          <Field label="Your role in this process" hint="We start with the steps of your role: you know them best.">
            <Select
              value={laneId}
              onChange={setLaneId}
              options={[{ value: "", label: "I am reviewing the whole process" }, ...view.lanes.map((l) => ({ value: l.id, label: l.name }))]}
            />
          </Field>
          <Button variant="primary" type="submit" disabled={!name.trim()} className="h-11 w-full text-[14.5px]" icon={<ArrowRight size={16} />}>
            Start the review
          </Button>
        </form>
      </div>
    </main>
  );
}

function StepCard({
  step,
  number,
  total,
  existing,
  others,
  onMark,
  onPrev,
  onSkip,
}: {
  step: Step;
  number: number;
  total: number;
  existing: ReviewComment | null;
  others: ReviewComment[];
  onMark: (kind: CommentKind, text: string) => Promise<void>;
  onPrev?: () => void;
  onSkip: () => void;
}) {
  const [disputing, setDisputing] = useState(existing?.kind === "issue");
  const [text, setText] = useState(existing?.kind === "issue" ? existing.text : "");
  const [busy, setBusy] = useState<CommentKind | null>(null);
  const isTask = step.type === "task" || step.type === "subprocess";

  async function send(kind: CommentKind) {
    setBusy(kind);
    try {
      await onMark(kind, kind === "issue" ? text : "");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-1 flex-col px-5 py-5">
      <div className="flex items-center justify-between">
        <span className="eyebrow">
          {TYPE_LABEL[step.type] ?? "Element"} · {number} of {total}
        </span>
        {step.hypothesis && <Chip tone="warn">hypothesis</Chip>}
      </div>
      <h2 className="mt-2 text-[21px] leading-[1.25] font-semibold tracking-tight">{step.name || "Untitled"}</h2>

      {step.laneName && (
        <div className="mt-3 flex items-center gap-2 text-[13.5px]">
          {step.executorType === "agent" ? <Bot size={15} className="text-agent" /> : step.executorType === "system" ? <Cpu size={15} className="text-system" /> : <UserRound size={15} className="text-brand" />}
          <span className="text-ink-soft">
            {isTask ? "Done by:" : "Role:"} <span className="font-medium text-ink">{step.laneName}</span>
            {step.executorType === "agent" && " (AI agent)"}
            {step.executorType === "system" && " (system)"}
          </span>
        </div>
      )}

      <dl className="mt-4 space-y-3 text-[13.5px]">
        {step.inputs && <Row label="Input" value={step.inputs} />}
        {step.outputs && <Row label="Output" value={step.outputs} />}
        {step.tools && <Row label="Tools" value={step.tools} />}
        {step.frequency && <Row label="How often" value={step.frequency} />}
      </dl>

      {step.next.length > 0 && (
        <div className="mt-4 rounded-xl bg-paper px-3.5 py-3">
          <div className="eyebrow mb-1.5">What comes next</div>
          <ul className="space-y-1.5 text-[13.5px]">
            {step.next.map((n) => (
              <li key={n.id} className="flex items-start gap-2">
                <ArrowRight size={14} className="mt-[3px] shrink-0 text-ink-faint" />
                <span>
                  {n.label && <span className="text-ink-faint">if “{n.label}”: </span>}
                  {n.name}
                  {n.hypothesis && (
                    <Chip tone="warn" className="ml-1.5 align-middle">
                      order not confirmed
                    </Chip>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {others.length > 0 && (
        <div className="mt-4 space-y-1.5">
          <div className="eyebrow">Remarks from colleagues on this step</div>
          {others.map((c) => (
            <p key={c.id} className="border-l-2 border-bad/50 pl-2.5 text-[12.5px] leading-snug text-ink-soft">
              <span className="font-medium text-ink">{c.author}:</span> {c.text}
            </p>
          ))}
        </div>
      )}

      <div className="mt-auto pt-6">
        <div className="mb-2.5 text-[14px] font-medium">Is this how it really happens?</div>
        {disputing ? (
          <div className="space-y-2">
            <Textarea
              autoFocus
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="What is wrong? Who really does it, what do they get as input and who gets the result?"
            />
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => send("issue")} disabled={!text.trim() || busy !== null} className="flex-1" icon={busy === "issue" ? <Spinner /> : undefined}>
                Send the remark
              </Button>
              <Button variant="ghost" onClick={() => setDisputing(false)} disabled={busy !== null}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => send("ok")}
              disabled={busy !== null}
              className={`flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-[14px] font-medium transition-colors disabled:opacity-50 ${
                existing?.kind === "ok" ? "border-ok bg-ok text-white" : "border-ok/50 text-ok hover:bg-ok hover:text-white"
              }`}
            >
              {busy === "ok" ? <Spinner /> : <Check size={17} />} Yes, all correct
            </button>
            <button
              type="button"
              onClick={() => setDisputing(true)}
              disabled={busy !== null}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-bad/50 text-[14px] font-medium text-bad transition-colors hover:bg-bad hover:text-white disabled:opacity-50"
            >
              <X size={17} /> Something is wrong
            </button>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between text-[12.5px]">
          <button type="button" onClick={onPrev} disabled={!onPrev} className="flex items-center gap-1 text-ink-faint hover:text-ink disabled:opacity-40">
            <ArrowLeft size={13} /> Back
          </button>
          <button type="button" onClick={onSkip} className="flex items-center gap-1 text-ink-faint hover:text-ink">
            I don't know, skip <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11.5px] text-ink-faint">{label}</dt>
      <dd className="mt-0.5 leading-snug">{value}</dd>
    </div>
  );
}

function Finish({
  reviewed,
  total,
  issues,
  onBack,
  onNote,
}: {
  reviewed: number;
  total: number;
  issues: number;
  onBack: () => void;
  onNote: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <div className="flex flex-1 flex-col px-5 py-6">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand" style={{ animation: "pulse-ring 1.6s ease-out 1" }}>
        <Check size={24} />
      </div>
      <h2 className="mt-4 font-display text-[22px] leading-snug font-medium">Thank you, that is all</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">
        You checked {reviewed} of {total} {plural(total, "step", "steps")}
        {issues > 0 ? ` and left ${issues} ${plural(issues, "remark", "remarks")}` : ""}. The author can already see
        your marks.
      </p>

      <div className="mt-6">
        <Field label="What is missing from the diagram?" hint="A step everyone does that is not on it; a person the process cannot run without.">
          <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} disabled={sent} />
        </Field>
        {sent ? (
          <p className="mt-2 text-[13px] font-medium text-ok">Sent</p>
        ) : (
          <Button
            className="mt-2"
            disabled={!text.trim()}
            onClick={async () => {
              await onNote(text);
              setSent(true);
            }}
          >
            Send
          </Button>
        )}
      </div>

      <button type="button" onClick={onBack} className="mt-auto flex items-center gap-1 pt-6 text-[13px] text-brand hover:underline">
        <ArrowLeft size={13} /> Back to the steps
      </button>
    </div>
  );
}

/** Read-only diagram: the current step is highlighted, the checked ones are filled in. */
function ReviewCanvas({ xml, currentId, doneIds, onPick }: { xml: string; currentId: string | null; doneIds: string[]; onPick: (id: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const [ready, setReady] = useState(0);
  const pick = useRef(onPick);
  pick.current = onPick;
  const marked = useRef<{ current: string | null; done: string[] }>({ current: null, done: [] });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const viewer: any = new NavigatedViewer({
      container: host,
      moddleExtensions: { stp: extensionModdle },
      textRenderer: {
        defaultStyle: { fontFamily: '"Instrument Sans Variable", sans-serif', fontSize: 11.5, lineHeight: 1.2 },
        externalStyle: { fontSize: 11, lineHeight: 1.2 },
      },
    } as any);
    viewerRef.current = viewer;
    viewer.get("eventBus").on("element.click", (e: any) => pick.current(e.element.id));
    const unwatchSize = watchSize(host, (name) => viewer.get(name));
    return () => {
      viewerRef.current = null;
      unwatchSize();
      viewer.destroy();
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    let cancelled = false;
    viewer
      .importXML(xml)
      .then(() => {
        if (cancelled || viewerRef.current !== viewer) return;
        const canvas = viewer.get("canvas");
        canvas.zoom("fit-viewport", "auto");
        if (canvas.zoom() > 1) canvas.zoom(1, "auto");
        // A long diagram is unreadable as a whole: use a zoom where step labels are visible.
        if (canvas.zoom() < 0.6) canvas.zoom(0.85, "auto");
        decorateDiagram((name) => viewer.get(name), { comments: new Map(), recommendations: new Map() });
        marked.current = { current: null, done: [] };
        setReady((r) => r + 1);
      })
      .catch(() => {
        /* the viewer was destroyed before the import finished (the component was mounted twice) */
      });
    return () => {
      cancelled = true;
    };
  }, [xml]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !ready) return;
    const canvas = viewer.get("canvas");
    const registry = viewer.get("elementRegistry");
    const prev = marked.current;
    if (prev.current && registry.get(prev.current)) canvas.removeMarker(prev.current, "stp-walk");
    for (const id of prev.done) if (registry.get(id)) canvas.removeMarker(id, "stp-walk-done");
    const done = doneIds.filter((id) => registry.get(id));
    for (const id of done) canvas.addMarker(id, "stp-walk-done");
    const el = currentId ? registry.get(currentId) : null;
    if (el) {
      canvas.addMarker(currentId, "stp-walk");
      // Centre the current step.
      const vb = canvas.viewbox();
      const cx = el.x + (el.width ?? 0) / 2;
      const cy = el.y + (el.height ?? 0) / 2;
      canvas.viewbox({ x: cx - vb.width / 2, y: cy - vb.height / 2, width: vb.width, height: vb.height });
    }
    marked.current = { current: el ? currentId : null, done };
  }, [currentId, doneIds, ready]);

  return <div ref={hostRef} className="bpmn-host" />;
}
