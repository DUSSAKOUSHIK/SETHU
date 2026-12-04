import { redirect } from "next/navigation";
import { currentParent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { daySnapshot, weekSnapshot } from "@/lib/chat/snapshot";
import { voiceFor } from "@/lib/stt/consent";
import type { Card } from "@/lib/manno/schemas";
import { ChatView, type ChatMessage } from "@/components/chat/ChatView";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const parent = await currentParent();
  if (!parent) redirect("/login");
  const { child: childParam } = await searchParams;
  const children = await prisma.child.findMany({
    where: { parentId: parent.id },
    select: { id: true, firstName: true, nickname: true },
    orderBy: { createdAt: "asc" },
  });
  const child = children.find((c) => c.id === childParam) ?? children[0];
  if (!child) redirect("/onboarding/child");

  const [history, day, week, voice] = await Promise.all([
    prisma.message.findMany({
      where: { conversation: { parentId: parent.id, childId: child.id } },
      select: { id: true, role: true, text: true, card: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    daySnapshot(child.id),
    weekSnapshot(child.id),
    voiceFor(parent.id),
  ]);
  const messages: ChatMessage[] = history.reverse().map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    cards: (m.card as Card[] | null) ?? [],
  }));

  return (
    <ChatView
      key={child.id}
      lang={parent.preferredLang}
      child={child}
      initialMessages={messages}
      initialDay={day}
      initialWeek={week}
      voice={voice}
    />
  );
}
