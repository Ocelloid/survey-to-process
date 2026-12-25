"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useFetch } from "@/lib/api";

/** The mark: event → step → gateway. A logo and a hint at what is inside. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size * 1.9} height={size} viewBox="0 0 76 40" fill="none" aria-hidden>
      <path d="M17 20h9M48 20h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9" cy="20" r="7" stroke="currentColor" strokeWidth="2.5" />
      <rect x="27" y="9" width="21" height="22" rx="5" fill="currentColor" />
      <path d="M65 10.5 74.5 20 65 29.5 55.5 20Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-brand">
      <Mark size={compact ? 20 : 24} />
      <span className={clsx("font-display text-[13px] leading-none font-medium tracking-tight text-ink", !compact && "hidden sm:inline")}>
        Survey<span className="text-ink-faint"> → </span>Process
      </span>
    </Link>
  );
}

const NAV = [
  { href: "/", label: "Diagrams", match: (p: string) => p === "/" || p.startsWith("/p/") },
  { href: "/surveys", label: "Surveys", match: (p: string) => p.startsWith("/surveys") },
  { href: "/prompts", label: "Prompts", match: (p: string) => p.startsWith("/prompts") },
];

const useAnswerSource = () => useFetch<{ mode: "live" | "recorded"; model: string }>("/api/status").data;

/** What cannot be done without an API key. Shown next to the button, so that it is known before the click. */
export function KeylessNote({ children }: { children: ReactNode }) {
  if (useAnswerSource()?.mode !== "recorded") return null;
  return <p className="text-[12px] leading-snug text-ink-faint">No API key is set. {children}</p>;
}

/** Tells where the answers come from, so that recorded ones are not taken for live ones. */
function AnswerSource() {
  const data = useAnswerSource();
  if (!data) return null;
  const recorded = data.mode === "recorded";
  return (
    <span
      title={
        recorded
          ? "No API key is set, so the app replays the answers recorded for the bundled sample"
          : "Answers come from this model"
      }
      className={clsx(
        "ml-2 hidden h-6 items-center rounded-full border px-2.5 font-mono text-[10.5px] md:inline-flex",
        recorded ? "border-warn/40 bg-[#fbf3df] text-[#7a5310]" : "border-line bg-surface text-ink-soft",
      )}
    >
      {recorded ? "recorded answers" : data.model}
    </span>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="paper-grid min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between gap-3 px-4 sm:px-6">
          <Brand />
          <nav className="flex items-center gap-0.5 sm:gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  "rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition-colors sm:px-3",
                  item.match(pathname) ? "bg-ink text-white" : "text-ink-soft hover:bg-paper-deep hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            ))}
            <AnswerSource />
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1180px] px-4 pt-8 pb-20 sm:px-6 sm:pt-10">{children}</main>
    </div>
  );
}

export function PageTitle({ eyebrow, title, lead, action }: { eyebrow: string; title: string; lead?: string; action?: ReactNode }) {
  return (
    <div className="rise mb-8 flex flex-wrap items-end justify-between gap-6">
      <div>
        <div className="eyebrow mb-2">{eyebrow}</div>
        <h1 className="font-display text-[30px] leading-[1.1] font-medium tracking-tight">{title}</h1>
        {lead && <p className="mt-3 max-w-[62ch] text-[14.5px] leading-relaxed text-ink-soft">{lead}</p>}
      </div>
      {action}
    </div>
  );
}
