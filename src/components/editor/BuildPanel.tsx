"use client";

import {
  ArrowRightLeft,
  BoxSelect,
  Circle,
  CircleDot,
  Diamond,
  FileText,
  GripVertical,
  Plus,
  Rows3,
  Search,
  Sparkles,
  Square,
  StickyNote,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { readRoleProps, readStepProps, stepPropsToAttrs } from "@/lib/bpmn/extension";
import { useFetch } from "@/lib/api";
import { stepPropsFromTemplate } from "@/lib/template-props";
import {
  BlockerCard,
  PersonCard,
  RoleCard,
  TaskCard,
  peopleCount,
  type BlockerT,
  type PersonT,
  type RoleT,
  type TaskT,
} from "../templates";
import { Button, EmptyState, Input, Segmented, Select } from "../ui";
import type { EditorApi } from "./Editor";
import { kindOf, type PaletteKind } from "./studio";

type Tab = "elements" | "library";
type LibTab = "roles" | "tasks" | "people" | "blockers";

const PALETTE: Array<{ kind: PaletteKind; label: string; hint: string; icon: React.ReactNode }> = [
  { kind: "step", label: "Step", hint: "Work that someone does", icon: <Square size={17} /> },
  { kind: "xor", label: "Decision", hint: "The process takes one of several paths", icon: <Diamond size={17} /> },
  { kind: "and", label: "Parallel", hint: "Several paths at the same time", icon: <Plus size={17} /> },
  { kind: "start", label: "Start", hint: "What starts the process", icon: <Circle size={17} /> },
  { kind: "end", label: "End", hint: "How the process ends", icon: <CircleDot size={17} /> },
  { kind: "data", label: "Document", hint: "What is passed between steps", icon: <FileText size={17} /> },
  { kind: "note", label: "Note", hint: "A comment on a step or a role", icon: <StickyNote size={17} /> },
];

export function BuildPanel({ api: ed }: { api: EditorApi }) {
  const [chosen, setChosen] = useState<Tab | null>(null);
  // The library loads after the diagram, so the default is worked out on every render.
  const tab = chosen ?? (ed.library?.templates.length ? "library" : "elements");
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-soft p-3">
        <Segmented<Tab>
          value={tab}
          onChange={setChosen}
          options={[
            { value: "elements", label: "Elements" },
            { value: "library", label: "From surveys" },
          ]}
        />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "elements" ? <Elements ed={ed} /> : <LibraryView ed={ed} />}
      </div>
    </div>
  );
}

function Elements({ ed }: { ed: EditorApi }) {
  const { studio } = ed;
  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow mb-2">Drag onto the diagram</div>
        <div className="grid grid-cols-2 gap-1.5">
          {PALETTE.map((item) => (
            <div
              key={item.kind}
              role="button"
              tabIndex={0}
              draggable
              title={item.hint}
              onDragStart={(e) => {
                e.preventDefault();
                studio.startCreate(e.nativeEvent, item.kind);
              }}
              onClick={(e) => studio.startCreate(e.nativeEvent, item.kind)}
              className="flex cursor-grab items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] font-medium transition-colors select-none hover:border-brand hover:bg-brand-soft active:cursor-grabbing"
            >
              <span className="text-brand">{item.icon}</span>
              {item.label}
            </div>
          ))}
          <button
            type="button"
            title="A lane: who does the steps"
            onClick={() => studio.addRole({ name: `Role ${studio.lanes().length + 1}` })}
            className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-left text-[13px] font-medium transition-colors hover:border-brand hover:bg-brand-soft"
          >
            <span className="text-brand">
              <Rows3 size={17} />
            </span>
            Role
          </button>
        </div>
      </div>

      <div>
        <div className="eyebrow mb-2">Tools</div>
        <div className="grid grid-cols-2 gap-1.5">
          <ToolButton icon={<ArrowRightLeft size={15} />} label="Connect" onClick={(e) => studio.activateTool("connect", e)} />
          <ToolButton icon={<BoxSelect size={15} />} label="Select" onClick={(e) => studio.activateTool("lasso", e)} />
        </div>
      </div>

      <div className="rounded-xl border border-line bg-paper p-3.5">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <Sparkles size={15} className="text-brand" /> Draft by the model
        </div>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
          Builds a diagram from the survey templates or from your own description. The order of steps is a hypothesis: colleagues
          check it in “Review”.
        </p>
        <Button size="sm" variant="primary" className="mt-3" onClick={ed.openDraft}>
          Build a draft
        </Button>
      </div>

      <ul className="space-y-1.5 text-[12px] leading-snug text-ink-faint">
        <li>Click an element to see its parameters on the right.</li>
        <li>Drag the arrow in an element's menu to connect it to the next step.</li>
        <li>Double-click an element to rename it.</li>
      </ul>
    </div>
  );
}

function ToolButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: (e: MouseEvent) => void }) {
  return (
    <button
      type="button"
      onClick={(e) => onClick(e.nativeEvent)}
      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-ink-soft hover:border-ink-faint hover:text-ink"
    >
      {icon}
      {label}
    </button>
  );
}

function LibraryView({ ed }: { ed: EditorApi }) {
  const { studio, library, rev } = ed;
  const [libTab, setLibTab] = useState<LibTab>("roles");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [withTasks, setWithTasks] = useState(true);
  const surveys = useFetch<{ surveys: Array<{ id: string; name: string; templates: number }> }>(library ? null : "/api/surveys");

  const templates = library?.templates ?? [];
  const roles = useMemo(() => templates.filter((t): t is RoleT => t.kind === "role"), [templates]);
  const tasks = useMemo(() => templates.filter((t): t is TaskT => t.kind === "task"), [templates]);
  const people = useMemo(() => templates.filter((t): t is PersonT => t.kind === "person"), [templates]);
  const blockers = useMemo(() => templates.filter((t): t is BlockerT => t.kind === "blocker"), [templates]);

  // What is already on the diagram, so that one template is not placed twice by accident.
  const used = useMemo(() => {
    const steps = new Map<string, number>();
    const lanes = new Set<string>();
    const assigned = new Set<string>();
    for (const el of studio.all()) {
      const kind = kindOf(el);
      if (kind === "step") {
        const id = readStepProps(el.businessObject).templateId;
        if (id) steps.set(id, (steps.get(id) ?? 0) + 1);
      }
      if (kind === "role") {
        const role = readRoleProps(el.businessObject);
        if (role.roleTemplateId) lanes.add(role.roleTemplateId);
        role.assignees.forEach((id) => assigned.add(id));
      }
    }
    return { steps, lanes, assigned };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio, rev]);

  if (!library) {
    return (
      <EmptyState title="No survey connected">
        Choose a loaded survey and its templates will appear here.
        <div className="mt-3 space-y-2">
          {surveys.data?.surveys.length ? (
            <Select
              value=""
              onChange={(id) => id && void ed.setSurvey(id)}
              options={[{ value: "", label: "Choose a survey…" }, ...surveys.data.surveys.map((s) => ({ value: s.id, label: s.name }))]}
            />
          ) : null}
          <Link href="/surveys" className="block text-[12.5px] font-medium text-brand hover:underline">
            Go to surveys
          </Link>
        </div>
      </EmptyState>
    );
  }

  if (!templates.length) {
    return (
      <EmptyState title="No templates yet">
        “{library.survey.name}” is connected, but its answers have not been processed yet.
        <Link href={`/surveys/${library.survey.id}`} className="mt-2 block text-[12.5px] font-medium text-brand hover:underline">
          Build templates
        </Link>
      </EmptyState>
    );
  }

  const q = query.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);

  function addRole(role: RoleT) {
    const steps = withTasks
      ? role.data.taskTemplateIds
          .map((id) => tasks.find((t) => t.id === id))
          .filter((t): t is TaskT => Boolean(t))
          .slice(0, 6)
          .map((t) => ({ name: t.title, attrs: stepPropsToAttrs(stepPropsFromTemplate(t)) }))
      : [];
    studio.addRole({
      name: role.title,
      role: { roleTemplateId: role.id, assignees: role.data.personIds, headcount: role.data.personIds.length },
      steps,
    });
  }

  function assign(personId: string) {
    const sel = ed.selected;
    const role = sel ? (kindOf(sel) === "role" ? sel : studio.roleOf(sel)) : null;
    if (!role) return;
    const current = readRoleProps(role.businessObject).assignees;
    if (!current.includes(personId)) studio.setRoleProps(role, { assignees: [...current, personId] });
  }

  const selectedRole = ed.selected ? (kindOf(ed.selected) === "role" ? ed.selected : studio.roleOf(ed.selected)) : null;

  return (
    <div className="space-y-3">
      <div className="text-[12px] leading-snug text-ink-faint">
        <span className="text-ink-soft">{library.survey.name}</span> · roles {roles.length}, tasks {tasks.length}, people{" "}
        {people.length}, blockers {blockers.length}
      </div>
      <Segmented<LibTab>
        size="sm"
        value={libTab}
        onChange={setLibTab}
        options={[
          { value: "roles", label: "Roles" },
          { value: "tasks", label: "Tasks" },
          { value: "people", label: "People" },
          { value: "blockers", label: "Blockers" },
        ]}
      />
      <div className="relative">
        <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-faint" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="pl-8" />
      </div>

      {libTab === "roles" && (
        <>
          <label className="flex items-center gap-2 text-[12.5px] text-ink-soft">
            <input type="checkbox" checked={withTasks} onChange={(e) => setWithTasks(e.target.checked)} />
            Place together with the role's tasks
          </label>
          <div className="space-y-2">
            {roles
              .filter((r) => match(r.title))
              .map((r) => (
                <RoleCard
                  key={r.id}
                  t={r}
                  footer={
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11.5px] text-ink-faint">{used.lanes.has(r.id) ? "already on the diagram" : ""}</span>
                      <Button size="sm" onClick={() => addRole(r)} icon={<Plus size={13} />}>
                        Add
                      </Button>
                    </div>
                  }
                />
              ))}
          </div>
        </>
      )}

      {libTab === "tasks" && (
        <>
          <Select
            value={roleFilter}
            onChange={setRoleFilter}
            options={[{ value: "", label: "All roles" }, ...roles.map((r) => ({ value: r.id, label: r.title }))]}
          />
          <p className="text-[12px] leading-snug text-ink-faint">Drag a task onto a lane: the step will carry the survey data.</p>
          <div className="space-y-2">
            {tasks
              .filter((t) => match(t.title) && (!roleFilter || t.data.roleTemplateIds.includes(roleFilter)))
              .sort((a, b) => b.data.members.length - a.data.members.length)
              .map((t) => (
                <TaskCard
                  key={t.id}
                  t={t}
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault();
                    studio.startCreate(e.nativeEvent, "step", {
                      name: t.title,
                      attrs: stepPropsToAttrs(stepPropsFromTemplate(t)),
                    });
                  }}
                  className="cursor-grab hover:border-brand active:cursor-grabbing"
                  footer={
                    <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-ink-faint">
                      <span>{used.steps.has(t.id) ? `on the diagram: ${used.steps.get(t.id)}` : ""}</span>
                      <GripVertical size={13} />
                    </div>
                  }
                />
              ))}
          </div>
        </>
      )}

      {libTab === "people" && (
        <>
          <p className="text-[12px] leading-snug text-ink-faint">
            Drag a person onto a lane or a step to assign them to the role.
          </p>
          <div className="space-y-2">
            {people
              .filter((t) => match(`${ed.personById.get(t.data.personId)?.displayName ?? t.title} ${t.data.position ?? ""}`))
              .map((t) => (
                <PersonCard
                  key={t.id}
                  t={t}
                  person={ed.personById.get(t.data.personId)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/x-stp-person", t.data.personId);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  className="cursor-grab hover:border-brand active:cursor-grabbing"
                  footer={
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11.5px] text-ink-faint">{used.assigned.has(t.data.personId) ? "assigned" : ""}</span>
                      {selectedRole && (
                        <Button size="sm" onClick={() => assign(t.data.personId)} icon={<UserPlus size={13} />}>
                          Assign to the selected role
                        </Button>
                      )}
                    </div>
                  }
                />
              ))}
          </div>
        </>
      )}

      {libTab === "blockers" && (
        <>
          <p className="text-[12px] leading-snug text-ink-faint">
            Drag a blocker onto the diagram and connect it to a step or a role.
          </p>
          <div className="space-y-2">
            {blockers
              .filter((t) => match(`${t.title} ${t.data.condition}`))
              .sort((a, b) => b.data.personIds.length - a.data.personIds.length)
              .map((t) => (
                <BlockerCard
                  key={t.id}
                  t={t}
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault();
                    studio.startCreate(e.nativeEvent, "note", {
                      name: `${t.title} (${peopleCount(t.data.personIds.length)})`,
                      attrs: {
                        "stp:noteKind": "blocker",
                        "stp:noteTemplateId": t.id,
                        "stp:noteSeverity": t.data.severity,
                      },
                    });
                  }}
                  className="cursor-grab hover:border-brand active:cursor-grabbing"
                />
              ))}
          </div>
        </>
      )}
    </div>
  );
}
