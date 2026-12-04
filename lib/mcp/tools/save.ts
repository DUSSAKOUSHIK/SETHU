import { z } from "zod";
import { prisma } from "@/lib/db";
import { isoToDbDate } from "@/lib/track/dates";
import type { DraftPayload } from "@/lib/manno/schemas";
import { assertOwnChild, defineTool, ToolError } from "../tool";
import { behaviourKey } from "@/lib/track/names";

/**
 * Saves a confirmed draft (Rule 5: only after the parent taps Save). Only a `confirming` draft owned by this
 * parent is accepted; logs and track entries are written in one transaction. Idempotent: saving twice
 * returns the first result.
 */
export const saveActivityLog = defineTool({
  name: "save_activity_log",
  description: "Writes a confirmed draft's activity logs and track entries in one transaction.",
  input: { draftId: z.string().uuid() },
  async run(ctx, { draftId }) {
    const draft = await prisma.draft.findFirst({
      where: { id: draftId, conversation: { parentId: ctx.parentId } },
      select: { id: true, status: true, payload: true, expiresAt: true },
    });
    if (!draft) throw new ToolError("Draft not found");
    const payload = draft.payload as unknown as DraftPayload;
    if (draft.status === "saved" && payload.saved) return { ...payload.saved, alreadySaved: true };
    if (draft.status !== "confirming") throw new ToolError(`Draft is ${draft.status}, not confirming`);
    if (draft.expiresAt < new Date()) throw new ToolError("Draft expired");
    await assertOwnChild(ctx, payload.childId);
    if (payload.events.some((e) => !e.date) || payload.behaviours.some((b) => !b.date)) {
      throw new ToolError("Draft still has an open date question");
    }

    const saved = await prisma.$transaction(async (tx) => {
      // Match behaviours to the sheet by name inside the child only; ids never come from the model.
      const tracked = await tx.trackedBehaviour.findMany({
        where: { childId: payload.childId, status: { in: ["active", "paused"] } },
        select: { id: true, name: true },
      });
      const logIds: string[] = [];
      const entryIds: string[] = [];
      for (const [i, e] of payload.events.entries()) {
        const log = await tx.activityLog.create({
          data: {
            childId: payload.childId,
            kind: payload.viaVoice ? "voice" : "note",
            caption: e.caption.slice(0, 500),
            tags: e.tags,
            activities: e.activities,
            mood: e.mood,
            sleepStart: e.sleepStart ? new Date(e.sleepStart) : null,
            sleepEnd: e.sleepEnd ? new Date(e.sleepEnd) : null,
            meals: e.meals, // null stays null: unknown is never 0
            eventDate: isoToDbDate(e.date!),
            sourceLanguage: payload.lang,
            originalText: payload.originalText,
            clientMessageId: `${payload.messageClientId}:log:${i}`,
          },
          select: { id: true },
        });
        logIds.push(log.id);
      }
      for (const [i, b] of payload.behaviours.entries()) {
        if (!b.addToTrack) continue;
        const key = b.trackedName ? behaviourKey(b.trackedName) : "";
        const trackedId = key ? (tracked.find((t) => behaviourKey(t.name) === key)?.id ?? null) : null;
        const entry = await tx.trackEntry.create({
          data: {
            childId: payload.childId,
            trackedBehaviourId: trackedId,
            area: b.area,
            behaviour: b.behaviour.slice(0, 120),
            date: isoToDbDate(b.date!),
            timeOfDay: b.timeOfDay,
            count: Math.min(Math.max(b.count, 1), 50),
            intensity: b.intensity,
            durationMin: b.durationMin,
            before: b.before?.slice(0, 200) ?? null,
            after: b.after?.slice(0, 200) ?? null,
            isNewSkill: b.isNewSkill,
            isLostSkill: b.isLostSkill,
            source: "chat",
            clientMessageId: `${payload.messageClientId}:beh:${i}`,
          },
          select: { id: true },
        });
        entryIds.push(entry.id);
      }
      const result = { logIds, entryIds, savedAt: new Date().toISOString() };
      await tx.draft.update({ where: { id: draft.id }, data: { status: "saved", payload: { ...payload, saved: result } as object } });
      return result;
    });
    return { ...saved, alreadySaved: false };
  },
  summarise: (r) => {
    const x = r as { logIds: string[]; entryIds: string[] };
    return `saved ${x.logIds.length} logs, ${x.entryIds.length} entries`;
  },
});
