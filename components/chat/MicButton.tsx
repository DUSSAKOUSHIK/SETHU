"use client";

// Record a short voice note. Asks for voice consent first; the recording is never kept.
import { useEffect, useRef, useState } from "react";
import { tf, translator } from "@/lib/i18n";
import type { Lang } from "@/lib/validation/auth";
import { Button } from "@/components/ui";

export const MAX_RECORD_SECONDS = 60;

export function MicButton({
  lang,
  consented,
  busy,
  onAudio,
}: {
  lang: Lang;
  consented: boolean;
  busy: boolean;
  onAudio: (audio: Blob) => void;
}) {
  const t = translator(lang);
  const [agreed, setAgreed] = useState(consented);
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const discard = useRef(false);
  const starting = useRef(false);

  useEffect(() => setAgreed(consented), [consented]);

  // Leaving the page or closing the panel drops the recording and releases the microphone.
  useEffect(() => {
    discard.current = false;
    return () => {
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    if (seconds >= MAX_RECORD_SECONDS) {
      recorder.current?.stop();
      return;
    }
    const id = setTimeout(() => setSeconds((n) => n + 1), 1000);
    return () => clearTimeout(id);
  }, [recording, seconds]);

  async function start() {
    if (starting.current) return;
    starting.current = true;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream.getTracks().forEach((track) => track.stop());
      // The panel may have closed while the browser was asking for permission.
      if (discard.current) return release();
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        release();
        setRecording(false);
        const audio = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (!discard.current && audio.size) onAudio(audio);
      };
      recorder.current = rec;
      rec.start();
      setSeconds(0);
      setRecording(true);
    } catch {
      setError(t("voice.noMic"));
    } finally {
      starting.current = false;
    }
  }

  async function agree() {
    const res = await fetch("/api/me/voice-consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ consent: true }),
    });
    if (!res.ok) return setError(t("auth.error.generic"));
    setAgreed(true);
    setAsking(false);
    await start();
  }

  return (
    <div className="relative">
      {asking ? (
        <div role="group" aria-label={t("voice.consentTitle")} className="absolute right-0 bottom-full z-10 mb-2 w-72 rounded-2xl border border-line bg-white p-4 text-sm shadow-lg">
          <p className="font-extrabold">{t("voice.consentTitle")}</p>
          <p className="mt-1 text-muted">{t("voice.consentBody")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={() => void agree()}>{t("voice.agree")}</Button>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>{t("common.cancel")}</Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="absolute right-0 bottom-full z-10 mb-2 w-64 rounded-xl bg-warm px-3 py-2 text-sm font-semibold text-warm-ink">{error}</p>
      ) : null}
      <Button
        type="button"
        variant={recording ? "danger" : "secondary"}
        disabled={busy && !recording}
        aria-label={recording ? t("voice.stop") : t("voice.record")}
        title={recording ? t("voice.stop") : t("voice.record")}
        onClick={() => (recording ? recorder.current?.stop() : agreed ? void start() : setAsking(true))}
      >
        {recording ? (
          <span>■ {tf(lang, "voice.seconds", { n: seconds })}</span>
        ) : (
          <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        )}
      </Button>
    </div>
  );
}
