"use client";

import clsx from "clsx";
import { Bot, MessageSquareWarning, UserRound, Users } from "lucide-react";
import type { ReactNode } from "react";
import { AUTOMATION_LABEL, INTEREST_COLOR, SEVERITY_LABEL, interestBand } from "@/lib/labels";
import type { Person, Template } from "@/lib/types";
import { Chip, InterestChip, plural } from "./ui";

export type TaskT = Extract<Template, { kind: "task" }>;
export type RoleT = Extract<Template, { kind: "role" }>;
export type PersonT = Extract<Template, { kind: "person" }>;
export type BlockerT = Extract<Template, { kind: "blocker" }>;

export const peopleCount = (n: number) => `${n} ${plural(n, "person", "people")}`;

/** How a person is shown in the interface: real name and position. The model gets only the pseudonym. */
export function personLabel(p: Person | undefined): string {
  if (!p) return "Person not found";
  return p.position ? `${p.displayName} · ${p.position}` : p.displayName;
}

function CardShell({
  accent,
  children,
  className,
  ...rest
}: { accent?: string; children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={clsx(
        "relative overflow-hidden rounded-xl border border-line bg-surface py-2.5 pr-3 pl-3.5 text-left transition-colors",
        className,
      )}
    >
      {accent && <span className="absolute inset-y-0 left-0 w-1" style={{ background: accent }} />}
      {children}
    </div>
  );
}

export function TaskCard({ t, footer, ...rest }: { t: TaskT; footer?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const d = t.data;
  const performers = new Set(d.members.map((m) => m.personId)).size;
  const band = interestBand(d.metrics?.interest);
  return (
    <CardShell accent={band ? INTEREST_COLOR[band] : "var(--color-line)"} {...rest}>
      <div className="text-[13.5px] leading-snug font-medium">{t.title}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <InterestChip metrics={d.metrics} />
        {d.avgTimeShare != null && <Chip title="Average share of working time">{d.avgTimeShare}% of time</Chip>}
        <Chip title="How many people described this task">
          <UserRound size={11} />
          {performers}
        </Chip>
        {d.automation.level !== "none" && (
          <Chip tone="brand" title={d.automation.rationale}>
            <Bot size={11} />
            {AUTOMATION_LABEL[d.automation.level]}
          </Chip>
        )}
      </div>
      {footer}
    </CardShell>
  );
}

export function RoleCard({ t, footer, ...rest }: { t: RoleT; footer?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <CardShell accent="var(--color-brand)" {...rest}>
      <div className="flex items-start justify-between gap-2">
        <div className="text-[13.5px] leading-snug font-medium">{t.title}</div>
        <Chip tone="brand" className="shrink-0">
          <Users size={11} />
          {t.data.personIds.length}
        </Chip>
      </div>
      {t.data.summary && <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink-soft">{t.data.summary}</p>}
      <div className="mt-1.5 text-[11.5px] text-ink-faint">
        {t.data.taskTemplateIds.length} {plural(t.data.taskTemplateIds.length, "task", "tasks")}
        {t.data.positions.length > 0 && <> · {t.data.positions.slice(0, 2).join(", ")}</>}
      </div>
      {footer}
    </CardShell>
  );
}

export function PersonCard({
  t,
  person,
  footer,
  ...rest
}: { t: PersonT; person?: Person; footer?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const d = t.data;
  return (
    <CardShell {...rest}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="truncate text-[13.5px] font-medium">{person?.displayName ?? t.title}</div>
        <span className="shrink-0 font-mono text-[10.5px] text-ink-faint" title="What the model sees instead of the name">
          {t.title}
        </span>
      </div>
      <div className="truncate text-[12px] text-ink-soft">{d.position ?? "Position not given"}</div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        <InterestChip metrics={d.metrics} />
        {d.topTasks[0] && (
          <Chip title="The task that takes most of the time" className="max-w-full">
            <span className="truncate">
              {d.topTasks[0].share}% {d.topTasks[0].name}
            </span>
          </Chip>
        )}
      </div>
      {footer}
    </CardShell>
  );
}

export function BlockerCard({ t, footer, ...rest }: { t: BlockerT; footer?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const d = t.data;
  return (
    <CardShell accent={d.severity === "high" ? "var(--color-bad)" : d.severity === "medium" ? "var(--color-mid)" : "var(--color-line)"} {...rest}>
      <div className="flex items-start gap-1.5">
        <MessageSquareWarning size={14} className="mt-0.5 shrink-0 text-bad" />
        <div className="text-[13.5px] leading-snug font-medium">{t.title}</div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <Chip title="Working condition from the survey">{d.condition}</Chip>
        <Chip tone={d.severity === "high" ? "danger" : d.severity === "medium" ? "warn" : "neutral"}>
          severity: {SEVERITY_LABEL[d.severity]}
        </Chip>
        <Chip>
          <UserRound size={11} />
          {d.personIds.length}
        </Chip>
      </div>
      {d.quotes[0] && <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-ink-soft italic">“{d.quotes[0]}”</p>}
      {footer}
    </CardShell>
  );
}
