// Zod schemas for everything the model returns, plus the card and draft shapes.
import { z } from "zod";
import { AREAS, INTENSITIES, TIMES } from "@/lib/validation/track";
import { SESSION_MODES, SESSION_TYPES } from "@/lib/validation/cdc";

const conf = z.number().min(0).max(1).catch(0.8);
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const hm = z
  .string()
  .regex(/^\d{1,2}:\d{2}$/)
  .nullable()
  .optional()
  .catch(null)
  .transform((v) => v ?? null);

// ---------- Router ----------
export const INTENTS = ["ACTIVITY", "BEHAVIOUR", "SESSIONS", "TRACKSHEET", "OTHER"] as const;
export type Intent = (typeof INTENTS)[number];
export const routerSchema = z.object({
  intents: z.array(z.object({ intent: z.enum(INTENTS), confidence: conf })).min(1).max(5),
});

// ---------- Extraction ----------
export const extractedEventSchema = z.object({
  caption: z.string().trim().min(1).max(500),
  tags: z.array(z.string().trim().max(30)).max(10).catch([]),
  activities: z.array(z.string().trim().min(1).max(60)).max(10).catch([]),
  mood: nullableText(40),
  sleepText: nullableText(120),
  sleepStart: hm,
  sleepEnd: hm,
  meals: z.number().int().min(0).max(10).nullable().optional().catch(null).transform((v) => v ?? null),
  mealText: nullableText(120),
  dateText: nullableText(60),
  confidence: z.object({ date: conf.optional(), sleep: conf.optional(), meals: conf.optional() }).catch({}),
});

export const extractedBehaviourSchema = z.object({
  area: z.enum(AREAS),
  behaviour: z.string().trim().min(1).max(120),
  trackedName: nullableText(60),
  count: z.number().int().min(1).max(50).nullable().optional().catch(null).transform((v) => v ?? null),
  timeOfDay: z.enum(TIMES).nullable().optional().catch(null).transform((v) => v ?? null),
  intensity: z.enum(INTENSITIES).nullable().optional().catch(null).transform((v) => v ?? null),
  durationMin: z.number().int().min(1).max(600).nullable().optional().catch(null).transform((v) => v ?? null),
  before: nullableText(200),
  after: nullableText(200),
  isNewSkill: z.boolean().catch(false),
  isLostSkill: z.boolean().catch(false),
  dateText: nullableText(60),
  confidence: z.object({ count: conf.optional(), behaviour: conf.optional() }).catch({}),
});

export const extractionSchema = z.object({
  events: z.array(extractedEventSchema).max(5),
  behaviours: z.array(extractedBehaviourSchema).max(8),
});
export type Extraction = z.infer<typeof extractionSchema>;

// ---------- Sessions slots ----------
export const slotsSchema = z.object({
  area: nullableText(80),
  nearMe: z.boolean().catch(false),
  type: z.enum(SESSION_TYPES).nullable().catch(null),
  when: z.enum(["this_week", "next_week", "weekends"]).nullable().catch(null),
  language: z.enum(["en", "hi", "te"]).nullable().catch(null),
  mode: z.enum(SESSION_MODES).nullable().catch(null),
});
export type Slots = z.infer<typeof slotsSchema>;

// ---------- Feedback ----------
export const feedbackSchema = z.object({
  ack: z.string().trim().min(1).max(400),
  pattern: nullableText(300),
  tipNumbers: z.array(z.number().int().min(1).max(20)).max(5).catch([]),
  suggestCdc: z.boolean().catch(false),
});
export const guardrailSchema = z.object({ pass: z.boolean(), reason: z.string().max(300).catch("") });

// ---------- Draft (stored in Draft.payload) ----------
export interface DraftEvent {
  caption: string;
  tags: string[];
  activities: string[];
  mood: string | null;
  sleepText: string | null;
  sleepStart: string | null; // ISO datetime with +05:30 offset
  sleepEnd: string | null;
  sleepStartHm: string | null; // as the parent said it, kept so a date answer can re-resolve the times
  sleepEndHm: string | null;
  meals: number | null;
  mealText: string | null;
  date: string | null; // YYYY-MM-DD, null while the date question is open
}

export interface DraftBehaviour {
  area: (typeof AREAS)[number];
  behaviour: string;
  trackedBehaviourId: string | null;
  trackedName: string | null;
  count: number;
  timeOfDay: (typeof TIMES)[number] | null;
  intensity: (typeof INTENSITIES)[number] | null;
  durationMin: number | null;
  before: string | null;
  after: string | null;
  isNewSkill: boolean;
  isLostSkill: boolean;
  date: string | null;
  addToTrack: boolean;
}

export type Question =
  | { field: "date"; options: string[] }
  | { field: "count"; behaviourIndex: number; options: number[] };

export interface DraftPayload {
  childId: string;
  lang: "en" | "hi" | "hinglish" | "te";
  originalText: string;
  viaVoice?: boolean;
  messageClientId: string;
  events: DraftEvent[];
  behaviours: DraftBehaviour[];
  questions: Question[]; // still to ask, in order
  asked: number; // how many questions asked so far (max 2)
  saved?: { logIds: string[]; entryIds: string[]; savedAt: string };
}

// ---------- Cards ----------
export interface ConfirmRow {
  label: string;
  value: string;
}

export type Card =
  | {
      type: "confirm";
      draftId: string;
      rows: ConfirmRow[];
      behaviours: { index: number; label: string; addToTrack: boolean }[];
      dates: string[];
      status: "confirming" | "saved" | "undone";
    }
  | { type: "clarify"; draftId: string; question: string; chips: { label: string; value: string }[]; answer?: string }
  | {
      type: "feedback";
      tips: string[];
      moreTips: string[];
      sessionsHref: string;
      demo: boolean;
    }
  | {
      type: "sessions";
      results: {
        id: string;
        title: string;
        type: string;
        centreName: string;
        area: string;
        phone: string;
        days: string[];
        startTime: string;
        endTime: string;
        nextDate: string;
        distanceKm: number | null;
        mode: string;
        feeText: string | null;
        isDemo: boolean;
      }[];
      total: number;
      seeAllHref: string;
      note: string;
      alternatives: { label: string; href: string }[];
    }
  | {
      type: "urgent";
      category: string;
      centre: { name: string; phone: string; isDemo: boolean } | null;
      emergency: "112";
    }
  | { type: "trackSuggest"; childId: string; name: string; area: string; direction: "want_less" | "want_more" | "just_watch"; days: number }
  | {
      type: "trackWeek";
      weekStart: string;
      days: string[];
      rows: { name: string; cells: number[]; total: number; trend: string; badge: boolean }[];
      href: string;
    }
  | { type: "links"; links: { label: string; href: string }[] };

export interface MannoReply {
  text: string;
  cards: Card[];
  lang: "en" | "hi" | "hinglish" | "te";
  flagged?: { category: string } | null;
}
