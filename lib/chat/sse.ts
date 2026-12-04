// Server-Sent Events for a Manno reply, shared by the text and voice routes.
import type { ChatResult } from "@/lib/manno/pipeline";
import { ChildNotFound } from "@/lib/manno/pipeline";

export type Send = (event: string, data: unknown) => void;

export async function sendReply(send: Send, result: ChatResult) {
  // The reply was built and checked by the guardrail first; now stream it in small pieces.
  const pieces = result.reply.text.match(/\S+\s*/g) ?? [];
  for (let i = 0; i < pieces.length; i += 3) {
    send("delta", { text: pieces.slice(i, i + 3).join("") });
    await new Promise((r) => setTimeout(r, 25));
  }
  for (const card of result.reply.cards) send("card", card);
  send("done", {
    messageId: result.mannoMessageId,
    duplicate: result.duplicate,
    lang: result.reply.lang,
    flagged: Boolean(result.reply.flagged),
  });
}

export function sseResponse(run: (send: Send) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send: Send = (event, data) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send("status", { state: "thinking" });
      try {
        await run(send);
      } catch (err) {
        if (err instanceof ChildNotFound) send("error", { code: "not_found", message: "Child not found" });
        else {
          console.error("chat failed:", err instanceof Error ? err.message : "unknown");
          send("error", { code: "server_error", message: "Something went wrong" });
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
