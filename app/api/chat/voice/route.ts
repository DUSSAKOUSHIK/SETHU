// POST /api/chat/voice (multipart: audio, childId, clientMessageId, lang, pageContext?)
// → SSE: `transcript` then the usual reply events, or `readback` when the words were unclear.
// Needs voice consent. The audio goes to the speech-to-text provider and is never stored.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, childNotFound, unauthorized } from "@/lib/api";
import { requestParent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendReply, sseResponse } from "@/lib/chat/sse";
import { handleChatMessage } from "@/lib/manno/pipeline";
import { keywordScreen } from "@/lib/red-flags/screen";
import { cleanKeyterms, getStt, minSttConfidence } from "@/lib/stt/provider";
import { langSchema } from "@/lib/validation/auth";
import { pageContextSchema } from "@/lib/validation/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const fieldsSchema = z.object({
  childId: z.string().uuid(),
  clientMessageId: z.string().uuid(),
  lang: langSchema,
});
const tooLarge = () => apiError(413, "invalid_input", "Recording is too large (10 MB at most)");

export async function POST(req: NextRequest) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  const consent = await prisma.parent.findUnique({ where: { id: parent.id }, select: { voiceConsentAt: true } });
  if (!consent?.voiceConsentAt) return apiError(403, "forbidden", "Voice consent is needed first");
  // Refuse an oversized upload before reading it (1 MB slack for the other fields).
  if (Number(req.headers.get("content-length")) > MAX_AUDIO_BYTES + 1024 * 1024) return tooLarge();

  let form: FormData;
  let pageContextRaw: unknown;
  try {
    form = await req.formData();
    const raw = form.get("pageContext");
    pageContextRaw = typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    return apiError(422, "invalid_input", "Send the recording as form data");
  }
  const fields = fieldsSchema.safeParse(Object.fromEntries(["childId", "clientMessageId", "lang"].map((k) => [k, form.get(k)])));
  const context = pageContextSchema.optional().safeParse(pageContextRaw);
  const audio = form.get("audio");
  if (!fields.success || !context.success || !(audio instanceof Blob) || audio.size === 0) {
    return apiError(422, "invalid_input", "Some fields are invalid");
  }
  if (audio.size > MAX_AUDIO_BYTES) return tooLarge();
  if (!/^(audio\/|video\/webm)/.test(audio.type)) return apiError(422, "invalid_input", "That is not an audio recording");

  const { childId, clientMessageId, lang } = fields.data;
  // Ownership is checked before anything leaves the server.
  const child = await prisma.child.findFirst({
    where: { id: childId, parentId: parent.id },
    select: { firstName: true, nickname: true, trackedBehaviours: { select: { name: true, nameLocal: true } } },
  });
  if (!child) return childNotFound();

  return sseResponse(async (send) => {
    const base = { parentId: parent.id, childId, headerLang: lang, clientMessageId, pageContext: context.data ?? null };
    // A retry of a message already handled replays the stored reply without transcribing again.
    const earlier = await prisma.message.findUnique({ where: { clientMessageId }, select: { text: true } });
    let text = earlier?.text;
    if (text === undefined) {
      const heard = await getStt().transcribe(audio, {
        lang,
        keyterms: cleanKeyterms([child.firstName, child.nickname, ...child.trackedBehaviours.flatMap((b) => [b.name, b.nameLocal])]),
      });
      text = heard.text.slice(0, 1000);
      if (!text) return send("unheard", {});
      // Unclear words are read back, not acted on. A possible safety concern is never held back (Rule 3).
      if (heard.confidence < minSttConfidence() && !keywordScreen(text).flagged) return send("readback", { text });
    }
    send("transcript", { text });
    await sendReply(send, await handleChatMessage({ ...base, text, viaVoice: true }));
  });
}
