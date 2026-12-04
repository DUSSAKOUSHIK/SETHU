# Decisions

Choices made where the spec was open or ambiguous. Each uses the safest reading.

## Phase 1

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Git repo | `sethu/` is its own git repo (`git init`), not part of the parent folder's repo | The enclosing repo's root is the user's home directory; committing there would be wrong. |
| 2 | Auth library | Hand-rolled HS256 JWT (`jose`) in an httpOnly cookie, not Auth.js v5 | Allowed by the spec; smaller, fully testable, and Edge-safe for middleware. |
| 3 | Password hashing | `bcryptjs`, cost 12; passwords capped at 72 bytes | Pure JS (no native build on Windows). bcrypt ignores bytes past 72, so longer ones are rejected instead of silently truncated. |
| 4 | Rate limit meaning | "5 attempts / 15 min" = 5 **failed** attempts per (email + IP) in a sliding window. Once reached, **every** attempt for that key gets 429 (even the right password) until the window passes. A success clears the counter. | Counting only failures avoids locking out normal users; refusing a correct password after the limit stops brute-force without leaking which guess was right. |
| 5 | Rate-limit storage | In process memory | Single-process demo. Next step: move to a PostgreSQL table if the app ever runs on more than one instance. |
| 6 | Session freshness | Each page and API call re-reads the parent from the DB | A deleted account is logged out everywhere at once; role changes apply immediately. |
| 7 | Self-promotion | `PUT /api/me` is `.strict()`; `role`, `email` and `passwordHash` can't be changed | Prevents a parent from making themselves admin. |
| 8 | Delete account | `DELETE /api/me` needs `{ "confirm": true }` plus a two-step button in Settings; DB cascades remove everything | Guards against accidental deletion. |
| 9 | Location precision | "Use my location" rounds to 3 decimals (~100 m) before saving | Enough for "near me", less precise than a home address. |
| 10 | Pre-login language | Stored in a non-httpOnly `sethu_lang` cookie (not sensitive). After login, `Parent.preferredLang` is used. | Lets the sign-up and log-in pages switch language. |
| 11 | Login `next` redirect | Only same-site relative paths are allowed (`lib/safe-redirect.ts`) | Prevents open redirects. |
| 12 | Banned-word list | The spec's EN words plus Hindi/Telugu equivalents (असामान्य, लक्षण, विकार, అసాధారణ, లక్షణ, రుగ్మత). **TODO: review** | Rule 1 should hold in every UI language. |
| 13 | Translations | HI, Hinglish and TE strings were written by the agent. **TODO: review by native speakers** | No reviewed copy was provided. |
| 14 | Seed data | 6 fake centres (phones `040-0000-00xx`); **one unverified centre and one expired session on purpose**, for the Phase 3 tests. Tips are general and marked `DEMO DATA — TODO: review`. Seed only deletes demo rows. | Never invent real CDC data; the seed is safe to re-run. |
| 15 | Seed admin | `admin@sethu.test` / `Admin@1234` (override with `SEED_ADMIN_PASSWORD`) | The spec asks for an admin but names no credentials. Demo only. |
| 16 | DB checks | Extra SQL CHECK constraints: `count` 1–50, `meals` NULL or 0–10, lowercase email | Defence in depth behind Zod. |
| 17 | PostgreSQL version | Works on 16+; this machine has 17 (port 5433) and 18 (port 5432) | No PG16-only features are used. |
| 18 | Tests without a DB | Auth route tests use an in-memory Prisma fake (`tests/helpers/fake-db.ts`) | Unit tests run anywhere. CI also runs `migrate deploy` + seed against real Postgres. |
| 19 | Placeholders | Track sheet, CDC sessions, Chat and Timeline are placeholder pages in Phase 1 | Filled in Phases 2–5. |
| 20 | LLM provider | `LLM_PROVIDER=groq` (key supplied by the user, kept in `.env` only) | The provider is behind the `LlmProvider` interface in Phase 4. |

## Phase 2

