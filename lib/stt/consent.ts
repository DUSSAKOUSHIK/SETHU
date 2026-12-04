import { prisma } from "@/lib/db";
import { sttConfigured } from "./provider";

/** What the UI needs to know about voice: null when speech-to-text isn't set up. */
export async function voiceFor(parentId: string): Promise<{ consented: boolean } | null> {
  if (!sttConfigured()) return null;
  const p = await prisma.parent.findUnique({ where: { id: parentId }, select: { voiceConsentAt: true } });
  return { consented: Boolean(p?.voiceConsentAt) };
}
