// POST /api/chat/messages → Server-Sent Events: `status`, `delta` (reply text), `card`, `done` | `error`.
// The reply is built and checked by the guardrail first, then streamed, so nothing unchecked is shown.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, parseBody, unauthorized } from "@/lib/api";
import { requestParent } from "@/lib/auth";
import { sendReply, sseResponse } from "@/lib/chat/sse";
import { handleChatMessage } from "@/lib/manno/pipeline";
import { langSchema } from "@/lib/validation/auth";
import { pageContextSchema } from "@/lib/validation/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  clientMessageId: z.string().uuid(),
  childId: z.string().uuid(),
  text: z.string().trim().min(1).max(1000),
  lang: langSchema,
  pageContext: pageContextSchema.optional(),
  /** True when the parent confirmed a read-back of a voice note. */
  viaVoice: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const parent = await requestParent(req);
  if (!parent) return unauthorized();
  const parsed = await parseBody(req, bodySchema);
  if ("response" in parsed) return parsed.response;
  const body = parsed.data;

  return sseResponse(async (send) => {
    const result = await handleChatMessage({
      parentId: parent.id,
      childId: body.childId,
      text: body.text,
      headerLang: body.lang,
      clientMessageId: body.clientMessageId,
      pageContext: body.pageContext ?? null,
      viaVoice: body.viaVoice,
    });
    await sendReply(send, result);
  });
}

export function GET() {
  return apiError(405, "invalid_input", "Use POST");
}
