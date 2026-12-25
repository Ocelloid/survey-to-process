"use client";

import { ArrowLeft, Check, Minus, Sparkles, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, useFetch, useJob } from "@/lib/api";
import type { Person, Template } from "@/lib/types";
import { KeylessNote, PageTitle } from "./Shell";
import { BlockerCard, PersonCard, RoleCard, TaskCard, peopleCount, type BlockerT, type PersonT, type RoleT, type TaskT } from "./templates";
import { Button, Chip, EmptyState, ErrorNote, JobProgress, Segmented, Spinner, plural } from "./ui";

type PersonRow = Person & {
  tasks: number;
  conditions: number;
  processed: { tasks: boolean; conditions: boolean };
};

type Detail = {
  survey: { id: string; name: string; organization: string | null; importedAt: string };
  persons: PersonRow[];
  templates: Template[];
};

type Tab = "people" | "roles" | "tasks" | "blockers";

export function SurveyDetail({ surveyId }: { surveyId: string }) {
  const router = useRouter();
  const detail = useFetch<Detail>(`/api/surveys/${surveyId}`);
  const job = useJob();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>("people");
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const persons = detail.data?.persons ?? [];
  const templates = detail.data?.templates ?? [];
  const roles = useMemo(() => templates.filter((t): t is RoleT => t.kind === "role"), [templates]);
  const tasks = useMemo(
    () =>
      templates
        .filter((t): t is TaskT => t.kind === "task")
        .sort((a, b) => b.data.members.length - a.data.members.length || (b.data.avgTimeShare ?? 0) - (a.data.avgTimeShare ?? 0)),
    [templates],
  );
  const blockers = useMemo(
    () =>
      templates
        .filter((t): t is BlockerT => t.kind === "blocker")
        .sort((a, b) => b.data.personIds.length - a.data.personIds.length),
    [templates],
  );
  const personTemplates = useMemo(() => new Map(templates.filter((t): t is PersonT => t.kind === "person").map((t) => [t.data.personId, t])), [templates]);

  // By default everyone who described their tasks is selected.
  useEffect(() => {
    if (detail.data && selected.size === 0) setSelected(new Set(detail.data.persons.filter((p) => p.hasTasks).map((p) => p.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data]);

  const chosen = persons.filter((p) => selected.has(p.id));
  const calls =
    chosen.filter((p) => p.hasTasks && !p.processed.tasks).length +
    chosen.filter((p) => p.hasConditions && !p.processed.conditions).length +
    1;

  async function extract(force: boolean) {
    setNotice(null);
    const state = await job.run(() =>
      api<{ jobId: string }>(`/api/surveys/${surveyId}/extract`, { body: { personIds: [...selected], force } }),
    );
    if (state.status === "done") {
      const r = state.result as { people: number; tasks: number; roles: number; blockers: number; failures: string[] };
      setNotice(
        `Done: ${peopleCount(r.people)} → ${r.roles} ${plural(r.roles, "role", "roles")}, ${r.tasks} ${plural(r.tasks, "task template", "task templates")}, ${r.blockers} ${plural(r.blockers, "blocker", "blockers")}.` +
          (r.failures.length ? ` Not processed: ${r.failures.length} (${r.failures[0]}).` : ""),
      );
      await detail.reload();
      setTab("roles");
    }
  }

  async function createProcess() {
    setCreating(true);
    const { process } = await api<{ process: { id: string } }>("/api/processes", {
      body: { name: "New process", surveyId },
    });
    router.push(`/p/${process.id}?draft=1`);
  }

  if (detail.error) return <ErrorNote>{detail.error}</ErrorNote>;
  if (!detail.data) return <Spinner className="text-ink-faint" />;

  const allSelected = persons.filter((p) => p.hasTasks).every((p) => selected.has(p.id));

  return (
    <>
      <Link href="/surveys" className="mb-5 inline-flex items-center gap-1.5 text-[13px] text-ink-faint hover:text-ink">
        <ArrowLeft size={14} /> All surveys
      </Link>
      <PageTitle
        eyebrow={detail.data.survey.organization ?? "Survey"}
        title={detail.data.survey.name}
        lead={`${peopleCount(persons.length)} answered. Processing turns their answers into a library of templates: tasks, roles and blockers.`}
        action={
          templates.length > 0 && (
            <Button variant="primary" onClick={createProcess} disabled={creating} icon={creating ? <Spinner /> : <Workflow size={15} />}>
              Build a diagram from this survey
            </Button>
          )
        }
      />

      <div className="rise mb-8 rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-[60ch]">
            <div className="text-[14.5px] font-medium">
              {templates.length ? "Templates are ready" : "No templates yet"}
            </div>
            <p className="mt-1 text-[13px] leading-snug text-ink-soft">
              {peopleCount(chosen.length)} selected. This takes {calls} model {plural(calls, "call", "calls")}: one
              per unprocessed questionnaire and one to merge them. Answers that are already processed are not sent again, and
              everyone processed so far stays in the library.
            </p>
            <div className="mt-1.5">
              <KeylessNote>Only the bundled sample can be processed, with everyone selected.</KeylessNote>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {templates.length > 0 && (
              <Button onClick={() => extract(true)} disabled={job.running || chosen.length === 0}>
                Process again
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => extract(false)}
              disabled={job.running || chosen.length === 0}
              icon={job.running ? <Spinner /> : <Sparkles size={15} />}
            >
              {templates.length ? "Update templates" : "Build templates"}
            </Button>
          </div>
        </div>
        {(job.running || job.job) && (
          <div className="mt-4">
            <JobProgress job={job.job} running={job.running} />
          </div>
        )}
        {notice && <p className="mt-3 text-[13px] text-brand-deep">{notice}</p>}
      </div>

      <div className="mb-4 max-w-[640px]">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "people", label: `People · ${persons.length}` },
            { value: "roles", label: `Roles · ${roles.length}` },
            { value: "tasks", label: `Tasks · ${tasks.length}` },
            { value: "blockers", label: `Blockers · ${blockers.length}` },
          ]}
        />
      </div>

      {tab === "people" && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-line text-[11.5px] text-ink-faint">
                <th className="w-10 px-4 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select everyone"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(persons.filter((p) => p.hasTasks).map((p) => p.id)))
                    }
                  />
                </th>
                <th className="px-2 py-2.5 font-medium">Employee</th>
                <th className="px-3 py-2.5 font-medium">Position</th>
                <th className="px-3 py-2.5 font-medium">Level</th>
                <th className="px-3 py-2.5 font-medium">The model sees</th>
                <th className="px-3 py-2.5 text-center font-medium">Tasks</th>
                <th className="px-3 py-2.5 text-center font-medium">Conditions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {persons.map((p) => (
                <tr key={p.id} className="hover:bg-paper">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Select: ${p.displayName}`}
                      disabled={!p.hasTasks}
                      checked={selected.has(p.id)}
                      onChange={() => {
                        const next = new Set(selected);
                        if (next.has(p.id)) next.delete(p.id);
                        else next.add(p.id);
                        setSelected(next);
                      }}
                    />
                  </td>
                  <td className="px-2 py-2 font-medium whitespace-nowrap">{p.displayName}</td>
                  <td className="max-w-[260px] truncate px-3 py-2 text-ink-soft" title={p.position ?? undefined}>
                    {p.position ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-ink-soft">{p.level ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap text-ink-faint">{p.pseudonym}</td>
                  <td className="px-3 py-2 text-center">
                    <SurveyMark has={p.hasTasks} done={p.processed.tasks} detail={String(p.tasks)} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <SurveyMark has={p.hasConditions} done={p.processed.conditions} detail={String(p.conditions)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab !== "people" && templates.length === 0 && (
        <EmptyState title="No templates yet">Press “Build templates” and the library will appear here.</EmptyState>
      )}

      {tab === "roles" && roles.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {roles.map((r) => (
            <div key={r.id} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-[15px] leading-snug font-medium">{r.title}</h3>
                <Chip tone="brand">{peopleCount(r.data.personIds.length)}</Chip>
              </div>
              {r.data.summary && <p className="mt-2 text-[13px] leading-snug text-ink-soft">{r.data.summary}</p>}
              <div className="eyebrow mt-4 mb-1.5">Tasks of the role</div>
              <ul className="space-y-1 text-[13px]">
                {r.data.taskTemplateIds.slice(0, 7).map((id) => {
                  const t = tasks.find((x) => x.id === id);
                  return t ? (
                    <li key={id} className="flex items-baseline justify-between gap-3">
                      <span className="truncate">{t.title}</span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-faint">{t.data.avgTimeShare ?? "–"}%</span>
                    </li>
                  ) : null;
                })}
              </ul>
              {r.data.divergences.length > 0 && (
                <>
                  <div className="eyebrow mt-4 mb-1.5">Differences inside the role</div>
                  <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-snug text-ink-soft">
                    {r.data.divergences.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "tasks" && tasks.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {tasks.map((t) => (
            <TaskCard
              key={t.id}
              t={t}
              footer={<p className="mt-1.5 line-clamp-3 text-[12px] leading-snug text-ink-soft">{t.data.summary}</p>}
            />
          ))}
        </div>
      )}

      {tab === "blockers" && blockers.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {blockers.map((t) => (
            <BlockerCard key={t.id} t={t} />
          ))}
        </div>
      )}

      {tab === "people" && personTemplates.size > 0 && (
        <>
          <h3 className="mt-10 mb-3 font-display text-[15px] font-medium">People cards</h3>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {persons
              .filter((p) => personTemplates.has(p.id))
              .map((p) => (
                <PersonCard key={p.id} t={personTemplates.get(p.id)!} person={p} />
              ))}
          </div>
        </>
      )}
    </>
  );
}

function SurveyMark({ has, done, detail }: { has: boolean; done: boolean; detail?: string }) {
  if (!has)
    return (
      <span className="inline-flex text-ink-faint/60" title="Not answered">
        <Minus size={14} />
      </span>
    );
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11.5px] ${done ? "text-ok" : "text-ink-faint"}`}
      title={done ? "Answers processed" : "Answered, not processed yet"}
    >
      <Check size={14} />
      {detail && <span className="font-mono text-ink-faint">{detail}</span>}
    </span>
  );
}
