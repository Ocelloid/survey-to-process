"use client";

import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css";

import clsx from "clsx";
import { Check, CloudOff, Download, Maximize, Minus, Plus, Redo2, Spline, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readRoleProps } from "@/lib/bpmn/extension";
import { api } from "@/lib/api";
import { INTEREST_COLOR, INTEREST_LABEL, type InterestBand } from "@/lib/labels";
import type { Person, ProcessMeta, ReviewComment, Template } from "@/lib/types";
import { Mark } from "../Shell";
import { IconButton, Spinner } from "../ui";
import { AnalysisPanel } from "./AnalysisPanel";
import { BuildPanel } from "./BuildPanel";
import { DraftDialog } from "./DraftDialog";
import { PropertiesPanel } from "./PropertiesPanel";
import { ReviewPanel } from "./ReviewPanel";
import { Studio, kindOf, type Decoration, type El } from "./studio";

export type Mode = "build" | "review" | "analysis";

export type Library = { survey: { id: string; name: string }; persons: Person[]; templates: Template[] };

export type ProcessInfo = { id: string; name: string; description: string | null; meta: ProcessMeta; updatedAt: string };

/** Everything the panels need from the editor. */
export type EditorApi = {
  studio: Studio;
  /** Changes on every edit of the diagram, so that panels re-read the data. */
  rev: number;
  process: ProcessInfo;
  library: Library | null;
  personById: Map<string, Person>;
  templateById: Map<string, Template>;
  selected: El | null;
  comments: ReviewComment[];
  /** Saves the diagram right away: server operations read it from the database. */
  flush: () => Promise<void>;
  reloadProcess: (withXml?: boolean) => Promise<void>;
  reloadComments: () => Promise<void>;
  setSurvey: (surveyId: string | null) => Promise<void>;
  setMode: (mode: Mode) => void;
  openDraft: () => void;
};

const MODES: Array<{ value: Mode; label: string; hint: string }> = [
  { value: "build", label: "Build", hint: "Elements, survey templates, step parameters" },
  { value: "review", label: "Review", hint: "Walk-through with colleagues and their comments" },
  { value: "analysis", label: "Analysis", hint: "What to change before scaling" },
];

type SaveState = "saved" | "dirty" | "saving" | "error";

