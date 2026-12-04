// Draft actions behind the confirm and clarify cards: Save (Rule 5), Undo (10 s) and clarify answers.
import { DateTime } from "luxon";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { connectSethuTools } from "@/lib/mcp/server";
import { refreshStored } from "@/lib/jobs/snapshot";
import { ZONE } from "@/lib/time-resolver";
import { addDays, todayISO } from "@/lib/track/dates";
import { afterSave } from "./after-save";
import { clarifyCard, confirmCard } from "./cards";
import { applyAnswer } from "./extract";
import { storeMannoMessage } from "./pipeline";
import type { Card, DraftPayload, MannoReply } from "./schemas";
import { tpl } from "./templates";
import type { ConversationState } from "./types";

export const UNDO_SECONDS = 10;
const UNDO_GRACE_MS = 5000; // network slack

export class DraftError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const confirmBodySchema = z
  .object({
    addToTrack: z.array(z.boolean()).max(8).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    counts: z.array(z.number().int().min(1).max(50)).max(8).optional(),
    meals: z.array(z.number().int().min(0).max(10).nullable()).max(5).optional(),
  })
  .strict();
export type ConfirmBody = z.infer<typeof confirmBodySchema>;

async function loadDraft(parentId: string, draftId: string) {
  const draft = await prisma.draft.findFirst({
    where: { id: draftId, conversation: { parentId } },
    include: { conversation: { include: { child: { select: { firstName: true, nickname: true } } } } },
  });
  if (!draft) throw new DraftError("Draft not found", 404);
  return { draft, payload: draft.payload as unknown as DraftPayload };
}

/** Updates the card(s) for this draft inside earlier messages, so history shows the right state. */
async function updateCards(conversationId: string, draftId: string, fn: (c: Card) => Card) {
  const msgs = await prisma.message.findMany({
    where: { conversationId, role: "manno", card: { array_contains: [{ draftId }] } },
    select: { id: true, card: true },
  });
  for (const m of msgs) {
    const cards = (m.card as unknown as Card[]).map((c) => ("draftId" in c && c.draftId === draftId ? fn(c) : c));
    await prisma.message.update({ where: { id: m.id }, data: { card: cards as unknown as Prisma.InputJsonValue } });
  }
}

export async function confirmDraft(parentId: string, draftId: string, body: ConfirmBody) {
  const { draft, payload } = await loadDraft(parentId, draftId);
  const child = draft.conversation.child;
  const name = child.nickname || child.firstName;
  if (draft.status === "saved" && payload.saved) {
    return { reply: { text: tpl("saved", payload.lang, { child: name }), cards: [], lang: payload.lang } as MannoReply, card: confirmCard(draftId, payload, "saved") };
  }
  if (draft.status !== "confirming") throw new DraftError(`Draft is ${draft.status}`, 409);
  if (draft.expiresAt < new Date()) throw new DraftError("Draft expired", 410);

  // Apply the parent's edits from the card.
  const today = todayISO();
  if (body.date && (body.date > today || body.date < addDays(today, -60))) throw new DraftError("Date must be within the last 60 days", 422);
  const edited: DraftPayload = {
    ...payload,
    events: payload.events.map((e, i) => ({
      ...e,
      ...(body.date && !e.sleepStart ? { date: body.date } : {}),
      ...(body.meals && i < body.meals.length ? { meals: body.meals[i] ?? null } : {}),
    })),
    behaviours: payload.behaviours.map((b, i) => ({
      ...b,
      ...(body.date ? { date: body.date } : {}),
      ...(body.counts?.[i] ? { count: body.counts[i]! } : {}),
      ...(body.addToTrack && i < body.addToTrack.length ? { addToTrack: body.addToTrack[i]! } : {}),
    })),
  };
  await prisma.draft.update({ where: { id: draftId }, data: { payload: edited as unknown as Prisma.InputJsonValue } });

  const tools = await connectSethuTools({ parentId });
  try {
    await tools.call("save_activity_log", { draftId });
    const state = (draft.conversation.state ?? {}) as ConversationState;
    const fresh = (await prisma.draft.findUniqueOrThrow({ where: { id: draftId } })).payload as unknown as DraftPayload;
    const extra = await afterSave(tools, fresh, state, fresh.lang);
    await prisma.conversation.update({ where: { id: draft.conversationId }, data: { state: state as Prisma.InputJsonValue } });

    const card = confirmCard(draftId, fresh, "saved");
    await updateCards(draft.conversationId, draftId, () => card);
    const reply: MannoReply = {
      text: [tpl("saved", fresh.lang, { child: name }), ...extra.text].join(" "),
      cards: extra.cards,
      lang: fresh.lang,
    };
    await storeMannoMessage(draft.conversationId, reply, `${draftId}:saved`);
    return { reply, card, undoSeconds: UNDO_SECONDS };
  } finally {
    await tools.close();
  }
}

