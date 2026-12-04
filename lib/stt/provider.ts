// Speech-to-text behind one small interface. Audio is passed straight through and never stored by Sethu.
import type { Lang } from "@/lib/validation/auth";

export interface Transcript {
  text: string;
  /** 0–1: mean word probability. */
  confidence: number;
}

export interface SttProvider {
  transcribe(audio: Blob, opts: { lang: Lang; keyterms: string[] }): Promise<Transcript>;
}

export class SttError extends Error {}

/** UI language → language hint. English is left to auto-detect, so another spoken language isn't forced into it. */
export const LANGUAGE_HINT: Record<Lang, string | null> = { en: null, hi: "hi", hinglish: "hi", te: "te" };

export const minSttConfidence = () => Number(process.env.STT_MIN_CONFIDENCE || 0.6);
export const sttConfigured = () => Boolean(process.env.ELEVEN_API_KEY);

/** ElevenLabs limits: ≤ 50 characters, ≤ 5 words, none of <>{}[]\ */
export function cleanKeyterms(terms: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const raw of terms) {
    const t = (raw ?? "").replace(/[<>{}[\]\\]/g, " ").replace(/\s+/g, " ").trim();
    if (t && t.length <= 50 && t.split(" ").length <= 5) out.add(t);
  }
  return [...out].slice(0, 50);
}

interface ScribeResponse {
  text?: string;
  words?: { type?: string; logprob?: number }[];
}

export function toTranscript(body: ScribeResponse): Transcript {
  const probs = (body.words ?? [])
    .filter((w) => w.type === "word" && typeof w.logprob === "number")
    .map((w) => Math.exp(w.logprob!));
  // No word scores means we can't tell how good it is, so treat it as unclear.
  const confidence = probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : 0;
  return { text: (body.text ?? "").trim(), confidence };
}

export class ElevenLabsProvider implements SttProvider {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.elevenlabs.io",
  ) {}

  async transcribe(audio: Blob, { lang, keyterms }: { lang: Lang; keyterms: string[] }): Promise<Transcript> {
    const form = new FormData();
    form.set("model_id", "scribe_v3");
    form.set("file", audio, "voice");
    form.set("tag_audio_events", "false");
    const hint = LANGUAGE_HINT[lang];
    if (hint) form.set("language_code", hint);
    for (const k of keyterms) form.append("keyterms", k);
    const res = await fetch(`${this.baseUrl}/v1/speech-to-text`, {
      method: "POST",
      headers: { "xi-api-key": this.apiKey },
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new SttError(`STT HTTP ${res.status}`);
    return toTranscript((await res.json()) as ScribeResponse);
  }
}

let override: SttProvider | null = null;

export function getStt(): SttProvider {
  if (override) return override;
  const key = process.env.ELEVEN_API_KEY;
  if (!key) throw new SttError("ELEVEN_API_KEY is not set");
  return new ElevenLabsProvider(key, process.env.ELEVEN_BASE_URL || undefined);
}

export function setSttForTests(p: SttProvider | null) {
  override = p;
}
