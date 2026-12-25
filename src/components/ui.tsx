"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { INTEREST_COLOR, INTEREST_LABEL, interestBand } from "@/lib/labels";
import type { JobState, Metrics } from "@/lib/types";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md";
  icon?: ReactNode;
};

export function Button({ variant = "outline", size = "md", icon, className, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-45",
        size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-9 px-3.5 text-[13.5px]",
        variant === "primary" && "bg-brand text-white hover:bg-brand-deep",
        variant === "outline" && "border border-line bg-surface text-ink hover:border-ink-faint",
        variant === "ghost" && "text-ink-soft hover:bg-paper-deep hover:text-ink",
        variant === "danger" && "border border-bad/40 bg-surface text-bad hover:bg-bad hover:text-white",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...rest}
      title={label}
      aria-label={label}
      className={clsx(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-40",
        active ? "bg-ink text-white" : "text-ink-soft hover:bg-paper-deep hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/**
 * A caption above a field. For a single input it is a real <label>;
 * for a set of buttons (`group`) it is a named group, so the caption does not stick to the first button.
 */
export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  const body = (
    <>
      <span className="mb-1 block text-[12px] font-medium text-ink-soft">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] leading-snug text-ink-faint">{hint}</span>}
    </>
  );
  return group ? (
    <div role="group" aria-label={label}>
      {body}
    </div>
  ) : (
    <label className="block">{body}</label>
  );
}

const inputClass =
  "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink placeholder:text-ink-faint/70 focus:border-brand focus:outline-none";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(inputClass, props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx(inputClass, "resize-y leading-snug", props.className)} />;
}

export function Select({
  value,
  onChange,
  options,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  className?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={clsx(inputClass, "pr-7", className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** A switch between several options. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T | undefined;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  size?: "sm" | "md";
}) {
  return (
    <div className="flex rounded-lg border border-line bg-paper p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx(
            "flex flex-1 items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
            size === "sm" ? "h-6 px-2 text-[11.5px]" : "h-7 px-2.5 text-[12.5px]",
            value === o.value ? "bg-surface text-ink shadow-sm" : "text-ink-faint hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  children,
  color,
  tone = "neutral",
  title,
  className,
}: {
  children: ReactNode;
  color?: string;
  tone?: "neutral" | "brand" | "warn" | "danger";
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex h-[20px] items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium leading-none whitespace-nowrap",
        tone === "neutral" && "border-line bg-surface text-ink-soft",
        tone === "brand" && "border-brand-line bg-brand-soft text-brand-deep",
        tone === "warn" && "border-warn/40 bg-[#fbf3df] text-[#7a5310]",
        tone === "danger" && "border-bad/40 bg-[#fbe9e5] text-[#9a3523]",
        className,
      )}
    >
      {color && <i className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
      {children}
    </span>
  );
}

export function InterestChip({ metrics }: { metrics: Metrics | null | undefined }) {
  const band = interestBand(metrics?.interest);
  if (!metrics || !band) return null;
  return (
    <Chip color={INTEREST_COLOR[band]} title={`Interest ${metrics.interest} of 5, average weighted by time share`}>
      {INTEREST_LABEL[band]}
    </Chip>
  );
}

/** Average difficulty and interest on the 1–5 scale of the survey. */
export function MetricBars({ metrics }: { metrics: Metrics }) {
  const band = interestBand(metrics.interest) ?? "mid";
  const rows = [
    { label: "Difficulty", value: metrics.difficulty, color: "var(--color-brand)" },
    { label: "Interest", value: metrics.interest, color: INTEREST_COLOR[band] },
  ];
  return (
    <div className="grid gap-1">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-2">
          <span className="w-[64px] shrink-0 text-[11.5px] text-ink-soft">{row.label}</span>
          <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-paper-deep">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${row.value * 20}%`, background: row.color }} />
          </span>
          <span className="w-10 text-right font-mono text-[11px] tabular-nums text-ink">{row.value.toFixed(1)}/5</span>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={clsx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)}
      aria-hidden
    />
  );
}

export function Modal({
  title,
  eyebrow,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-ink/35 p-3 backdrop-blur-[2px] sm:p-6"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={clsx(
          "rise flex max-h-[calc(100dvh-24px)] w-full min-w-0 flex-col rounded-2xl border border-line bg-surface shadow-[var(--shadow-pop)] sm:max-h-[calc(100dvh-48px)]",
          wide ? "max-w-[980px]" : "max-w-[560px]",
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line-soft px-4 pt-5 pb-4 sm:px-6">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
            <h2 className="font-display text-[17px] leading-tight font-medium">{title}</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft px-4 py-3.5 sm:px-6">{footer}</div>
        )}
      </div>
    </div>
  );
}

/** Progress of a background job: bar, current action, error. */
export function JobProgress({ job, running }: { job: JobState | null; running: boolean }) {
  if (!job && !running) return null;
  if (job?.status === "error") {
    return (
      <div className="rounded-lg border border-bad/40 bg-[#fbe9e5] px-3 py-2 text-[12.5px] leading-snug text-[#8a2f1f]">
        {job.error ?? "The job failed"}
      </div>
    );
  }
  if (job?.status === "done") return null;
  const known = job && job.total > 1;
  const pct = known ? Math.round((job.done / job.total) * 100) : 0;
  return (
    <div className="rounded-lg border border-line bg-paper px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-3 text-[12.5px]">
        <span className="flex min-w-0 items-center gap-2 text-ink-soft">
          <Spinner className="h-3 w-3 shrink-0 text-brand" />
          <span className="truncate">{job?.message ?? "Starting…"}</span>
        </span>
        {known && (
          <span className="shrink-0 font-mono text-[11px] text-ink-faint tabular-nums">
            {job.done}/{job.total}
          </span>
        )}
      </div>
      <div className="relative h-1 overflow-hidden rounded-full bg-paper-deep">
        {known ? (
          <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${pct}%` }} />
        ) : (
          <div className="absolute inset-y-0 w-1/3 rounded-full bg-brand" style={{ animation: "indeterminate 1.4s ease-in-out infinite" }} />
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-5 py-6 text-center">
      <div className="text-[13.5px] font-medium text-ink">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-[42ch] text-[12.5px] leading-snug text-ink-faint">{children}</div>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-bad/40 bg-[#fbe9e5] px-3 py-2 text-[12.5px] leading-snug text-[#8a2f1f]">
      {children}
    </div>
  );
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
