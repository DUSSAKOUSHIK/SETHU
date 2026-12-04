"use client";

// Message list and composer, shared by /chat and the floating Manno panel.
import { forwardRef, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { tf, translator } from "@/lib/i18n";
import type { Lang } from "@/lib/validation/auth";
import { Button } from "@/components/ui";
import { CardView, type CardActions } from "./Cards";
import { MicButton } from "./MicButton";
import type { ChatMessage } from "./useChat";

export function MessageList({
  lang,
  childName,
  messages,
  actions,
  onRetry,
  onReadback,
  busy,
  className = "",
}: {
  lang: Lang;
  childName: string;
  messages: ChatMessage[];
  actions: CardActions;
  onRetry: (m: ChatMessage) => void;
  onReadback: (id: string, text: string | null) => void;
  busy: boolean;
  className?: string;
}) {
  const t = translator(lang);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  return (
    <ol className={`space-y-4 overflow-y-auto ${className}`} aria-live="polite">
      <li className="max-w-[85%] rounded-2xl rounded-tl-sm bg-teal-soft px-4 py-3 text-ink">{tf(lang, "chat.welcome", { child: childName })}</li>
      {messages.map((m) => (
        <li key={m.id} className={m.role === "parent" ? "flex flex-col items-end" : "flex flex-col items-start"}>
          {m.text || m.pending ? (
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 whitespace-pre-wrap ${
                m.role === "parent" ? "rounded-tr-sm bg-teal text-white" : "rounded-tl-sm bg-paper text-ink"
              }`}
            >
              {m.text || <span className="text-muted">{t("chat.thinking")}</span>}
            </div>
          ) : null}
          {m.readback !== undefined ? <Readback lang={lang} heard={m.readback} busy={busy} onDone={(text) => onReadback(m.id, text)} /> : null}
          {m.unheard ? <p className="text-sm font-semibold text-warm-ink">{t("voice.unheard")}</p> : null}
          {m.failed ? (
            <p className="mt-1 flex items-center gap-2 text-sm text-warm-ink">
              {t("chat.error")}
              <button type="button" className="min-h-11 font-bold underline" onClick={() => onRetry(m)}>
                {t("chat.retry")}
              </button>
            </p>
          ) : null}
          {m.cards.length ? (
            <div className="mt-2 w-full max-w-xl space-y-2">
              {m.cards.map((c, i) => (
                <CardView key={`${m.id}-${i}`} card={c} actions={actions} />
              ))}
            </div>
          ) : null}
        </li>
      ))}
      <div ref={endRef} />
    </ol>
  );
}

function Readback({ lang, heard, busy, onDone }: { lang: Lang; heard: string; busy: boolean; onDone: (text: string | null) => void }) {
  const t = translator(lang);
  const [text, setText] = useState(heard);
  return (
    <div className="w-full max-w-xl rounded-2xl border border-line bg-white p-4">
      <p className="mb-2 text-sm font-bold">{t("voice.readback")}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={1000}
        aria-label={t("voice.readback")}
        className="w-full rounded-xl border border-line px-3 py-2 focus:border-teal focus:outline-none"
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" disabled={busy || !text.trim()} onClick={() => onDone(text)}>{t("chat.send")}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onDone(null)}>{t("voice.discard")}</Button>
      </div>
    </div>
  );
}

export const Composer = forwardRef<
  HTMLTextAreaElement,
  { lang: Lang; childName: string; busy: boolean; onSend: (text: string) => void; inputId: string; rows?: number; voice?: { consented: boolean; onAudio: (audio: Blob) => void } }
>(function Composer({ lang, childName, busy, onSend, inputId, rows = 2, voice }, ref) {
  const t = translator(lang);
  const [text, setText] = useState("");
  const placeholder = tf(lang, "chat.placeholder", { child: childName });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    onSend(text);
    setText("");
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(e);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3">
      <label htmlFor={inputId} className="sr-only">{placeholder}</label>
      <textarea
        ref={ref}
        id={inputId}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        rows={rows}
        maxLength={1000}
        placeholder={placeholder}
        className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-white px-3.5 py-2.5 focus:border-teal focus:outline-none"
      />
      {voice ? <MicButton lang={lang} consented={voice.consented} busy={busy} onAudio={voice.onAudio} /> : null}
      <Button type="submit" disabled={busy || !text.trim()}>{t("chat.send")}</Button>
    </form>
  );
});
