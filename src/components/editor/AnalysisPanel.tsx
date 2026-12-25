"use client";

import { AlertTriangle, Bot, Cpu, GitMerge, Maximize2, Scissors, ShieldAlert, Sparkles, Unplug } from "lucide-react";
import { useState } from "react";
import { api, useJob } from "@/lib/api";
import type { Recommendation } from "@/lib/types";
import { KeylessNote } from "../Shell";
import { Button, Chip, EmptyState, JobProgress, Spinner, formatDate } from "../ui";
import type { EditorApi } from "./Editor";
import { kindOf } from "./studio";

const TYPE: Record<Recommendation["type"], { label: string; icon: React.ReactNode; tone: string }> = {
  merge_roles: { label: "Merge roles", icon: <GitMerge size={14} />, tone: "text-brand" },
  extend_role: { label: "Extend the role", icon: <Maximize2 size={14} />, tone: "text-brand" },
  split_role: { label: "Split the role", icon: <Scissors size={14} />, tone: "text-brand" },
  automate: { label: "Hand over to a system", icon: <Cpu size={14} />, tone: "text-system" },
  agent: { label: "Hand over to an agent", icon: <Bot size={14} />, tone: "text-agent" },
  bottleneck: { label: "Bottleneck", icon: <AlertTriangle size={14} />, tone: "text-warn" },
  risk: { label: "Risk for people", icon: <ShieldAlert size={14} />, tone: "text-bad" },
  gap: { label: "Gap in the diagram", icon: <Unplug size={14} />, tone: "text-warn" },
};

const CONFIDENCE = {
  high: { label: "from survey data", tone: "brand" as const },
  medium: { label: "from the diagram's structure", tone: "neutral" as const },
  low: { label: "hypothesis", tone: "warn" as const },
};

/**
 * Analysis before scaling the process: which roles to merge or extend,
 * what to hand over to systems and agents, where the bottlenecks and the risks for people are.
 */
export function AnalysisPanel({ api: ed }: { api: EditorApi }) {
  const job = useJob();
  const analysis = ed.process.meta.analysis ?? null;
  const [active, setActive] = useState<string | null>(null);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const stale = analysis ? new Date(ed.process.updatedAt).getTime() - new Date(analysis.createdAt).getTime() > 5000 : false;

  async function run() {
    await ed.flush();
    const state = await job.run(() => api<{ jobId: string }>(`/api/processes/${ed.process.id}/analysis`, { body: {} }));
    if (state.status === "done") {
      setApplied(new Set());
      await ed.reloadProcess();
    }
  }

  function show(rec: Recommendation, scroll: boolean) {
    setActive(rec.id);
    ed.studio.focus(rec.elementIds, scroll);
  }

  /** Applies a “hand over” recommendation: changes the executor of the steps it points to. */
  function apply(rec: Recommendation) {
    const executor = rec.type === "agent" ? "agent" : "system";
    let changed = 0;
    for (const id of rec.elementIds) {
      const el = ed.studio.element(id);
      if (el && kindOf(el) === "step") {
        ed.studio.setExecutor(el, executor);
        changed++;
      }
    }
    if (changed) setApplied(new Set(applied).add(rec.id));
  }

  return (
    <div className="space-y-4 p-3">
      <div>
        <h2 className="font-display text-[15px] font-medium">Analysis before scaling</h2>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
          The model reads the diagram together with the survey data: time share, ratings, blockers and number of performers,
          and suggests what to change before the process grows.
        </p>
      </div>

      <div>
        <Button variant="primary" onClick={run} disabled={job.running} icon={job.running ? <Spinner /> : <Sparkles size={15} />}>
          {analysis ? "Analyse again" : "Run the analysis"}
        </Button>
        {analysis && <div className="mt-1.5 text-[11.5px] text-ink-faint">Last analysis: {formatDate(analysis.createdAt)}</div>}
      </div>
      <KeylessNote>Only the sample can be analysed, while its steps and links stay as drafted.</KeylessNote>
      <JobProgress job={job.job} running={job.running} />

      {!analysis && !job.running && (
        <EmptyState title="No analysis yet">
          The more survey data the diagram carries (steps from templates, assigned people), the more precise the recommendations.
        </EmptyState>
      )}

      {analysis && (
        <>
          {stale && (
            <p className="rounded-lg border border-warn/40 bg-[#fbf3df] px-3 py-2 text-[12.5px] leading-snug text-[#7a5310]">
              The diagram has changed since the analysis, so recommendations may refer to its earlier state.
            </p>
          )}
          <p className="rounded-xl bg-paper px-3.5 py-3 text-[13px] leading-relaxed text-ink">{analysis.summary}</p>

          <div className="space-y-2">
            {analysis.recommendations.map((rec) => {
              const t = TYPE[rec.type];
              const conf = CONFIDENCE[rec.confidence];
              const canApply = (rec.type === "agent" || rec.type === "automate") && rec.elementIds.some((id) => kindOf(ed.studio.element(id)) === "step");
              const isActive = active === rec.id;
              return (
                <article
                  key={rec.id}
                  onMouseEnter={() => ed.studio.focus(rec.elementIds, false)}
                  onMouseLeave={() => ed.studio.focus(isActive ? rec.elementIds : [], false)}
                  className={`rounded-xl border bg-surface transition-colors ${isActive ? "border-brand shadow-[var(--shadow-card)]" : "border-line hover:border-ink-faint"}`}
                >
                  <button type="button" onClick={() => show(rec, true)} className="block w-full px-3 pt-2.5 pb-2 text-left">
                    <div className={`flex items-center gap-1.5 text-[11.5px] font-medium ${t.tone}`}>
                      {t.icon}
                      {t.label}
                    </div>
                    <div className="mt-1 text-[13.5px] leading-snug font-medium">{rec.title}</div>
                    <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">{rec.rationale}</p>
                    {isActive && (
                      <p className="mt-2 border-l-2 border-brand-line pl-2 text-[12.5px] leading-snug text-ink">
                        <span className="text-ink-faint">Effect: </span>
                        {rec.expectedEffect}
                      </p>
                    )}
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
                    <Chip tone={conf.tone}>{conf.label}</Chip>
                    {canApply &&
                      (applied.has(rec.id) ? (
                        <span className="text-[12px] font-medium text-ok">Applied</span>
                      ) : (
                        <Button size="sm" onClick={() => apply(rec)}>
                          {rec.type === "agent" ? "Assign an agent" : "Assign a system"}
                        </Button>
                      ))}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