| # | Topic | Decision | Why |
|---|---|---|---|
| 21 | Rule windows | Rules 1 (safety) and 2 (lost skill) look at the **4 weeks ending with the shown week**. Rules 4 and 5 look at the shown week only. | "Came up lately" needs a window; 4 weeks matches the longest export. TODO: review. |
| 22 | Rule 3 "min 5/week" | The two most recent weeks (W-1 and W) must each be ≥ 5, and W-2 must be > 0. Each step must be ≥ +50 % (inclusive, so 6 → 9 counts). | A rise from zero isn't a percentage. TODO: review. |
| 23 | Rule 4 "new behaviour" | New = no entries for that behaviour in the 4 weeks before the shown week; seen on ≥ 4 **distinct days**. **Not applied to `want_more` behaviours.** | A new skill showing up often is good news, not something to flag. TODO: review. |
| 24 | Rule 5 | Counts distinct days with any `strong` entry, not the number of entries. | Matches "on ≥ 3 days". |
| 25 | Part-week trend | For the current week, "vs last week" compares with last week **up to the same weekday**. | Otherwise every Monday would read "↓ fewer". |
| 26 | Grid rows | Rows are tracked behaviours with status `active` or `paused` (paused rows are greyed). `suggested` behaviours (from Manno, Phase 4) are hidden until accepted. Entries without a tracked behaviour get their own row, grouped by name. | Nothing logged is ever hidden. |
| 27 | Delete vs pause | "Stop tracking" deletes the behaviour **and its entries** after a confirm that suggests Pause instead. Pause keeps everything. | Avoids orphaned entries showing up as unexplained rows. |
| 28 | Duplicate names | Quick add with a "new behaviour" whose name matches an existing one (case-insensitive) reuses it. POST `/api/track/behaviours` with a duplicate name returns 409. | One row per behaviour. |
| 29 | Idempotency | Re-sending a `clientMessageId` returns the original entry with **200** and `duplicate: true`. Reusing another parent's id returns **409**, without revealing that entry. | Safe retries, no cross-parent leak. |
| 30 | Behaviour names | Quick add asks for the behaviour name in English (hint shown), because stored data is English and goes into the CDC export. `nameLocal` is kept for a later local label. | Spec: "Stored data is English." |
| 31 | PDF fonts | The export uses PDFKit's built-in Helvetica (Latin only). Text in Telugu/Devanagari is replaced with "(written in another script - see the app)". Next step: embed Noto Sans Telugu / Devanagari. | No bundled font files yet; avoids broken glyphs. |
| 32 | Export range | "Last 2/4 weeks" = the current week plus the previous 1/3 weeks. | Simple, predictable. |
| 33 | Integration tests | API tests run against a separate PostgreSQL database (`DATABASE_URL_TEST`, name must contain "test"). It is migrated and seeded before each run; tests clean up their own rows. Skipped if the variable is unset. | Real SQL behaviour (unique keys, cascades, `mode: insensitive`) can't be faked faithfully. |
| 34 | Seed spread | Seed entries are spread over the week with a fixed mixed order, varied per behaviour. | The earlier "every 3rd day" spread put everything on Mon/Thu. |

## Phase 3

| # | Topic | Decision | Why |
|---|---|---|---|
| 35 | Area → map point | Typed areas are matched against a small built-in list of ~17 Hyderabad localities with approximate coordinates (`lib/cdc/areas.ts`, incl. Telugu/Hindi spellings). If no match, the area is checked against verified centres' `area` field. If still unknown, **all** sessions are shown without distances, with a note. **TODO: review**; next step: a geocoding API. | No geocoding service in the demo; never guess a location. |
| 36 | Default radius | 10 km by default; "Wider area" goes to the 25 km maximum (the MCP limit). | Keeps "near me" meaningful. |
| 37 | Online sessions | Online sessions ignore the radius (no travel needed). Their distance isn't shown and they get no Directions button. | Distance doesn't matter for online. |
| 38 | Date range | "Next 4 weeks" by default. This week = today to Sunday; next week = Mon–Sun; weekends = Sat/Sun in the next 4 weeks. A session shows only if it is valid **and** meets on at least one day in the range; "Next:" shows that first date. | "Valid in the date range" alone would list a Wednesday-only group under "weekends". |
| 39 | Sort | Distance (unknown last), then the soonest date, then start time. | Spec. |
| 40 | Location precedence | URL `lat/lng` → URL `area` → the parent's saved location → their saved area. The area box is prefilled from the profile. "Use my location" passes rounded coordinates in the URL and doesn't change the profile. | Least surprise; location is saved only from Settings. |
| 41 | Saved sessions | Only sessions at verified centres can be saved; saving is idempotent. The "Saved sessions" view ignores filters and shows saved sessions that still meet in the next 4 weeks. | Nothing unverified reaches a parent. |
| 42 | Unverified centres | Hidden from search, centre details and Save. Visible only in `/admin`, marked "(unverified)". | Spec: only verified centres. |
| 43 | Admin editor | English only (internal tool). Admin role is checked in middleware **and** in each handler, re-read from the DB, so a forged token can't help. Tips containing diagnostic words are rejected with 422. | Defence in depth; Rule 1 also covers tips. |
| 44 | Shared search | `lib/cdc/search.ts` (`searchSessions`, `nearestCentre`) and `sessionSearchSchema` are built for reuse by the Phase 4 MCP tools `search_cdc_sessions` and `nearest_cdc`. | One source of truth for directory data. |
| 45 | "Today" | Always computed in Asia/Kolkata (`todayISO()`), including in the admin UI. | The admin table first used UTC and missed an expired session early in the Indian morning. |

