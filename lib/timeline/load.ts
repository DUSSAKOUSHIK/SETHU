// The Timeline: everything logged for one child, newest day first. Read live, so edits and deletes show at once.
import { prisma } from "@/lib/db";
import { dbDateToISO, isoToDbDate } from "@/lib/track/dates";

export const DAYS_PER_PAGE = 14;

export interface TimelineLog {
  id: string;
  caption: string;
  voice: boolean;
  mood: string | null;
  meals: number | null;
  activities: string[];
  sleepStart: string | null;
  sleepEnd: string | null;
}

export interface TimelineEntry {
  id: string;
  behaviour: string;
  count: number;
  isNewSkill: boolean;
}

export interface TimelineDay {
  date: string;
  logs: TimelineLog[];
  entries: TimelineEntry[];
}

/** Up to 14 days that have something logged, strictly before `before`. The caller must own the child. */
export async function loadTimeline(childId: string, before?: string): Promise<{ days: TimelineDay[]; nextBefore: string | null }> {
  const limit = before ? { lt: isoToDbDate(before) } : undefined;
  const take = DAYS_PER_PAGE + 1;
  const [logDays, entryDays] = await Promise.all([
    prisma.activityLog.findMany({ where: { childId, eventDate: limit }, distinct: ["eventDate"], orderBy: { eventDate: "desc" }, take, select: { eventDate: true } }),
    prisma.trackEntry.findMany({ where: { childId, date: limit }, distinct: ["date"], orderBy: { date: "desc" }, take, select: { date: true } }),
  ]);
  const all = [...new Set([...logDays.map((l) => dbDateToISO(l.eventDate)), ...entryDays.map((e) => dbDateToISO(e.date))])].sort().reverse();
  const dates = all.slice(0, DAYS_PER_PAGE);
  if (!dates.length) return { days: [], nextBefore: null };

  const inPage = { in: dates.map(isoToDbDate) };
  const [logs, entries] = await Promise.all([
    prisma.activityLog.findMany({ where: { childId, eventDate: inPage }, orderBy: { createdAt: "asc" } }),
    prisma.trackEntry.findMany({ where: { childId, date: inPage }, orderBy: { createdAt: "asc" } }),
  ]);
  const days = dates.map((date) => ({
    date,
    logs: logs
      .filter((l) => dbDateToISO(l.eventDate) === date)
      .map((l) => ({
        id: l.id,
        caption: l.caption,
        voice: l.kind === "voice",
        mood: l.mood,
        meals: l.meals,
        activities: l.activities,
        sleepStart: l.sleepStart?.toISOString() ?? null,
        sleepEnd: l.sleepEnd?.toISOString() ?? null,
      })),
    entries: entries
      .filter((e) => dbDateToISO(e.date) === date)
      .map((e) => ({ id: e.id, behaviour: e.behaviour, count: e.count, isNewSkill: e.isNewSkill })),
  }));
  return { days, nextBefore: all.length > DAYS_PER_PAGE ? dates.at(-1)! : null };
}
