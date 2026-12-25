"use client";

import { Check, Copy, ExternalLink, Link2, Lock, Unlock } from "lucide-react";
import { useMemo, useState } from "react";
import { api, useFetch } from "@/lib/api";
import { Button, EmptyState, Segmented, Spinner, Textarea, formatDate, plural } from "../ui";
import type { EditorApi } from "./Editor";
import { CommentItem } from "./PropertiesPanel";
import { kindOf } from "./studio";

type Review = { id: string; title: string; createdAt: string; closedAt: string | null };

/**
 * Review with colleagues: the author shares a link, colleagues walk through the diagram step by step
 * and mark what is right and what is not. Their remarks show up on the diagram, which can be edited at once.
 */
export function ReviewPanel({ api: ed }: { api: EditorApi }) {
  const reviews = useFetch<{ reviews: Review[] }>(`/api/processes/${ed.process.id}/reviews`);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const steps = useMemo(
    () => ed.studio.all().filter((e) => kindOf(e) === "step"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ed.studio, ed.rev],
  );
  const stepIds = new Set(steps.map((s) => s.id));
  const open = ed.comments.filter((c) => !c.resolved);
  const confirmed = new Set(open.filter((c) => c.kind === "ok" && c.elementId && stepIds.has(c.elementId)).map((c) => c.elementId));
  const disputed = new Set(open.filter((c) => c.kind === "issue" && c.elementId && stepIds.has(c.elementId)).map((c) => c.elementId));
  const reviewers = new Set(ed.comments.filter((c) => c.reviewId).map((c) => c.author));

  const shown = (filter === "open" ? open : ed.comments).filter((c) => filter === "all" || c.kind !== "ok");
  const elementName = (id: string | null) => {
    if (!id) return "The whole diagram";
    const el = ed.studio.element(id);
    if (!el) return "The element was deleted";
    return el.businessObject.name || el.businessObject.text || "Untitled";
  };

  async function createLink() {
    setCreating(true);
    await ed.flush();
    await api(`/api/processes/${ed.process.id}/reviews`, { body: {} });
    await reviews.reload();
    setCreating(false);
  }

  const linkOf = (id: string) => `${window.location.origin}/r/${id}`;

  async function copy(id: string) {
    await navigator.clipboard.writeText(linkOf(id));
    setCopied(id);
    setTimeout(() => setCopied(null), 1600);
  }

  async function addNote() {
    if (!note.trim()) return;
    await api(`/api/processes/${ed.process.id}/comments`, { body: { elementId: ed.selected?.id ?? null, text: note } });
    setNote("");
    await ed.reloadComments();
  }

  return (
    <div className="space-y-5 p-3">
      <div>
        <h2 className="font-display text-[15px] font-medium">Review with colleagues</h2>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
          A colleague opens the link without an account, walks through the process step by step and marks what is right and what is not.
          Remarks appear on the diagram; edit it right away and colleagues will see the update.
        </p>
      </div>

      <div className="rounded-xl border border-line bg-paper p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">Links</span>
          <Button size="sm" variant="primary" onClick={createLink} disabled={creating} icon={creating ? <Spinner className="h-3 w-3" /> : <Link2 size={13} />}>
            New link
          </Button>
        </div>
        {reviews.data?.reviews.length === 0 && <p className="text-[12.5px] text-ink-faint">No links yet.</p>}
        <ul className="space-y-1.5">
          {reviews.data?.reviews.map((r) => (
            <li key={r.id} className={`rounded-lg border border-line bg-surface px-2.5 py-2 ${r.closedAt ? "opacity-55" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11.5px] text-ink-soft">/r/{r.id}</span>
                <span className="shrink-0 text-[11px] text-ink-faint">{formatDate(r.createdAt)}</span>
              </div>
              <div className="mt-1.5 flex items-center gap-3 text-[12px]">
                {!r.closedAt && (
                  <>
                    <button type="button" onClick={() => copy(r.id)} className="flex items-center gap-1 font-medium text-brand hover:underline">
                      {copied === r.id ? <Check size={12} /> : <Copy size={12} />}
                      {copied === r.id ? "Copied" : "Copy"}
                    </button>
                    <a href={`/r/${r.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-ink-soft hover:text-ink">
                      <ExternalLink size={12} /> Open
                    </a>
                  </>
                )}
                <button
                  type="button"
                  className="ml-auto flex items-center gap-1 text-ink-faint hover:text-ink"
                  onClick={async () => {
                    await api(`/api/reviews/${r.id}`, { method: "PATCH", body: { closed: !r.closedAt } });
                    await reviews.reload();
                  }}
                >
                  {r.closedAt ? <Unlock size={12} /> : <Lock size={12} />}
                  {r.closedAt ? "Reopen" : "Close"}
                </button>
              </div>
            </li>
          ))}
        </ul>
        {typeof window !== "undefined" && /localhost|127\.0\.0\.1/.test(window.location.host) && (reviews.data?.reviews.length ?? 0) > 0 && (
          <p className="mt-2 text-[11.5px] leading-snug text-ink-faint">
            You opened the app on localhost. For the link to work on other computers, start the app with{" "}
            <code className="whitespace-nowrap text-ink-soft">pnpm dev --hostname 0.0.0.0</code>, open it by the network address of this
            machine and copy the link from there. Anyone on that network can then open the whole app.
          </p>
        )}
      </div>

      <div>
        <div className="eyebrow mb-2">Progress</div>
        <div className="grid grid-cols-3 gap-2 font-mono">
          <Counter value={confirmed.size} of={steps.length} label="steps confirmed" tone="ok" />
          <Counter value={disputed.size} label="with remarks" tone={disputed.size ? "bad" : "none"} />
          <Counter value={reviewers.size} label={plural(reviewers.size, "colleague", "colleagues")} tone="none" />
        </div>
        {steps.length > 0 && (
          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-paper-deep">
            <div className="bg-ok" style={{ width: `${(confirmed.size / steps.length) * 100}%` }} />
            <div className="bg-bad" style={{ width: `${(disputed.size / steps.length) * 100}%` }} />
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="eyebrow">Comments</span>
          <div className="w-[170px]">
            <Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: "open", label: "Remarks" }, { value: "all", label: "All" }]} />
          </div>
        </div>
        {shown.length === 0 ? (
          <EmptyState title={filter === "open" ? "No open remarks" : "No comments yet"}>
            Share the link with colleagues: their marks appear here within seconds.
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {groupByElement(shown).map(([elementId, list]) => (
              <div key={elementId ?? "process"}>
                <button
                  type="button"
                  className="mb-1 block w-full truncate text-left text-[12.5px] font-medium hover:text-brand"
                  onClick={() => elementId && (ed.studio.select(elementId), ed.studio.focus([elementId]))}
                >
                  {elementName(elementId)}
                </button>
                <div className="space-y-1.5">
                  {list.map((c) => (
                    <CommentItem
                      key={c.id}
                      c={c}
                      onChanged={ed.reloadComments}
                      onFocus={() => c.elementId && (ed.studio.select(c.elementId), ed.studio.focus([c.elementId]))}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="eyebrow mb-2">Author's note</div>
        <Textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={ed.selected ? `To “${elementName(ed.selected.id)}”` : "To the whole diagram, or select an element"}
        />
        <Button size="sm" className="mt-2" onClick={addNote} disabled={!note.trim()}>
          Add a note
        </Button>
      </div>
    </div>
  );
}

function groupByElement<T extends { elementId: string | null }>(items: T[]): Array<[string | null, T[]]> {
  const map = new Map<string | null, T[]>();
  for (const item of items) (map.get(item.elementId) ?? map.set(item.elementId, []).get(item.elementId)!).push(item);
  return [...map.entries()];
}

function Counter({ value, of, label, tone }: { value: number; of?: number; label: string; tone: "ok" | "bad" | "none" }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-2.5 py-2">
      <div className={`text-[19px] leading-none font-semibold tabular-nums ${tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : "text-ink"}`}>
        {value}
        {of != null && <span className="text-[12px] font-normal text-ink-faint">/{of}</span>}
      </div>
      <div className="mt-1 font-sans text-[10.5px] leading-tight text-ink-faint">{label}</div>
    </div>
  );
}