## Phase 4

| # | Topic | Decision | Why |
|---|---|---|---|
| 46 | LLM | Groq, model `openai/gpt-oss-120b`, JSON mode, temperature 0–0.3, behind `LlmProvider` (`lib/llm/provider.ts`). A scripted `FakeProvider` is used for offline tests. Zod-invalid output gets one retry with the errors, then a safe fallback. | Spec: any model with strict JSON; this was the strongest multilingual model the key could use. |
| 47 | Deterministic where it matters | Red-flag keywords, the time resolver, "is this X?" and refusal detection, session slot keywords, and all confirm/clarify/urgent/refusal wording are code or fixed templates (`lib/manno/templates.ts`), not model output. The model does language understanding (routing, extraction to English, feedback wording, slot filling) and a second-opinion red-flag classifier. | Safety rules (1, 3, 4, 10) must hold even when the model is wrong. |
| 48 | Feedback tips | The model only **chooses tip numbers** from the approved list; the card shows tip text verbatim from the DB. Model text (acknowledgement + one pattern) goes through a regex guardrail (banned and deficit words in 4 languages, reply script, ≤ 4 sentences) and an LLM guardrail. Fail → regenerate once → else a fixed template. | Rule 2: only approved tips, with nothing unchecked shown. |
| 49 | Streaming | The reply is fully built and guarded, then streamed over SSE in small pieces. | Text can't be guarded before it exists; nothing unchecked reaches the parent. |
| 50 | Red-flag classifier | Keywords for all 4 languages are always checked (Latin phrases on word boundaries). The LLM classifier flags at confidence ≥ `REDFLAG_MIN_CONFIDENCE` (default 0.4). If the classifier is down, the keyword result stands. **Lists are TODO: review by a clinician.** | Low threshold as the spec asks, without blocking every message during an outage. |
| 51 | Urgent + injury (eval 18) | An urgent message never saves anything. For **self-injury / injury** only, Manno also offers a confirm card for a `safety` track entry, which is saved only if the parent taps Save (then badge rule 1 applies). | Reconciles Rule 3 ("nothing is logged") with eval 18 ("safety entry + badge"). |
| 52 | "Is this X?" (evals 7, 23) | Detected deterministically in 4 languages and answered with a fixed reply that never repeats the label, plus links to an assessment search and the track sheet. | Rule 1 must not depend on the model. |
| 53 | Dates (Rule 4) | `lib/time-resolver`: today/yesterday/last night, aaj/kal/parso (resolved by past or future verb; verb-less → ask), Telugu ఇవాళ/నిన్న/మొన్న/రేపు, weekday names → ask between the two most recent. No day words → today (shown on the card). Future days → ask. Sleep: bedtime 6–11 with no morning word = evening; overnight = D → D+1. | Ask, don't guess; but don't ask when there is nothing to guess. |
| 54 | Questions | At most 2 questions per draft, one per turn. Date first; count only if the parent gave a count above 1 that the model is unsure of. Never a count question for a positive first. | Spec: ONE question, max 2. |
| 55 | Meals | Saved only if the message mentions food or eating (keyword check in 4 languages); otherwise `null`, even if the model says 0. | Spec: null = unknown, never coerced to 0. |
| 56 | Tracked-behaviour matching | The model only returns a behaviour **name**; the save tool matches it to the child's tracked behaviours by a normalised name (`lib/track/names.ts`). No ids come from the model. | Rule 8 / "never accepts raw DB fields from the model". |
| 57 | Behaviours not on the sheet | With "Add to track sheet" ticked and no matching tracked behaviour, the entry is saved untracked (it shows as its own row). After 3+ days in 14, Manno offers a trackSuggest card; **only the parent's tap** (`POST /api/chat/track-suggest`) adds it to the sheet and links the earlier entries. The MCP tool `suggest_tracked_behaviour` exists (status `suggested` only) but the pipeline doesn't call it automatically. | Eval 20: "created only after tap". |
| 58 | Gentle line | After a save, if a saved behaviour has a "worth discussing" badge this week, one gentle line is added, once per behaviour per week (stored in `Conversation.state`). | Eval 22. |
| 59 | Conversation state | `Conversation.state` holds small conversation-level state (pending sessions search, gentle lines and suggestions already shown). The XState machine is per message and isn't persisted. | Only these facts need to survive between messages. |
| 60 | Background jobs | Not used in Phase 4. The track-rules check after Save runs synchronously, because the reply needs its result. pg-boss is left for the Phase 5 daily snapshot job. | Simpler and correct; nothing here needs a queue yet. |
| 61 | Evals | `evals/manosetu-poc.json` holds all 23 Section 13 cases (the "existing 12" didn't exist in this repo). They run with **Vitest** (`pnpm eval`) against the real pipeline, LLM and test DB, not promptfoo. | promptfoo pulls in native modules (better-sqlite3) that this machine's Windows Application Control already blocked once; the Vitest runner checks the same things. |
| 62 | Reply language | Script decides Telugu/Hindi; Roman text is Hinglish if it uses common Hindi words; otherwise the header language. The header switcher saves the parent's preferred language. | Rule 9. |
| 63 | Saved state in history | Save / Undo / clarify answers update the original card inside stored messages, so reloading the chat shows the right state. Undo is allowed for 10 s (+5 s network grace). | Spec: Undo for 10 s. |
| 64 | Audit | Every MCP tool call writes `AuditLog` with ids and enums kept and free text replaced by "[text]". | Privacy. |

## Floating Manno panel

| # | Topic | Decision | Why |
|---|---|---|---|
| 65 | Where it lives | `MannoLauncher` is mounted once in the `(app)` layout and renders only on `/track` and `/sessions`, so the conversation and open state survive moving between them. Other pages (and `/login`, onboarding, admin) never render it. | One chat state for both pages. |
| 66 | Shared chat code | `ChatView`'s logic moved into `useChat` + `MessageList` / `Composer` (`components/chat/`), used by `/chat` and the panel. Behaviour on `/chat` is unchanged. | The spec asks to reuse the same conversation, streaming and cards. |
| 67 | pageContext | Optional, Zod-validated (`lib/validation/chat.ts`, strict, no future weeks, enum filters). It only supplies defaults: the visible week for track-sheet answers and feedback, and the visible filters/area for session searches. The red-flag screen, refusals, "is this X?", MCP tools and ownership checks run exactly as before. | Rules must not depend on what the page says. |
| 68 | Chip answers | "How were tantrums this week?" and "Why is X marked?" are answered from fixed templates using the sheet data, including the actual badge rules. "Anything free" keeps only sessions whose directory fee text says free; "closest" names the nearest result. "Add something that happened today" asks the parent to describe it. | Deterministic, no invented data. |
| 69 | Live update | After Save / Undo / Track it in the panel, `router.refresh()` re-renders the page behind it (the visible week's grid) without a reload. | Spec: live update. |
| 70 | Chips language | Chips and the context line are translated like the rest of the UI (the English text matches the spec). | Consistency with the 4 UI languages. |
| 71 | Rate limits | The LLM provider retries short per-minute limits but gives up after ~25 s in total (or when the API asks for a wait over 20 s), so an exhausted daily quota gives a quick "couldn't follow" reply instead of a long spinner. | Found while testing: the free Groq tier's 200k tokens/day ran out. |
| 72 | E2E | Playwright (`pnpm e2e`) runs against the production build on :3000 with the locally installed Chrome (`channel: chrome`, no browser download). Each test signs up and deletes its own parent. Tests 2–3 use the real LLM. | Isolated, repeatable, no demo-data changes. |

## Phase 5

| # | Topic | Decision | Why |
|---|---|---|---|
| 73 | Speech-to-text | ElevenLabs `scribe_v3` behind `SttProvider` (`lib/stt/provider.ts`). Audio is passed through and never stored by Sethu. Zero-retention mode is not requested (ElevenLabs offers it to enterprise accounts only). **TODO: review** the provider's retention terms before real use. | Spec. |
| 74 | Voice consent | Separate from sign-up consent: asked on the first mic tap, withdrawable in Settings, checked by the server on every upload. The text says the recording, child name and tracked behaviour names go to ElevenLabs. | Spec: separate voice consent. |
| 75 | Language hints, keyterms | Hindi and Hinglish hint `hi`; Telugu `te`; English is auto-detected. Keyterms: child name, nickname, tracked behaviour names. Keyterms add a provider surcharge. A Hinglish parent gets a Hinglish reply even if the transcript is Devanagari. | Don't force another spoken language into English; Rule 9. |
| 76 | "Unclear" | Mean word probability below `STT_MIN_CONFIDENCE` (0.6) → editable read-back; nothing is stored or acted on until the parent sends it. **Exception:** if the red-flag keywords match, it goes straight to the urgent path. | Ask, don't guess; Rule 3 comes first. |
| 77 | Recording limits | 60 s in the browser, 10 MB on the server. | Short notes; bounds cost. |
| 78 | Timeline | Activity logs and track entries by day, 14 days per page, read live. Logs can be deleted there; track entries are edited on the track sheet. | The spec names the page but not its content. |
| 79 | Daily snapshot | pg-boss job at 00:30 Asia/Kolkata (and at server start) writes `DailySnapshot` for days with logs in the last 7 days. Deleting, editing or undoing a log refreshes the stored summary. No page reads it yet. `JOBS_ENABLED=false` turns jobs off. | The spec asks for the job but not what it feeds; stored copies must not outlive deleted data. |
