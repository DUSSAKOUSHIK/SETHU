// Voice route, Timeline and daily snapshot against PostgreSQL, with fake speech-to-text and LLM.
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { runDailySnapshots } from "@/lib/jobs/snapshot";
import { FakeProvider, setLlmForTests } from "@/lib/llm/provider";
import { setSttForTests, type Transcript } from "@/lib/stt/provider";
import { loadTimeline } from "@/lib/timeline/load";
import { addDays, todayISO } from "@/lib/track/dates";
import { jsonRequest } from "../helpers/http";
import { hasDb, makeFamily, removeFamilies } from "./helpers";

const voiceRoute = await import("@/app/api/chat/voice/route");
const consentRoute = await import("@/app/api/me/voice-consent/route");
const confirmRoute = await import("@/app/api/chat/drafts/[id]/confirm/route");
const logRoute = await import("@/app/api/logs/[id]/route");

let heard: Transcript = { text: "", confidence: 1 };
let sttCalls = 0;

function voiceRequest(token: string, childId: string, over: { id?: string; bytes?: number; type?: string } = {}) {
  const form = new FormData();
  form.set("audio", new Blob([new Uint8Array(over.bytes ?? 100)], { type: over.type ?? "audio/webm" }), "voice");
  form.set("childId", childId);
  form.set("clientMessageId", over.id ?? randomUUID());
  form.set("lang", "en");
  return new NextRequest("http://localhost/api/chat/voice", { method: "POST", headers: { cookie: `${SESSION_COOKIE}=${token}` }, body: form });
}

describe.skipIf(!hasDb)("voice, timeline and daily snapshot", () => {
  let A: Awaited<ReturnType<typeof makeFamily>>;
  let B: Awaited<ReturnType<typeof makeFamily>>;
  beforeAll(async () => {
    A = await makeFamily("voice-a");
    B = await makeFamily("voice-b");
    setSttForTests({
      transcribe: async () => {
        sttCalls++;
        return heard;
      },
    });
    setLlmForTests(
      new FakeProvider({
        redflag: () => ({ flag: false, category: "none", confidence: 0.05 }),
        router: () => ({ intents: [{ intent: "ACTIVITY", confidence: 0.95 }] }),
        extract: () => ({ events: [{ caption: "Played outside", tags: [], activities: ["played outside"], confidence: {} }], behaviours: [] }),
      }),
    );
  });
  afterAll(async () => {
    setSttForTests(null);
    setLlmForTests(null);
    await removeFamilies([A.parent.id, B.parent.id]);
  });

  const post = async (...args: Parameters<typeof voiceRequest>) => {
    const res = await voiceRoute.POST(voiceRequest(...args));
    return { status: res.status, body: await res.text() };
  };

  it("needs its own consent before any audio is processed", async () => {
    expect((await post(A.token, A.child.id)).status).toBe(403);
    expect(sttCalls).toBe(0);
    expect((await consentRoute.POST(jsonRequest("/x", "POST", { consent: false }, { token: A.token }))).status).toBe(422);
    expect((await consentRoute.POST(jsonRequest("/x", "POST", { consent: true }, { token: A.token }))).status).toBe(200);
  });

  it("refuses another parent's child, oversized and non-audio uploads before transcribing", async () => {
    expect((await post(A.token, B.child.id)).status).toBe(404);
    expect((await post(A.token, A.child.id, { bytes: 10 * 1024 * 1024 + 1 })).status).toBe(413);
    expect((await post(A.token, A.child.id, { type: "text/plain" })).status).toBe(422);
    expect(sttCalls).toBe(0);
  });

  it("unclear words are read back and nothing is stored", async () => {
    heard = { text: "He played outside today", confidence: 0.3 };
    const r = await post(A.token, A.child.id);
    expect(r.body).toContain("event: readback");
    expect(await prisma.message.count({ where: { conversation: { parentId: A.parent.id } } })).toBe(0);
  });

  it("an unclear safety concern is not held back: urgent card, nothing logged", async () => {
    heard = { text: "He stopped saying words", confidence: 0.2 };
    const r = await post(A.token, A.child.id);
    expect(r.body).toContain('"type":"urgent"');
    expect(await prisma.activityLog.count({ where: { childId: A.child.id } })).toBe(0);
  });

  it("clear words run the pipeline once; Save writes a voice log for the Timeline and snapshot", async () => {
    heard = { text: "He played outside today", confidence: 0.95 };
    const id = randomUUID();
    const first = await post(A.token, A.child.id, { id });
    expect(first.body).toContain("event: transcript");
    const calls = sttCalls;
    expect((await post(A.token, A.child.id, { id })).body).toContain('"duplicate":true');
    expect(sttCalls).toBe(calls); // a retry isn't transcribed again

    const draftId = /"draftId":"([^"]+)"/.exec(first.body)![1]!;
    await confirmRoute.POST(jsonRequest("/x", "POST", {}, { token: A.token }), { params: Promise.resolve({ id: draftId }) });
    const log = await prisma.activityLog.findFirstOrThrow({ where: { childId: A.child.id } });
    expect(log.kind).toBe("voice");

    const { days } = await loadTimeline(A.child.id);
    expect(days[0]!.logs[0]).toMatchObject({ caption: "Played outside", voice: true, meals: null });
    expect((await loadTimeline(B.child.id)).days).toEqual([]);

    const tomorrow = addDays(todayISO(), 1);
    await runDailySnapshots(tomorrow);
    await runDailySnapshots(tomorrow);
    const snaps = await prisma.dailySnapshot.findMany({ where: { childId: A.child.id } });
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.data).toMatchObject({ meals: null, activities: ["played outside"] });

    // Deleting the log removes it from the stored summary too.
    await logRoute.DELETE(jsonRequest("/x", "DELETE", undefined, { token: A.token }), { params: Promise.resolve({ id: log.id }) });
    expect(await prisma.dailySnapshot.count({ where: { childId: A.child.id } })).toBe(0);
  });

  it("withdrawing consent turns voice off", async () => {
    await consentRoute.DELETE(jsonRequest("/x", "DELETE", undefined, { token: A.token }));
    expect((await post(A.token, A.child.id)).status).toBe(403);
  });
});
