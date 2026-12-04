"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { translator } from "@/lib/i18n";
import { LANGS, type Lang } from "@/lib/validation/auth";
import type { DaySnapshot, WeekSnapshot } from "@/lib/chat/snapshot";
import { Select } from "@/components/ui";
import { SidePanel } from "./SidePanel";
import { Composer, MessageList } from "./Thread";
import { useChat, type ChatMessage } from "./useChat";

export type { ChatMessage } from "./useChat";

interface Props {
  lang: Lang;
  child: { id: string; firstName: string; nickname: string | null };
  initialMessages: ChatMessage[];
  initialDay: DaySnapshot;
  initialWeek: WeekSnapshot;
  /** null when speech-to-text isn't set up. */
  voice: { consented: boolean } | null;
}

export function ChatView({ lang, child, initialMessages, initialDay, initialWeek, voice }: Props) {
  const t = translator(lang);
  const router = useRouter();
  const name = child.nickname || child.firstName;
  const [day, setDay] = useState(initialDay);
  const [week, setWeek] = useState(initialWeek);

  async function refreshPanel() {
    const [d, w] = await Promise.all([
      fetch(`/api/snapshot?childId=${child.id}&range=day`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/snapshot?childId=${child.id}&range=week`).then((r) => (r.ok ? r.json() : null)),
    ]);
    if (d) setDay(d);
    if (w) setWeek(w);
  }

  const chat = useChat({ lang, childId: child.id, initialMessages, onDataChanged: () => void refreshPanel() });

  async function changeLang(next: Lang) {
    await fetch("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ preferredLang: next }) });
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section className="flex min-h-[70vh] min-w-0 flex-col rounded-2xl border border-line bg-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h1 className="text-xl font-extrabold">{t("chat.title")}</h1>
          <label className="flex items-center gap-2 text-sm font-semibold text-muted">
            <span>{t("chat.replyLang")}</span>
            <Select value={lang} onChange={(e) => void changeLang(e.target.value as Lang)} className="w-auto min-w-32" aria-label={t("chat.replyLang")}>
              {LANGS.map((l) => (
                <option key={l} value={l}>{t(`lang.${l}`)}</option>
              ))}
            </Select>
          </label>
        </header>

        <MessageList
          lang={lang}
          childName={name}
          messages={chat.messages}
          actions={chat.actions}
          onRetry={chat.retry}
          onReadback={chat.resolveReadback}
          busy={chat.busy}
          className="flex-1 px-4 py-5 md:px-6"
        />
        <Composer lang={lang} childName={name} busy={chat.busy} onSend={(text) => void chat.send(text)} inputId="composer" voice={voice ? { ...voice, onAudio: (a) => void chat.sendVoice(a) } : undefined} />
      </section>

      <SidePanel lang={lang} day={day} week={week} />
    </div>
  );
}
