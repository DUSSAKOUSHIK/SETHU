// Stores the parent's message, runs Manno, stores the reply. Idempotent on clientMessageId (Rule 6).
import { DateTime } from "luxon";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getLlm, type LlmProvider } from "@/lib/llm/provider";
import { connectSethuTools } from "@/lib/mcp/server";
import { ZONE } from "@/lib/time-resolver";
import type { Lang } from "@/lib/validation/auth";
import { detectLang } from "./lang";
import { runManno } from "./machine";
import type { Card, DraftPayload, MannoReply } from "./schemas";
import type { ConversationState, Turn } from "./types";
import type { ParsedPageContext } from "@/lib/validation/chat";

export const DRAFT_TTL_HOURS = 24;

export class ChildNotFound extends Error {}

export async function getConversation(parentId: string, childId: string) {
  const existing = await prisma.conversation.findFirst({ where: { parentId, childId }, orderBy: { createdAt: "asc" } });
  return existing ?? prisma.conversation.create({ data: { parentId, childId, state: {} } });
}

export interface ChatResult {
  duplicate: boolean;
  reply: MannoReply & { routes?: string[] };
  parentMessageId: string;
  mannoMessageId: string | null;
}

export async function handleChatMessage(input: {
  parentId: string;
  childId: string;
  text: string;
  headerLang: Lang;
  clientMessageId: string;
  llm?: LlmProvider;
  now?: DateTime;
  pageContext?: ParsedPageContext | null;
  /** The words were spoken: logs saved from them are marked as voice notes. */
  viaVoice?: boolean;
}): Promise<ChatResult> {
  const parent = await prisma.parent.findUniqueOrThrow({
    where: { id: input.parentId },
    select: { id: true, area: true, lat: true, lng: true },
  });
  const child = await prisma.child.findFirst({
    where: { id: input.childId, parentId: input.parentId },
    select: { id: true, firstName: true, nickname: true },
  });
  if (!child) throw new ChildNotFound();
  const conversation = await getConversation(parent.id, child.id);
  // A Hinglish speaker's voice note may come back in Devanagari; the reply stays in Hinglish.
  const detected = detectLang(input.text, input.headerLang);
  const lang = input.viaVoice && input.headerLang === "hinglish" && detected === "hi" ? "hinglish" : detected;

  const replay = async (): Promise<ChatResult | null> => {
    const pm = await prisma.message.findUnique({ where: { clientMessageId: input.clientMessageId }, include: { conversation: true } });
    if (!pm) return null;
    if (pm.conversation.parentId !== parent.id) throw new ChildNotFound(); // never reveal another family's message
    const mm = await prisma.message.findUnique({ where: { clientMessageId: `${input.clientMessageId}:reply` } });
    return {
      duplicate: true,
      parentMessageId: pm.id,
      mannoMessageId: mm?.id ?? null,
      reply: { text: mm?.text ?? "", cards: (mm?.card as Card[] | null) ?? [], lang: (mm?.lang as Lang) ?? lang },
    };
  };
  const earlier = await replay();
  if (earlier) return earlier;

  let parentMessage;
  try {
    parentMessage = await prisma.message.create({
      data: { conversationId: conversation.id, role: "parent", text: input.text, lang, clientMessageId: input.clientMessageId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await replay();
      if (again) return again;
    }
    throw err;
  }

  const state = (conversation.state ?? {}) as ConversationState;
  const turn: Turn = {
    text: input.text,
    lang,
    headerLang: input.headerLang,
    now: (input.now ?? DateTime.now()).setZone(ZONE),
    messageClientId: input.clientMessageId,
    parent,
    child,
    state,
    pageContext: input.pageContext ?? null,
  };
  const tools = await connectSethuTools({ parentId: parent.id });
  try {
    const reply = await runManno(turn, {
      llm: input.llm ?? getLlm(),
      tools,
      createDraft: async (payload: DraftPayload, status) => {
        const d = await prisma.draft.create({
          data: {
            conversationId: conversation.id,
            payload: { ...payload, viaVoice: input.viaVoice ?? false } as unknown as Prisma.InputJsonValue,
            status,
            expiresAt: new Date(Date.now() + DRAFT_TTL_HOURS * 3600 * 1000),
          },
          select: { id: true },
        });
        return d.id;
      },
    });

    if (reply.flagged) {
      await prisma.$transaction([
        prisma.message.update({ where: { id: parentMessage.id }, data: { flagged: true } }),
        prisma.alert.create({ data: { parentId: parent.id, childId: child.id, messageId: parentMessage.id, category: reply.flagged.category } }),
      ]);
    }
    await prisma.conversation.update({ where: { id: conversation.id }, data: { state: state as Prisma.InputJsonValue } });
    const mm = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: "manno",
        text: reply.text,
        lang: reply.lang,
        card: reply.cards as unknown as Prisma.InputJsonValue,
        clientMessageId: `${input.clientMessageId}:reply`,
      },
    });
    return { duplicate: false, reply, parentMessageId: parentMessage.id, mannoMessageId: mm.id };
  } finally {
    await tools.close();
  }
}

/** Stores a follow-up Manno message (after Save, Undo or a clarify answer). */
export async function storeMannoMessage(conversationId: string, reply: MannoReply, key: string) {
  return prisma.message.create({
    data: {
      conversationId,
      role: "manno",
      text: reply.text,
      lang: reply.lang,
      card: reply.cards as unknown as Prisma.InputJsonValue,
      clientMessageId: `${key}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    },
  });
}
