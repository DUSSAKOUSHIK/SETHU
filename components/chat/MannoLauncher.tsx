"use client";

// Floating "Chat with Manno" button + right-side panel, shown only on /track and /sessions.
// Mounted once in the app layout so the conversation and the open state survive moving between pages.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { translator } from "@/lib/i18n";
import type { Lang } from "@/lib/validation/auth";
import type { PageContext } from "@/lib/validation/chat";
import { chipsFor, contextLine, type PanelPage } from "@/lib/chat/chips";
import { isValidISODate, mondayOf, todayISO } from "@/lib/track/dates";
import { Composer, MessageList } from "./Thread";
import { useChat, type ChatMessage } from "./useChat";

export const PANEL_STORAGE_KEY = "sethu.mannoPanel.open";

interface ChildOption {
  id: string;
  firstName: string;
  nickname: string | null;
}

interface Props {
  lang: Lang;
  childOptions: ChildOption[];
  parentArea: string | null;
  hasLocation: boolean;
  voice: { consented: boolean } | null;
}

const readOpen = () => {
  try {
    return sessionStorage.getItem(PANEL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};
const writeOpen = (open: boolean) => {
  try {
    sessionStorage.setItem(PANEL_STORAGE_KEY, open ? "1" : "0");
  } catch {
    // Private mode etc.: the panel still works, it just won't remember.
  }
};

export function MannoLauncher(props: Props) {
  const pathname = usePathname();
  const search = useSearchParams();
  const page: PanelPage | null = pathname === "/track" ? "track" : pathname === "/sessions" ? "sessions" : null;
  const child = props.childOptions.find((c) => c.id === search.get("child")) ?? props.childOptions[0];
  if (!child) return null;
  // Keyed by child: a different child means a different conversation.
  return <Launcher key={child.id} {...props} child={child} page={page} search={search} />;
}

function Launcher({
  lang,
  child,
  page,
  search,
  parentArea,
  hasLocation,
  voice,
}: Props & { child: ChildOption; page: PanelPage | null; search: { get(key: string): string | null } }) {
  const t = translator(lang);
  const router = useRouter();
  const name = child.nickname || child.firstName;
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [badged, setBadged] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const returnFocus = useRef(false);

  // Visible week on /track (never a future week) and visible filters on /sessions.
  const today = todayISO();
  const weekParam = search.get("week");
  const visibleWeek = (() => {
    const w = weekParam && isValidISODate(weekParam) ? mondayOf(weekParam) : mondayOf(today);
    return w > mondayOf(today) ? mondayOf(today) : w;
  })();
  const urlArea = search.get("area");
  const urlHasLocation = Boolean(search.get("lat") && search.get("lng"));
  // Same order as the sessions page: URL area, URL location, saved location, saved area.
  const area = urlArea || (urlHasLocation || hasLocation ? t("panel.yourLocation") : parentArea);

  const pageContext = useCallback((): PageContext | undefined => {
    if (page === "track") return { page: "track", weekStart: visibleWeek };
    if (page === "sessions") {
      const f = (k: string) => search.get(k) || undefined;
      return {
        page: "sessions",
        filters: {
          // Without a typed area Manno uses the saved location, exactly like the page does.
          area: urlArea || (urlHasLocation || hasLocation ? undefined : parentArea || undefined),
          type: f("type") as never,
          language: f("lang") as never,
          when: f("when") as never,
          mode: f("mode") as never,
        },
      };
    }
    return undefined;
  }, [page, visibleWeek, search, urlArea, urlHasLocation, hasLocation, parentArea]);

  const loadBadges = useCallback(async () => {
    if (page !== "track") return;
    const res = await fetch(`/api/track/sheet?childId=${child.id}&weekStart=${visibleWeek}`);
    if (!res.ok) return;
    const body = (await res.json()) as { sheet: { badges: { name: string }[] } };
    setBadged(body.sheet.badges[0]?.name ?? null);
  }, [page, child.id, visibleWeek]);

  const chat = useChat({
    lang,
    childId: child.id,
    initialMessages: [],
    pageContext,
    // Live update: re-render the page behind (the visible week on /track) without a full reload.
    onDataChanged: () => {
      router.refresh();
      void loadBadges();
    },
  });

  const { setMessages } = chat;

  // Restore open/closed for this browser tab.
  useEffect(() => {
    setOpen(readOpen());
  }, []);

  // Load the same conversation as /chat the first time the panel opens.
  useEffect(() => {
    if (!open || loaded) return;
    setLoaded(true);
    void fetch(`/api/chat/history?childId=${child.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { messages: (ChatMessage & { cards: ChatMessage["cards"] })[] } | null) => {
        if (!body) return;
        const history = body.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, cards: m.cards ?? [] }));
        setMessages((current) => [...history, ...current.filter((c) => !history.some((h) => h.id === c.id))]);
      });
  }, [open, loaded, child.id, setMessages]);

  useEffect(() => {
    if (open) void loadBadges();
  }, [open, loadBadges]);

  // Focus: composer on open, the button again on close.
  useEffect(() => {
    if (open && page) inputRef.current?.focus();
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [open, page]);

  const setAndRemember = useCallback((next: boolean) => {
    setOpen(next);
    writeOpen(next);
  }, []);
  const close = useCallback(() => {
    returnFocus.current = true;
    setAndRemember(false);
  }, [setAndRemember]);

  // Esc closes the panel (but not while a page dialog such as Quick add is open).
  useEffect(() => {
    if (!open || !page) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, page, close]);

  if (!page) return null;
  const chips = chipsFor(page, lang, { badged });

  return (
    <>
      {/* Keeps the floating button from covering the last row of the page. */}
      <div aria-hidden className="h-24" />

      {!open ? (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setAndRemember(true)}
          aria-label={t("panel.open")}
          className="fixed right-6 bottom-6 z-40 inline-flex min-h-11 items-center gap-2 rounded-full bg-teal px-5 py-3 font-bold text-white shadow-lg shadow-ink/20 transition-colors hover:bg-teal-dark"
        >
          <ChatIcon />
          {t("panel.open")}
        </button>
      ) : (
        <section
          role="dialog"
          aria-modal="false"
          aria-label={t("panel.open")}
          className="fixed top-0 right-0 z-40 flex h-dvh w-full flex-col border-l border-line bg-white shadow-2xl shadow-ink/20 md:w-[400px]"
          style={{ animation: "manno-slide-in 180ms ease-out" }}
        >
          <header className="flex items-center gap-3 border-b border-line px-4 py-3">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-soft font-extrabold text-teal-dark">
              M
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-extrabold">Manno</p>
              <p className="truncate text-sm text-muted" data-testid="manno-context">
                {contextLine(page, lang, { childName: name, weekStart: visibleWeek, area })}
              </p>
            </div>
            <Link
              href="/chat"
              aria-label={t("panel.full")}
              title={t("panel.full")}
              className="grid h-11 w-11 place-items-center rounded-xl text-teal hover:bg-teal-soft"
            >
              <ExpandIcon />
            </Link>
            <button
              type="button"
              onClick={close}
              aria-label={t("panel.close")}
              className="grid h-11 w-11 place-items-center rounded-xl text-ink hover:bg-paper"
            >
              <CloseIcon />
            </button>
          </header>

          <MessageList
            lang={lang}
            childName={name}
            messages={chat.messages}
            actions={chat.actions}
            onRetry={chat.retry}
            onReadback={chat.resolveReadback}
            busy={chat.busy}
            className="flex-1 px-4 py-4"
          />

          <div className="flex gap-2 overflow-x-auto border-t border-line px-3 pt-3" role="group" aria-label={t("panel.suggestions")}>
            {chips.map((c) => (
              <button
                key={c}
                type="button"
                disabled={chat.busy}
                onClick={() => void chat.send(c)}
                className="min-h-11 shrink-0 rounded-full border border-line bg-white px-3 text-sm font-bold hover:border-teal hover:text-teal disabled:opacity-60"
              >
                {c}
              </button>
            ))}
          </div>
          <Composer ref={inputRef} lang={lang} childName={name} busy={chat.busy} onSend={(text) => void chat.send(text)} inputId="manno-panel-composer" rows={1} voice={voice ? { ...voice, onAudio: (a) => void chat.sendVoice(a) } : undefined} />
        </section>
      )}
    </>
  );
}

const ChatIcon = () => (
  <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </svg>
);
const ExpandIcon = () => (
  <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
  </svg>
);
const CloseIcon = () => (
  <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
