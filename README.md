# Sethu (demo)

Sethu is a web app for parents of young children. Parents can keep a behaviour track sheet, find CDC
(Child Development Centre) sessions, and chat with **Manno**, an assistant that logs the day and gives
gentle feedback. It never diagnoses.

> **Demo only.** Tips, keyword lists and CDC centres are fake and marked `DEMO DATA` / `TODO: review`.

Stack: Next.js 15 (App Router) · TypeScript strict · Tailwind 4 · PostgreSQL + Prisma · Zod · Luxon · Vitest.
The full spec is in [`BUILD_PROMPT.md`](BUILD_PROMPT.md). Design choices are in [`DECISIONS.md`](DECISIONS.md).

## Local setup

1. Install PostgreSQL 16 or newer (pgAdmin is included on Windows). In pgAdmin, create a login role
   `sethu_app` with a password, then create a database `sethu_demo` owned by that role.
   Prisma's `migrate dev` also needs that role to be allowed to create databases (**CREATEDB**), for its shadow database.
   SQL equivalent (run as `postgres`):
   ```sql
   CREATE ROLE sethu_app LOGIN PASSWORD 'choose-a-password' CREATEDB;
   CREATE DATABASE sethu_demo OWNER sethu_app;
   ```
2. `cp .env.example .env` and fill it in. Set `DATABASE_URL` with your password and port.
   For `AUTH_SECRET`, use 32+ random characters, e.g. from
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
3. `pnpm install`
4. `pnpm prisma migrate dev`. The tables then appear in pgAdmin under *sethu_demo › Schemas › public › Tables*.
5. `pnpm prisma db seed`
6. `pnpm dev`, then open http://localhost:3000. Sign up, or use a demo account.
7. `pnpm test` runs unit tests, plus API integration tests if `DATABASE_URL_TEST` is set.
   For those, create a second database (e.g. `CREATE DATABASE sethu_test OWNER sethu_app;`). Its name must contain "test".
   The tests migrate and seed it before running.
8. `pnpm eval` runs the 23 Manno evals (Section 13) against the real LLM: set `LLM_PROVIDER=groq`, `LLM_API_KEY` and
   `LLM_MODEL` (e.g. `openai/gpt-oss-120b`) in `.env`. Takes a few minutes; it uses the test database.

### Demo accounts (created by the seed)

| Role | Email | Password |
|---|---|---|
| Parent (child "Aarav", 3 weeks of entries) | `demo@sethu.test` | `Demo@1234` |
| Admin | `admin@sethu.test` | `Admin@1234` |

Optional: set `ELEVEN_API_KEY` in `.env` to show the microphone in the chat (without it, voice is hidden).
The daily snapshot job runs inside the app server; set `JOBS_ENABLED=false` to turn it off.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server on :3000 |
| `pnpm test` | Vitest unit + integration tests (offline; the chat uses a scripted fake LLM) |
| `pnpm eval` | Manno evals with the real LLM |
| `pnpm e2e` | Playwright tests (run `pnpm build` first; uses your installed Chrome) |
| `pnpm typecheck` / `pnpm lint` | TypeScript and ESLint |
| `pnpm prisma migrate dev` | Apply migrations |
| `pnpm prisma db seed` | Reset and re-create demo data (only demo rows are touched) |

## Build status

- [x] **Phase 1:** foundation, sign up / log in, onboarding, sidebar, Settings, delete account, i18n (EN/HI/Hinglish/TE)
- [x] **Phase 2:** Track sheet (weekly grid, Quick add, day details, trends, positive firsts, "worth discussing" badges, PDF export)
- [x] **Phase 3:** CDC sessions (search by area or location, filters, Call / Directions / Save, demo badge, admin directory editor)
- [x] **Phase 4:** Chat with Manno (EN / HI / Hinglish / TE: logging with confirm cards, gentle feedback, session search, urgent card, track sheet card; MCP tools; evals)
- [x] **Phase 5:** voice notes (consent, read-back when unclear), Timeline page, daily snapshot job

## Not in the demo yet (next steps)

- Email verification and password reset (next step: Resend).
- Rate-limit storage that works across multiple server instances.
- A geocoding API for areas outside the built-in Hyderabad list.
- Unicode fonts in the PDF export (Telugu / Devanagari).
- The free Groq tier allows 200k tokens/day for `openai/gpt-oss-120b`; a full eval run uses a large share of it.
