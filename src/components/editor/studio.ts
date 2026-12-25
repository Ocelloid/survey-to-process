/* eslint-disable @typescript-eslint/no-explicit-any */
import Modeler from "bpmn-js/lib/Modeler";
import { is } from "bpmn-js/lib/util/ModelUtil";
import {
  readRoleProps,
  readStepProps,
  rolePropsToAttrs,
  extensionModdle,
  stepPropsToAttrs,
  type RoleProps,
} from "@/lib/bpmn/extension";
import { INTEREST_COLOR, interestBand } from "@/lib/labels";
import type { ExecutorType, StepProps } from "@/lib/types";

/**
 * A wrapper around bpmn-js: everything the interface needs from the diagram editor
 * is gathered here, so React components do not touch its services directly.
 */

export type El = any;

export type ElementKind = "step" | "gateway" | "event" | "role" | "flow" | "note" | "data" | "other";

export type Decoration = {
  comments: Map<string, { issues: number; ok: number; notes: number }>;
  recommendations: Map<string, number>;
};

export type LaneInfo = {
  id: string;
  name: string;
  role: RoleProps;
  steps: Array<{ id: string; name: string }>;
};

export type PaletteKind = "step" | "xor" | "and" | "start" | "end" | "note" | "data";

const PALETTE_TYPE: Record<PaletteKind, string> = {
  step: "bpmn:UserTask",
  xor: "bpmn:ExclusiveGateway",
  and: "bpmn:ParallelGateway",
  start: "bpmn:StartEvent",
  end: "bpmn:EndEvent",
  note: "bpmn:TextAnnotation",
  data: "bpmn:DataObjectReference",
};

const STEP_SIZE = { width: 150, height: 80 };

/** Step labels become unreadable below this zoom. */
const READABLE_ZOOM = 0.55;

const MARKERS = [
  "stp-exec-agent",
  "stp-exec-system",
  "stp-hypothesis",
  "stp-flow-hypothesis",
  "stp-note-blocker",
  "stp-lane-agent",
  "stp-lane-external",
];