export async function undoDraft(parentId: string, draftId: string) {
  const { draft, payload } = await loadDraft(parentId, draftId);
  if (draft.status !== "saved" || !payload.saved) throw new DraftError("Nothing to undo", 409);
  if (Date.now() - new Date(payload.saved.savedAt).getTime() > UNDO_SECONDS * 1000 + UNDO_GRACE_MS) {
    throw new DraftError("Too late to undo; edit it on the track sheet instead", 409);
  }
  const { logIds, entryIds } = payload.saved;
  const rest: DraftPayload = { ...payload, saved: undefined };
  const days = await prisma.activityLog.findMany({ where: { id: { in: logIds }, childId: payload.childId }, select: { eventDate: true } });
  await prisma.$transaction([
    prisma.activityLog.deleteMany({ where: { id: { in: logIds }, childId: payload.childId, child: { parentId } } }),
    prisma.trackEntry.deleteMany({ where: { id: { in: entryIds }, childId: payload.childId, child: { parentId } } }),
    prisma.draft.update({ where: { id: draftId }, data: { status: "confirming", payload: rest as unknown as Prisma.InputJsonValue } }),
  ]);
  for (const d of days) await refreshStored(payload.childId, d.eventDate);
  const card = confirmCard(draftId, rest, "confirming");
  await updateCards(draft.conversationId, draftId, () => card);
  const reply: MannoReply = { text: tpl("undone", payload.lang), cards: [], lang: payload.lang };
  await storeMannoMessage(draft.conversationId, reply, `${draftId}:undo`);
  return { reply, card };
}

export async function answerClarify(parentId: string, draftId: string, value: string) {
  const { draft, payload } = await loadDraft(parentId, draftId);
  if (draft.status !== "clarifying") throw new DraftError(`Draft is ${draft.status}`, 409);
  let next: DraftPayload;
  try {
    next = applyAnswer(payload, value, DateTime.now().setZone(ZONE));
  } catch {
    throw new DraftError("Please pick one of the options", 422);
  }
  await updateCards(draft.conversationId, draftId, (c) => (c.type === "clarify" ? { ...c, answer: value } : c));

  // ONE question per turn, at most two in total.
  if (next.questions.length && next.asked < 2) {
    await prisma.draft.update({ where: { id: draftId }, data: { payload: next as unknown as Prisma.InputJsonValue } });
    const card = clarifyCard(draftId, next)!;
    const reply: MannoReply = { text: card.type === "clarify" ? card.question : "", cards: [card], lang: next.lang };
    await storeMannoMessage(draft.conversationId, reply, `${draftId}:clarify`);
    return { reply };
  }
  const ready: DraftPayload = { ...next, questions: [] };
  await prisma.draft.update({
    where: { id: draftId },
    data: { status: "confirming", payload: ready as unknown as Prisma.InputJsonValue },
  });
  const reply: MannoReply = { text: tpl("confirm", ready.lang), cards: [confirmCard(draftId, ready)], lang: ready.lang };
  await storeMannoMessage(draft.conversationId, reply, `${draftId}:confirm-card`);
  return { reply };
}
