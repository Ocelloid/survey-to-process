import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { bpmnXmlToGraph, walkOrder } from "@/lib/bpmn/xml-to-graph";
import type { CommentKind, ReviewComment } from "@/lib/types";
import { getDb, nowIso, schema } from "../db";
import { badRequest, notFound } from "../errors";
import { getProcess } from "./processes";

/**
 * Review with colleagues: a link without an account, a step-by-step walk-through,
 * “right / wrong” marks and comments tied to elements of the diagram.
 */

export async function createReview(processId: string, title?: string) {
  const process = await getProcess(processId);
  const db = await getDb();
  const row = {
    id: nanoid(16),
    processId,
    title: title?.trim() || `Review of “${process.name}”`,
    createdAt: nowIso(),
    closedAt: null,
  };
  await db.insert(schema.reviews).values(row);
  return row;
}

export async function listReviews(processId: string) {
  const db = await getDb();
  return db.query.reviews.findMany({
    where: eq(schema.reviews.processId, processId),
    orderBy: desc(schema.reviews.createdAt),
  });
}

export async function closeReview(id: string, closed: boolean) {
  const db = await getDb();
  await db
    .update(schema.reviews)
    .set({ closedAt: closed ? nowIso() : null })
    .where(eq(schema.reviews.id, id));
}

export async function getOpenReview(token: string) {
  const db = await getDb();
  const review = await db.query.reviews.findFirst({
    where: and(eq(schema.reviews.id, token), isNull(schema.reviews.closedAt)),
  });
  if (!review) throw notFound("The link is not valid or the review is already closed");
  return review;
}

/** Everything a colleague sees by the link: the diagram, roles, order of steps and existing comments. */
export async function reviewView(token: string) {
  const review = await getOpenReview(token);
  const process = await getProcess(review.processId);
  const graph = await bpmnXmlToGraph(process.xml);
  const laneName = new Map(graph.lanes.map((l) => [l.id, l.name]));
  const node = new Map(graph.nodes.map((n) => [n.id, n]));
  const order = walkOrder(graph);
  return {
    review: { id: review.id, title: review.title },
    process: { id: process.id, name: process.name, description: process.description, updatedAt: process.updatedAt },
    xml: process.xml,
    lanes: graph.lanes.map((l) => ({ id: l.id, name: l.name })),
    steps: order.map((id) => {
      const n = node.get(id)!;
      const next = graph.flows
        .filter((f) => f.from === id)
        .map((f) => ({ id: f.to, name: node.get(f.to)?.name || "untitled", label: f.name, hypothesis: f.hypothesis }));
      return {
        id,
        type: n.type,
        name: n.name,
        laneId: n.laneId,
        laneName: n.laneId ? (laneName.get(n.laneId) ?? null) : null,
        executorType: n.props.executorType ?? null,
        action: n.props.action ?? null,
        inputs: n.props.inputs ?? null,
        outputs: n.props.outputs ?? null,
        tools: n.props.tools ?? null,
        frequency: n.props.frequency ?? null,
        hypothesis: Boolean(n.props.hypothesis),
        next,
      };
    }),
    comments: await listComments(process.id),
  };
}

export async function listComments(processId: string): Promise<ReviewComment[]> {
  const db = await getDb();
  const rows = await db.query.comments.findMany({
    where: eq(schema.comments.processId, processId),
    orderBy: asc(schema.comments.createdAt),
  });
  return rows.map((r) => ({ ...r, kind: r.kind as CommentKind }));
}

export async function addComment(input: {
  processId: string;
  reviewId: string | null;
  elementId: string | null;
  author: string;
  authorRole: string | null;
  kind: CommentKind;
  text: string;
}): Promise<ReviewComment> {
  const author = input.author.trim().slice(0, 80);
  const text = input.text.trim().slice(0, 2000);
  if (!author) throw badRequest("Tell us your name, so that the author knows whose comment this is");
  if (input.kind !== "ok" && !text) throw badRequest("Describe what exactly is wrong");
  const db = await getDb();
  const row = {
    id: nanoid(12),
    processId: input.processId,
    reviewId: input.reviewId,
    elementId: input.elementId,
    author,
    authorRole: input.authorRole?.trim().slice(0, 120) || null,
    kind: input.kind,
    text,
    resolved: false,
    createdAt: nowIso(),
  };
  // A repeated mark by the same person on the same step replaces the earlier “right / wrong”.
  if (input.elementId && input.kind !== "note") {
    const previous = await db.query.comments.findMany({
      where: and(eq(schema.comments.processId, input.processId), eq(schema.comments.elementId, input.elementId)),
    });
    for (const p of previous) {
      if (p.author === author && p.kind !== "note" && !p.resolved) {
        await db.delete(schema.comments).where(eq(schema.comments.id, p.id));
      }
    }
  }
  await db.insert(schema.comments).values(row);
  return row;
}

export async function patchComment(id: string, patch: { resolved?: boolean }) {
  const db = await getDb();
  if (patch.resolved !== undefined) {
    await db.update(schema.comments).set({ resolved: patch.resolved }).where(eq(schema.comments.id, id));
  }
}

export async function deleteComment(id: string) {
  const db = await getDb();
  await db.delete(schema.comments).where(eq(schema.comments.id, id));
}
