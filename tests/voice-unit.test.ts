import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanKeyterms, ElevenLabsProvider, toTranscript } from "@/lib/stt/provider";

afterEach(() => vi.unstubAllGlobals());

describe("speech-to-text", () => {
  it("drops keyterms the provider would reject", () => {
    expect(cleanKeyterms(["Aarav", "Aarav", null, "<Tantrums>", "one two three four five six", "x".repeat(51)])).toEqual(["Aarav", "Tantrums"]);
  });

  it("averages word probabilities and treats missing scores as unclear", () => {
    const t = toTranscript({ text: " hi there ", words: [{ type: "word", logprob: 0 }, { type: "spacing", logprob: -9 }, { type: "word", logprob: Math.log(0.5) }] });
    expect(t).toEqual({ text: "hi there", confidence: 0.75 });
    expect(toTranscript({ text: "hi" }).confidence).toBe(0);
  });

  it("sends the model, language hint and keyterms; English is auto-detected", async () => {
    const forms: FormData[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      forms.push(init.body as FormData);
      return Response.json({ text: "ok", words: [] });
    });
    const stt = new ElevenLabsProvider("test-key");
    await stt.transcribe(new Blob(["a"]), { lang: "te", keyterms: ["Aarav", "Tantrums"] });
    await stt.transcribe(new Blob(["a"]), { lang: "en", keyterms: [] });
    expect(forms[0]!.get("model_id")).toBe("scribe_v3");
    expect(forms[0]!.get("language_code")).toBe("te");
    expect(forms[0]!.getAll("keyterms")).toEqual(["Aarav", "Tantrums"]);
    expect(forms[1]!.has("language_code")).toBe(false);
  });
});