export function Editor({ processId }: { processId: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const studioRef = useRef<Studio | null>(null);
  const [studio, setStudio] = useState<Studio | null>(null);
  const [process, setProcess] = useState<ProcessInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [selected, setSelected] = useState<El | null>(null);
  const [mode, setMode] = useState<Mode>("build");
  const [library, setLibrary] = useState<Library | null>(null);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [draftOpen, setDraftOpen] = useState(false);
  const [name, setName] = useState("");

  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const loading = useRef(false);

  // ───────────── saving ─────────────

  const save = useCallback(() => {
    saveChain.current = saveChain.current.then(async () => {
      const s = studioRef.current;
      if (!s || !dirty.current) return;
      dirty.current = false;
      setSaveState("saving");
      try {
        const xml = await s.xml();
        await api(`/api/processes/${processId}`, { method: "PUT", body: { xml } });
        setSaveState(dirty.current ? "dirty" : "saved");
      } catch {
        dirty.current = true;
        setSaveState("error");
      }
    });
    return saveChain.current;
  }, [processId]);

  const flush = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    await save();
  }, [save]);

  const onChange = useCallback(() => {
    setRev((r) => r + 1);
    if (loading.current) return;
    dirty.current = true;
    setSaveState("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(), 900);
  }, [save]);

  // ───────────── loading ─────────────

  const reloadProcess = useCallback(
    async (withXml = false) => {
      const { process: p } = await api<{ process: ProcessInfo & { xml: string } }>(`/api/processes/${processId}`);
      setProcess({ id: p.id, name: p.name, description: p.description, meta: p.meta, updatedAt: p.updatedAt });
      setName(p.name);
      if (withXml && studioRef.current) {
        loading.current = true;
        try {
          await studioRef.current.load(p.xml);
        } finally {
          loading.current = false;
        }
        dirty.current = false;
        setSaveState("saved");
        setSelected(null);
        setRev((r) => r + 1);
      }
    },
    [processId],
  );

  const reloadComments = useCallback(async () => {
    const { comments: list } = await api<{ comments: ReviewComment[] }>(`/api/processes/${processId}/comments`);
    setComments(list);
  }, [processId]);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    const s = new Studio(host, { onSelect: (el) => setSelected(el), onChange });
    studioRef.current = s;
    (async () => {
      try {
        const { process: p } = await api<{ process: ProcessInfo & { xml: string } }>(`/api/processes/${processId}`);
        if (cancelled) return;
        loading.current = true;
        await s.load(p.xml);
        loading.current = false;
        if (cancelled) return;
        setProcess({ id: p.id, name: p.name, description: p.description, meta: p.meta, updatedAt: p.updatedAt });
        setName(p.name);
        setStudio(s);
        setRev((r) => r + 1);
        if (new URLSearchParams(window.location.search).get("draft") === "1") {
          setDraftOpen(true);
          window.history.replaceState(null, "", window.location.pathname);
        }
      } catch (e) {
        loading.current = false;
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
    void reloadComments().catch(() => undefined);
    return () => {
      cancelled = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      studioRef.current = null;
      s.destroy();
    };
  }, [processId, onChange, reloadComments]);

  // Template library of the connected survey.
  const surveyId = process?.meta.surveyId ?? null;
  useEffect(() => {
    if (!surveyId) {
      setLibrary(null);
      return;
    }
    let cancelled = false;
    api<Library>(`/api/surveys/${surveyId}/library`)
      .then((lib) => !cancelled && setLibrary(lib))
      .catch(() => !cancelled && setLibrary(null));
    return () => {
      cancelled = true;
    };
  }, [surveyId]);

  // In review mode colleagues' comments arrive on their own.
  useEffect(() => {
    if (mode !== "review") return;
    const t = setInterval(() => void reloadComments().catch(() => undefined), 6000);
    return () => clearInterval(t);
  }, [mode, reloadComments]);

  // Unsaved edits must not be lost when the tab is closed.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // ───────────── decorating the diagram with data ─────────────

  const analysis = process?.meta.analysis ?? null;
  useEffect(() => {
    if (!studio) return;
    const deco: Decoration = { comments: new Map(), recommendations: new Map() };
    for (const c of comments) {
      if (!c.elementId || c.resolved) continue;
      const cur = deco.comments.get(c.elementId) ?? { issues: 0, ok: 0, notes: 0 };
      if (c.kind === "issue") cur.issues++;
      else if (c.kind === "ok") cur.ok++;
      else cur.notes++;
      deco.comments.set(c.elementId, cur);
    }
    if (mode === "analysis") {
      for (const r of analysis?.recommendations ?? []) {
        for (const id of r.elementIds) deco.recommendations.set(id, (deco.recommendations.get(id) ?? 0) + 1);
      }
    }
    studio.decorate(deco);
  }, [studio, rev, comments, analysis, mode]);

  useEffect(() => {
    studio?.focus([], false);
  }, [mode, studio]);

  // ───────────── actions ─────────────

  const setSurvey = useCallback(
    async (id: string | null) => {
      await api(`/api/processes/${processId}`, { method: "PUT", body: { surveyId: id } });
      await reloadProcess();
    },
    [processId, reloadProcess],
  );

  const renameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function rename(value: string) {
    setName(value);
    if (renameTimer.current) clearTimeout(renameTimer.current);
    renameTimer.current = setTimeout(async () => {
      if (!value.trim()) return;
      await api(`/api/processes/${processId}`, { method: "PUT", body: { name: value } });
      setProcess((p) => (p ? { ...p, name: value.trim() } : p));
    }, 600);
  }

  async function download(kind: "bpmn" | "svg") {
    if (!studio) return;
    const content = kind === "bpmn" ? await studio.xml() : await studio.svg();
    const blob = new Blob([content], { type: kind === "bpmn" ? "application/xml" : "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(process?.name ?? "process").replace(/[\\/:*?"<>|]+/g, " ").trim()}.${kind}`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** A person from the library can be dropped on a lane or a step and gets assigned to the role. */
  function onDrop(e: React.DragEvent) {
    const personId = e.dataTransfer.getData("application/x-stp-person");
    if (!personId || !studio) return;
    e.preventDefault();
    const el = studio.elementAt(e.clientX, e.clientY);
    const role = el ? (kindOf(el) === "role" ? el : studio.roleOf(el)) : null;
    if (!role) return;
    const current = readRoleProps(role.businessObject).assignees;
    if (!current.includes(personId)) studio.setRoleProps(role, { assignees: [...current, personId] });
    studio.select(role.id);
  }

  const personById = useMemo(() => new Map((library?.persons ?? []).map((p) => [p.id, p])), [library]);
  const templateById = useMemo(() => new Map((library?.templates ?? []).map((t) => [t.id, t])), [library]);

  const editorApi: EditorApi | null =
    studio && process
      ? {
          studio,
          rev,
          process,
          library,
          personById,
          templateById,
          selected,
          comments,
          flush,
          reloadProcess,
          reloadComments,
          setSurvey,
          setMode,
          openDraft: () => setDraftOpen(true),
        }
      : null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper">
      <header className="z-20 flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
        <Link href="/" className="flex items-center px-1 text-brand" title="All diagrams">
          <Mark size={18} />
        </Link>
        <input
          value={name}
          onChange={(e) => rename(e.target.value)}
          aria-label="Process name"
          placeholder="Process name"
          className="h-8 w-[340px] min-w-0 rounded-lg border border-transparent bg-transparent px-2 font-display text-[14px] font-medium hover:border-line focus:border-brand focus:bg-surface focus:outline-none"
        />

        <nav className="mx-auto flex rounded-xl border border-line bg-paper p-0.5">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              title={m.hint}
              onClick={() => setMode(m.value)}
              className={clsx(
                "h-8 rounded-[10px] px-4 text-[13px] font-medium transition-colors",
                mode === m.value ? "bg-ink text-white" : "text-ink-soft hover:text-ink",
              )}
            >
              {m.label}
              {m.value === "review" && comments.some((c) => c.kind === "issue" && !c.resolved) && (
                <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-bad align-middle" />
              )}
            </button>
          ))}
        </nav>

        <SaveBadge state={saveState} onRetry={() => void flush()} />
        <div className="flex items-center">
          <IconButton label="Undo" onClick={() => studio?.undo()} disabled={!studio}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton label="Redo" onClick={() => studio?.redo()} disabled={!studio}>
            <Redo2 size={16} />
          </IconButton>
          <span className="mx-1 h-5 w-px bg-line" />
          <IconButton label="Straighten the links" onClick={() => studio?.relayout()} disabled={!studio}>
            <Spline size={16} />
          </IconButton>
          <IconButton label="Download BPMN" onClick={() => void download("bpmn")} disabled={!studio}>
            <Download size={16} />
          </IconButton>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[316px_minmax(0,1fr)_344px]">
        <aside className="scroll-thin min-h-0 overflow-y-auto border-r border-line bg-surface">
          {editorApi && mode === "build" && <BuildPanel api={editorApi} />}
          {editorApi && mode === "review" && <ReviewPanel api={editorApi} />}
          {editorApi && mode === "analysis" && <AnalysisPanel api={editorApi} />}
        </aside>

        <section
          className="paper-grid relative min-h-0"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("application/x-stp-person")) e.preventDefault();
          }}
          onDrop={onDrop}
        >
          <div ref={hostRef} className="bpmn-host" />
          {!studio && !loadError && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-faint">
              <Spinner /> Opening the diagram…
            </div>
          )}
          {loadError && (
            <div className="absolute inset-0 flex items-center justify-center p-10 text-center text-[14px] text-bad">
              {loadError}
            </div>
          )}
          <div className="absolute bottom-4 left-4 flex items-center rounded-xl border border-line bg-surface p-0.5 shadow-[var(--shadow-card)]">
            <IconButton label="Zoom out" onClick={() => studio?.zoomBy(-0.15)}>
              <Minus size={15} />
            </IconButton>
            <IconButton label="Show the whole diagram" onClick={() => studio?.fit(true)}>
              <Maximize size={15} />
            </IconButton>
            <IconButton label="Zoom in" onClick={() => studio?.zoomBy(0.15)}>
              <Plus size={15} />
            </IconButton>
          </div>
          <Legend />
        </section>

        <aside className="scroll-thin min-h-0 overflow-y-auto border-l border-line bg-surface">
          {editorApi && <PropertiesPanel api={editorApi} />}
        </aside>
      </div>

      {draftOpen && editorApi && <DraftDialog api={editorApi} onClose={() => setDraftOpen(false)} />}
    </div>
  );
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error")
    return (
      <button type="button" onClick={onRetry} className="flex items-center gap-1.5 text-[12px] font-medium text-bad">
        <CloudOff size={14} /> Not saved, try again
      </button>
    );
  return (
    <span className="flex w-[104px] items-center justify-end gap-1.5 text-[12px] text-ink-faint">
      {state === "saved" ? (
        <>
          <Check size={13} /> Saved
        </>
      ) : (
        <>
          <Spinner className="h-3 w-3" /> Saving
        </>
      )}
    </span>
  );
}

/** Legend for what is missing in standard BPMN. */
function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <div className="absolute top-4 right-4 text-[11.5px]">
      {open ? (
        <div className="w-[250px] rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-card)]">
          <div className="mb-2 flex items-center justify-between">
            <span className="eyebrow">Legend</span>
            <button type="button" onClick={() => setOpen(false)} className="text-ink-faint hover:text-ink">
              hide
            </button>
          </div>
          <ul className="space-y-1.5 text-ink-soft">
            <li className="flex items-center gap-2">
              <span className="stp-badge">
                <i style={{ background: "var(--color-mid)" }} />
                25%
              </span>
              interest and time share from surveys
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-4 w-7 rounded border-[1.5px] border-dashed border-ink" /> hypothetical step
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block w-7 border-t-2 border-dashed border-warn" /> hypothetical link
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-4 w-7 rounded border-[1.5px] border-agent bg-[#e6f5f2]" /> done by an agent
            </li>
            <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1">
              {(["high", "mid", "low"] satisfies InterestBand[]).map((band) => (
                <span key={band} className="flex items-center gap-1">
                  <i className="inline-block h-2 w-2 rounded-full" style={{ background: INTEREST_COLOR[band] }} />
                  {INTEREST_LABEL[band]}
                </span>
              ))}
            </li>
          </ul>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-xl border border-line bg-surface px-3 py-1.5 text-ink-soft shadow-[var(--shadow-card)] hover:text-ink"
        >
          Legend
        </button>
      )}
    </div>
  );
}
