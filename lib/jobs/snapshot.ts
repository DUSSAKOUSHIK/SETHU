// The daily snapshot: one stored summary per child per day, for days that have logs.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { daySnapshot } from "@/lib/chat/snapshot";
import { addDays, isoToDbDate, todayISO } from "@/lib/track/dates";

export const SNAPSHOT_DAYS = 7;

/** Rebuilds (or removes, if nothing is left) the stored summary for one child and day. */
export async function refreshSnapshot(childId: string, date: string) {
  const day = isoToDbDate(date);
  const key = { childId_date: { childId, date: day } };
  if (!(await prisma.activityLog.count({ where: { childId, eventDate: day } }))) {
    await prisma.dailySnapshot.deleteMany({ where: { childId, date: day } });
    return false;
  }
  const { sleep, meals, mood, activities } = await daySnapshot(childId, date);
  const data = { date, sleep, meals, mood, activities } as unknown as Prisma.InputJsonValue;
  await prisma.dailySnapshot.upsert({ where: key, create: { childId, date: day, data }, update: { data } });
  return true;
}

/** Covers the last 7 finished days, so late entries and missed runs are caught up. Safe to run again. */
export async function runDailySnapshots(today = todayISO()) {
  const from = addDays(today, -SNAPSHOT_DAYS);
  const range = { gte: isoToDbDate(from), lt: isoToDbDate(today) };
  const [logged, stored] = await Promise.all([
    prisma.activityLog.findMany({ where: { eventDate: range }, distinct: ["childId", "eventDate"], select: { childId: true, eventDate: true } }),
    prisma.dailySnapshot.findMany({ where: { date: range }, select: { childId: true, date: true } }),
  ]);
  const todo = new Set([
    ...logged.map((l) => `${l.childId} ${l.eventDate.toISOString().slice(0, 10)}`),
    ...stored.map((s) => `${s.childId} ${s.date.toISOString().slice(0, 10)}`),
  ]);
  let written = 0;
  for (const item of todo) {
    const [childId, date] = item.split(" ") as [string, string];
    if (await refreshSnapshot(childId, date)) written++;
  }
  return written;
}

/** Keeps a stored summary in step after a log is changed or removed. */
export async function refreshStored(childId: string, date: Date) {
  if (await prisma.dailySnapshot.count({ where: { childId, date } })) await refreshSnapshot(childId, date.toISOString().slice(0, 10));
}