export function kindOf(el: El | null | undefined): ElementKind {
  if (!el || el.type === "label") return "other";
  if (is(el, "bpmn:Lane") || is(el, "bpmn:Participant")) return "role";
  if (is(el, "bpmn:SequenceFlow")) return "flow";
  if (is(el, "bpmn:Task") || is(el, "bpmn:SubProcess") || is(el, "bpmn:CallActivity")) return "step";
  if (is(el, "bpmn:Gateway")) return "gateway";
  if (is(el, "bpmn:Event")) return "event";
  if (is(el, "bpmn:TextAnnotation")) return "note";
  if (is(el, "bpmn:DataObjectReference") || is(el, "bpmn:DataStoreReference")) return "data";
  return "other";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Decorates the diagram with data: executor, hypotheses, interest and time share,
 * number of people on a role, colleagues' marks and recommendations.
 * Works with both the editor and the viewer.
 */
export function decorateDiagram(get: (name: string) => any, deco: Decoration) {
  const canvas = get("canvas");
  const overlays = get("overlays");
  const all: El[] = get("elementRegistry")
    .getAll()
    .filter((e: El) => e.type !== "label");
  overlays.remove({ type: "stp" });

  for (const el of all) {
    if (!el.businessObject || el === canvas.getRootElement()) continue;
    const kind = kindOf(el);
    const want = new Set<string>();
    const badge = (position: Record<string, number>, html: string) =>
      overlays.add(el, "stp", { position, html: `<div style="display:flex;gap:3px">${html}</div>`, show: { minZoom: 0.45 } });

    if (kind === "step") {
      const p = readStepProps(el.businessObject);
      if (p.executorType === "agent") want.add("stp-exec-agent");
      if (p.executorType === "system") want.add("stp-exec-system");
      if (p.hypothesis) want.add("stp-hypothesis");
      const band = interestBand(p.metrics?.interest);
      if (band || p.timeShare != null) {
        const dot = band ? `<i style="background:${INTEREST_COLOR[band]}"></i>` : "";
        badge({ bottom: 9, left: 6 }, `<span class="stp-badge">${dot}${p.timeShare != null ? `${p.timeShare}%` : ""}</span>`);
      }
    }
    if (kind === "flow" && el.businessObject.get("stp:flowHypothesis") === "true") want.add("stp-flow-hypothesis");
    if (kind === "note" && el.businessObject.get("stp:noteKind") === "blocker") want.add("stp-note-blocker");
    if (kind === "role") {
      const role = readRoleProps(el.businessObject);
      if (role.roleKind === "agent") want.add("stp-lane-agent");
      if (role.roleKind === "external") want.add("stp-lane-external");
      const count = role.assignees.length || role.headcount || 0;
      if (count) {
        const html = `<span class="stp-badge people">${count} ${count === 1 ? "person" : "people"}</span>`;
        badge({ top: 6, left: is(el, "bpmn:Participant") ? 38 : 8 }, html);
      }
    }

    const c = deco.comments.get(el.id);
    const r = deco.recommendations.get(el.id);
    if ((c || r) && kind !== "flow") {
      const bits: string[] = [];
      if (c?.issues) bits.push(`<span class="stp-badge issue" title="Remarks from colleagues">! ${c.issues}</span>`);
      if (c?.ok) bits.push(`<span class="stp-badge ok" title="Confirmed by colleagues">✓ ${c.ok}</span>`);
      if (c?.notes) bits.push(`<span class="stp-badge">✎ ${c.notes}</span>`);
      if (r) bits.push(`<span class="stp-badge rec" title="Recommendations">⚑ ${esc(String(r))}</span>`);
      const place =
        kind === "role"
          ? { top: 6, right: 150 }
          : kind === "gateway"
            ? { top: -2, right: 14 } // the name of a gateway is right above it
            : { top: -10, right: Math.min(el.width - 4, 22 + bits.length * 26) };
      badge(place, bits.join(""));
    }

    for (const m of MARKERS) {
      if (want.has(m)) canvas.addMarker(el.id, m);
      else if (canvas.hasMarker(el.id, m)) canvas.removeMarker(el.id, m);
    }
  }
}

/** bpmn-js remembers the size of its container and has to be told when it changes. Returns a function that stops watching. */
export function watchSize(container: HTMLElement, get: (name: string) => any): () => void {
  const observer = new ResizeObserver(() => get("canvas").resized());
  observer.observe(container);
  return () => observer.disconnect();
}

export class Studio {
  readonly modeler: Modeler;
  private readonly unwatchSize: () => void;
  private focused: string[] = [];
  private disposed = false;
  /** An import is running: the diagram is in an intermediate state and must not be read or decorated. */
  private importing = false;

  constructor(
    container: HTMLElement,
    private handlers: { onSelect: (el: El | null) => void; onChange: () => void },
  ) {
    this.modeler = new Modeler({
      container,
      moddleExtensions: { stp: extensionModdle },
      textRenderer: {
        defaultStyle: { fontFamily: '"Instrument Sans Variable", sans-serif', fontSize: 11.5, lineHeight: 1.2 },
        externalStyle: { fontSize: 11, lineHeight: 1.2 },
      },
    } as any);

    this.unwatchSize = watchSize(container, (name) => this.get(name));

    const bus = this.get("eventBus");
    bus.on("selection.changed", (e: any) => {
      const list = (e.newSelection ?? []).filter((x: El) => x.type !== "label");
      this.handlers.onSelect(list.length === 1 ? list[0] : null);
    });
    bus.on("commandStack.changed", () => this.handlers.onChange());
  }

  get<T = any>(name: string): T {
    return (this.modeler as any).get(name) as T;
  }

  destroy() {
    this.disposed = true;
    this.unwatchSize();
    this.modeler.destroy();
  }

  // ───────────── load and export ─────────────

  async load(xml: string) {
    this.importing = true;
    try {
      await this.modeler.importXML(xml);
    } finally {
      this.importing = false;
    }
    if (this.disposed) return;
    this.focused = [];
    this.fit();
  }

  async xml(): Promise<string> {
    const { xml } = await this.modeler.saveXML({ format: true });
    return xml ?? "";
  }

  async svg(): Promise<string> {
    const { svg } = await this.modeler.saveSVG();
    return svg;
  }

  /**
   * Shows the whole diagram. If that makes it too small to read
   * (a long process), opens its beginning at a working zoom.
   */
  fit(forceWhole = false) {
    try {
      const canvas = this.get("canvas");
      canvas.zoom("fit-viewport", "auto");
      // Do not stretch a small diagram over the whole screen.
      if (canvas.zoom() > 1) canvas.zoom(1, "auto");
      if (!forceWhole && canvas.zoom() < READABLE_ZOOM) {
        const vb = canvas.viewbox();
        const scale = 0.8;
        canvas.viewbox({
          x: vb.inner.x - 40,
          y: vb.inner.y - 40,
          width: vb.outer.width / scale,
          height: vb.outer.height / scale,
        });
      }
    } catch {
      /* the canvas has not been measured yet */
    }
  }

  zoomBy(delta: number) {
    const canvas = this.get("canvas");
    canvas.zoom(Math.max(0.2, Math.min(2.5, canvas.zoom() + delta)), "auto");
  }

  undo() {
    this.get("commandStack").undo();
  }
  redo() {
    this.get("commandStack").redo();
  }
  canUndo(): boolean {
    return this.get("commandStack").canUndo();
  }
  canRedo(): boolean {
    return this.get("commandStack").canRedo();
  }

  // ───────────── reading ─────────────

  element(id: string): El | undefined {
    return this.get("elementRegistry").get(id);
  }

  all(): El[] {
    return this.get("elementRegistry")
      .getAll()
      .filter((e: El) => e.type !== "label");
  }

  /** The lane of a step; the pool itself when it has no lanes. */
  roleOf(el: El): El | undefined {
    const bo = el.businessObject;
    const laneBo = bo?.get?.("lanes")?.[0];
    if (laneBo) return this.element(laneBo.id);
    let p = el.parent;
    while (p && !is(p, "bpmn:Participant")) p = p.parent;
    return p ?? undefined;
  }

  /** Roles of the diagram: lanes, or pools where there are none. */
  lanes(): LaneInfo[] {
    const all = this.all();
    const leafLanes = all.filter((e) => is(e, "bpmn:Lane") && !e.businessObject.childLaneSet?.lanes?.length);
    const participants = all.filter(
      (e) => is(e, "bpmn:Participant") && !all.some((l) => is(l, "bpmn:Lane") && this.poolOf(l) === e),
    );
    const steps = all.filter((e) => kindOf(e) === "step");
    return [...leafLanes, ...participants]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((lane) => ({
        id: lane.id,
        name: lane.businessObject.name ?? "Untitled",
        role: readRoleProps(lane.businessObject),
        steps: steps
          .filter((s) => this.roleOf(s)?.id === lane.id)
          .sort((a, b) => a.x - b.x || a.y - b.y)
          .map((s) => ({ id: s.id, name: s.businessObject.name ?? "Untitled" })),
      }));
  }

  private poolOf(el: El): El | undefined {
    let p = el;
    while (p && !is(p, "bpmn:Participant")) p = p.parent;
    return p ?? undefined;
  }

  stats() {
    const all = this.all();
    const steps = all.filter((e) => kindOf(e) === "step");
    const props = steps.map((s) => readStepProps(s.businessObject));
    return {
      steps: steps.length,
      roles: this.lanes().length,
      agent: props.filter((p) => p.executorType === "agent" || p.executorType === "system").length,
      hypotheses:
        props.filter((p) => p.hypothesis).length +
        all.filter((e) => is(e, "bpmn:SequenceFlow") && e.businessObject.get("stp:flowHypothesis") === "true").length,
    };
  }

  // ───────────── selection and highlighting ─────────────

  select(id: string | null) {
    const el = id ? this.element(id) : null;
    this.get("selection").select(el ? [el] : []);
  }

  /** Highlights elements and scrolls to the first one when needed. */
  focus(ids: string[], scroll = true) {
    const canvas = this.get("canvas");
    for (const id of this.focused) if (this.element(id)) canvas.removeMarker(id, "stp-focus");
    this.focused = ids.filter((id) => this.element(id));
    for (const id of this.focused) canvas.addMarker(id, "stp-focus");
    const first = this.focused[0] ? this.element(this.focused[0]) : null;
    if (first && scroll) {
      try {
        canvas.scrollToElement(first, { top: 120, bottom: 120, left: 120, right: 120 });
      } catch {
        /* the element is outside the root */
      }
    }
  }

  // ───────────── decorating with data ─────────────

  decorate(deco: Decoration) {
    if (this.disposed || this.importing) return;
    try {
      decorateDiagram((name) => this.get(name), deco);
    } catch (e) {
      // Decoration must not bring the editor down: the diagram works without badges.
      console.warn("[studio] decorate failed", e);
    }
  }

  // ───────────── creating elements ─────────────

  /** Starts creating an element: it sticks to the cursor until a click on the canvas, as in the built-in palette. */
  startCreate(event: MouseEvent | DragEvent, kind: PaletteKind, preset?: { name?: string; attrs?: Record<string, string | undefined> }) {
    const factory = this.get("elementFactory");
    // Wider than the default, because step names are long.
    const shape = factory.createShape({ type: PALETTE_TYPE[kind], ...(kind === "step" ? STEP_SIZE : {}) });
    const bo = shape.businessObject;
    if (preset?.name) {
      if (kind === "note") bo.text = preset.name;
      else bo.name = preset.name;
    }
    if (kind === "step" && !preset?.attrs?.["stp:executorType"]) bo.set("stp:executorType", "human");
    for (const [k, v] of Object.entries(preset?.attrs ?? {})) if (v !== undefined) bo.set(k, v);
    this.get("create").start(event, shape);
  }

  activateTool(tool: "hand" | "lasso" | "connect" | "space", event: MouseEvent) {
    if (tool === "hand") this.get("handTool").activateHand(event);
    if (tool === "lasso") this.get("lassoTool").activateSelection(event);
    if (tool === "connect") this.get("globalConnect").start(event);
    if (tool === "space") this.get("spaceTool").activateSelection(event);
  }

  /**
   * Adds a role as a lane and places its steps when given.
   * Reuses an empty default lane (“Role 1”) instead of adding another one next to it.
   */
  addRole(input: {
    name: string;
    role?: Partial<RoleProps>;
    steps?: Array<{ name: string; attrs: Record<string, string | undefined>; executor?: ExecutorType }>;
  }): El {
    const modeling = this.get("modeling");
    const canvas = this.get("canvas");
    const factory = this.get("elementFactory");

    let participant = this.all().find((e) => is(e, "bpmn:Participant"));
    if (!participant) {
      const vb = canvas.viewbox();
      participant = modeling.createShape(
        factory.createParticipantShape(),
        { x: Math.round(vb.x + vb.width / 2), y: Math.round(vb.y + vb.height / 2) },
        canvas.getRootElement(),
      );
    }

    const topLanes = () => this.all().filter((e) => is(e, "bpmn:Lane") && e.parent === participant).sort((a, b) => a.y - b.y);
    const stepsIn = (lane: El) => this.all().filter((e) => kindOf(e) === "step" && this.roleOf(e)?.id === lane.id);

    let lane: El;
    const existing = topLanes();
    const reusable =
      existing.length === 1 && /^role \d+$/i.test(existing[0].businessObject.name ?? "") && stepsIn(existing[0]).length === 0
        ? existing[0]
        : null;
    if (reusable) lane = reusable;
    else if (existing.length === 0) {
      lane = modeling.addLane(participant, "bottom");
      // The first lane that bpmn-js creates around existing elements stays unnamed.
      const first = topLanes().find((l) => l.id !== lane.id);
      if (first && !first.businessObject.name) modeling.updateProperties(first, { name: "Role 1" });
    } else lane = modeling.addLane(existing[existing.length - 1], "bottom");

    modeling.updateProperties(lane, { name: input.name, ...rolePropsToAttrs(input.role ?? {}) });

    const steps = input.steps ?? [];
    if (steps.length) {
      const STEP_W = 150;
      const GAP = 40;
      const occupied = this.all()
        .filter((e) => e.businessObject && !is(e, "bpmn:Lane") && !is(e, "bpmn:Participant") && e.waypoints === undefined)
        .filter((e) => this.roleOf(e)?.id === lane.id);
      const startX = Math.max(lane.x + 50, ...occupied.map((e) => e.x + e.width + GAP));
      const needRight = startX + steps.length * (STEP_W + GAP) + 20;
      if (needRight > lane.x + lane.width) {
        modeling.resizeLane(lane, { x: lane.x, y: lane.y, width: needRight - lane.x, height: lane.height }, false);
      }
      lane = this.element(lane.id);
      steps.forEach((s, i) => {
        const type = s.executor === "agent" || s.executor === "system" ? "bpmn:ServiceTask" : "bpmn:UserTask";
        const shape = modeling.createShape(
          { type, ...STEP_SIZE },
          { x: Math.round(startX + i * (STEP_W + GAP) + STEP_W / 2), y: Math.round(lane.y + lane.height / 2) },
          participant,
        );
        modeling.updateProperties(shape, { name: s.name, ...s.attrs });
      });
    }

    this.get("selection").select([this.element(lane.id)]);
    try {
      canvas.scrollToElement(this.element(lane.id), { top: 80, bottom: 80, left: 80, right: 80 });
    } catch {
      /* not critical */
    }
    return this.element(lane.id);
  }

  // ───────────── editing properties ─────────────

  setName(el: El, name: string) {
    if (kindOf(el) === "note") this.get("modeling").updateProperties(el, { text: name });
    else this.get("modeling").updateLabel(el, name);
  }

  setStepProps(el: El, props: StepProps) {
    this.get("modeling").updateProperties(el, stepPropsToAttrs(props));
  }

  /**
   * Changes the executor of a step. The task type changes with it in BPMN:
   * a person is a user task, an agent or a system is a service task.
   */
  setExecutor(el: El, executor: ExecutorType): El {
    const modeling = this.get("modeling");
    const target = executor === "human" ? "bpmn:UserTask" : "bpmn:ServiceTask";
    const simpleTask = ["bpmn:Task", "bpmn:UserTask", "bpmn:ServiceTask", "bpmn:ManualTask"].includes(el.type);
    if (!simpleTask || el.type === target) {
      modeling.updateProperties(el, { "stp:executorType": executor });
      return el;
    }
    const keep = stepPropsToAttrs(readStepProps(el.businessObject));
    const bounds = { x: el.x, y: el.y, width: el.width, height: el.height };
    const replaced = this.get("bpmnReplace").replaceElement(el, { type: target });
    // Replacing the type resets the step to the default size, so the previous size is restored.
    if (replaced.width !== bounds.width || replaced.height !== bounds.height) modeling.resizeShape(replaced, bounds);
    modeling.updateProperties(replaced, { ...keep, "stp:executorType": executor });
    this.get("selection").select([replaced]);
    return replaced;
  }

  setRoleProps(el: El, props: Partial<RoleProps>) {
    this.get("modeling").updateProperties(el, rolePropsToAttrs(props));
  }

  setAttr(el: El, name: string, value: string | undefined) {
    this.get("modeling").updateProperties(el, { [name]: value });
  }

  remove(el: El) {
    this.get("modeling").removeElements([el]);
  }

  /** Re-routes all links: after a draft or manual moves. */
  relayout() {
    const modeling = this.get("modeling");
    for (const el of this.all()) if (el.waypoints) modeling.layoutConnection(el);
  }

  /** The element under a point of the screen, for dragging people onto lanes. */
  elementAt(clientX: number, clientY: number): El | null {
    const node = document.elementFromPoint(clientX, clientY)?.closest?.("[data-element-id]");
    const id = node?.getAttribute("data-element-id");
    return id ? (this.element(id) ?? null) : null;
  }
}
