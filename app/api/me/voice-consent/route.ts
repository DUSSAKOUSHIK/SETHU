// Separate consent for voice. POST gives it, DELETE withdraws it.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseBody, unauthorized } from "@/lib/api";
import { requestParent } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function POST(req: NextRequest) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  const parsed = await parseBody(req, z.object({ consent: z.literal(true) }).strict());
  if ("response" in parsed) return parsed.response;
  await prisma.parent.update({ where: { id: parent.id }, data: { voiceConsentAt: new Date() } });
  return NextResponse.json({ voiceConsent: true });
}

export async function DELETE(req: NextRequest) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  await prisma.parent.update({ where: { id: parent.id }, data: { voiceConsentAt: null } });
  return NextResponse.json({ voiceConsent: false });
}
