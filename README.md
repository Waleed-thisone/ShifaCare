# ShifaCare Family Clinic — AI Clinic Booking Assistant

**AI understands, code decides.** A patient types in English or Roman Urdu; the assistant understands the request, the backend checks the real schedule, the patient confirms on a card, and only then is the booking saved. The AI never decides availability, never saves anything, and never sees other patients' data.

- **Live link:** TBD
- **Video:** TBD
- **Team:** TBD

## Stack

- Next.js 15 (App Router) + TypeScript + Tailwind CSS v4, lucide-react icons, Inter
- PostgreSQL (Supabase) via Prisma, with raw-SQL partial unique indexes for double-booking prevention
- Deterministic parser first; an LLM (OpenRouter, JSON extractor only) as a fallback for messy phrasing
- NDJSON streaming for staged loading messages ("Checking Dr. Nadia Rehman's availability on Friday 18 December 2026…")
- Cookie session auth (JWT), role-based access (patient / reception / doctor)

## Features

- Book, reschedule and cancel by chat, in English or Roman Urdu ("parson busy hoon, Friday kar do")
- Confirmation card before every change — proposing never mutates; only Confirm saves
- Double-booking blocked by the database, with nearest free slots offered as one-tap alternatives
- Edge cases handled by code: closed weekends, doctor off-days, outside hours, off-grid times, past dates, patient double-booking themselves
- Safety guards: emergencies are directed to 1122 with no booking; no medical advice; privacy probes refused (own appointments only)
- Reception screen: all appointments with filters, availability strip (booked vs free slots), full change-history feed, one-click demo reset
- Works with the AI completely down (parser-only mode); confirm/decline never call the AI
- Mobile-first (375 px), loading/success/error states on every action

## Architecture

```
Patient message
  -> Guards (emergency / privacy / medical advice)        [code]
  -> Parser (deterministic) -> AI extractor fallback      [understanding only]
  -> Date/time resolution from CLINIC_TODAY               [code, never the model]
  -> Schedule + validation engine (availability, overlap) [code + database]
  -> Proposal: reply + Confirm card + alternatives        [nothing saved yet]
  -> Patient presses Confirm
  -> Transaction: re-validate + write + change log        [partial unique index]
  -> Reception sees the change; old slot is free
```

Key safety properties: every query is scoped by the session user; the model returns phrases ("day after tomorrow"), never computed dates; replies are built from database results via templates; all relative dates come from one `CLINIC_TODAY` setting.

## Setup and run

```bash
npm install
cp .env.example .env        # fill in the values below
npx prisma migrate deploy   # schema + partial unique indexes
npm run db:seed             # demo users + 3 seed appointments
npm run dev                 # http://localhost:3000
```

Other commands: `npm test` (unit tests), `npm run build`, `npm run smoke` (end-to-end checks against `BASE_URL`).

## Environment variables

Names only — see `.env.example` for placeholders. Never commit real values.

| Name | Purpose |
|---|---|
| `CLINIC_TODAY` | The clinic's "today" for all relative dates (demo: 2026-12-15) |
| `DATABASE_URL` | Pooled Postgres connection (runtime) |
| `DIRECT_URL` | Direct Postgres connection (migrations) |
| `SESSION_SECRET` | Session cookie signing secret (32+ random chars) |
| `AI_BASE_URL`, `AI_API_KEYS` | Comma-separated AI provider keys (rotated pool) |
| `AI_MODEL` | Model id (JSON-output capable) |
| `AI_FALLBACK_BASE_URL` | Optional second OpenAI-compatible provider |
| `AI_FALLBACK_API_KEY` | Fallback provider key |
| `AI_FALLBACK_MODEL` | Fallback model id |
| `AI_DISABLED` | `true` = parser-only mode (dev/testing) |

## Demo logins

Password for every account: `Demo123!`

| Email | Role | Name |
|---|---|---|
| reception@shifacare.example | Reception | Reception |
| bilal@shifacare.example | Patient | Bilal Hassan |
| usama@shifacare.example | Patient | Usama Tariq |
| rabia@shifacare.example | Patient | Rabia Anwar |
| hira@shifacare.example | Patient | Hira Siddiqui |
| nadia@shifacare.example | Doctor | Dr. Nadia Rehman |
| kashif@shifacare.example | Doctor | Dr. Kashif Mir |
| amna@shifacare.example | Doctor | Dr. Amna Farooq |

Seed appointments: Bilal with Dr. Nadia Thu 17 Dec 11:00 · Usama with Dr. Kashif Wed 16 Dec 16:00 · Rabia (for her child) with Dr. Amna Thu 17 Dec 11:00. Reception can restore this seed anytime with **Reset demo data**.

## API summary

| Method + path | Role | Purpose |
|---|---|---|
| `POST /api/login` / `POST /api/logout` / `GET /api/me` | public / any | Session auth |
| `GET /api/health` | public | DB + index + clinic-date check |
| `GET /api/my-appointments` | Patient | Own upcoming appointments |
| `GET /api/chat/history` | Patient | Last 50 messages incl. card states |
| `POST /api/chat` | Patient | NDJSON stream: stage events, then result |
| `POST /api/chat/confirm` / `decline` / `pick-alternative` | Patient | Apply / discard / re-propose |
| `GET /api/reception/appointments` / `history` | Reception | All appointments + change feed |
| `POST /api/reception/reset` | Reception | Restore seed data |
| `GET /api/doctor/appointments` | Doctor | Own upcoming appointments |

Business outcomes (`slot_taken`, `expired`, rejections) return HTTP 200 with an `outcome` field; only true errors use `{ error: { code, message } }`.

## Known limitations

- Single clinic, fixed doctor roster and hours (schema is clinic-id-ready, see below)
- Demo auth only: no signup, email verification, OTP or password reset
- Rate limiting is in-memory (per instance)
- Reception updates by 15-second polling, not websockets
- No SMS/email reminders, waitlist, or payments yet
- Assistant understands booking intents only — by design it gives no medical advice

## Scalability notes

- **Clinic-id-ready schema:** adding `clinicId` to doctors/appointments turns this into a multi-clinic product without redesigning queries.
- **Stateless API:** all state lives in Postgres; the app scales horizontally behind any load balancer.
- **DB-level concurrency guarantee:** partial unique indexes on (doctor, start) and (patient, start) for BOOKED rows make double-booking impossible even under simultaneous confirms — the loser gets alternatives, not an error.
- **Audit log:** every booking change writes a ChangeLog row (who, what, old → new), powering the reception history feed.
- **Role-based access:** session-scoped queries everywhere; the model never receives other patients' data.
- **Swappable AI provider:** the extractor is one OpenAI-compatible call behind a key pool + circuit breaker; parser-first keeps cost and latency low and the system fully functional with AI disabled.
