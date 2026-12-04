import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, parseBody, unauthorized } from "@/lib/api";
import { requestParent } from "@/lib/auth";
import { refreshStored } from "@/lib/jobs/snapshot";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => apiError(404, "not_found", "Log not found");

const patchSchema = z
  .object({
    caption: z.string().trim().min(1).max(500).optional(),
    mood: z.string().trim().max(40).nullable().optional(),
    meals: z.number().int().min(0).max(10).nullable().optional(),
    activities: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  })
  .strict();

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return notFound();
  const parsed = await parseBody(req, patchSchema);
  if ("response" in parsed) return parsed.response;
  const log = await prisma.activityLog.findFirst({ where: { id, child: { parentId: parent.id } }, select: { childId: true, eventDate: true } });
  if (!log) return notFound();
  await prisma.activityLog.update({ where: { id }, data: parsed.data });
  await refreshStored(log.childId, log.eventDate);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return notFound();
  const log = await prisma.activityLog.findFirst({ where: { id, child: { parentId: parent.id } }, select: { childId: true, eventDate: true } });
  if (!log) return notFound();
  await prisma.activityLog.deleteMany({ where: { id } });
  await refreshStored(log.childId, log.eventDate);
  return NextResponse.json({ ok: true });
}
