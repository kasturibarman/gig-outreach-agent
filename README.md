# India Gig-Industry Founder Outreach Agent

An [`eve`](https://eve.dev/docs) durable AI agent that discovers founders and COOs at Indian gig-economy, quick-commerce, delivery, staffing, and fleet companies via **Apollo**, waterfall-enriches verified work emails via **FullEnrich**, researches each company for real hiring/expansion signals, and creates personalized **Gmail drafts** pitching your Meituan-style frontline-to-manager training pipeline.

> **Drafts only by default:** the agent creates Gmail drafts (`users.drafts.create`) so you review every email before clicking Send.

## Architecture

- `agent/instructions.md` — System prompt with India gig ICP, Meituan career-ladder positioning, and strict email rules.
- `agent/tools/`
  - `search_apollo_founders.ts` — Apollo `mixed_people/api_search` (zero enrichment credits used), India + 11–500 employees, 3 gig sub-niches (`delivery_qcomm`, `services_staffing`, `fleet_warehouse`).
  - `submit_fullenrich_batch.ts` — FullEnrich v2 async bulk email waterfall lookup.
  - `check_fullenrich_batch.ts` — Manual polling fallback when no public webhook URL is configured locally.
  - `list_pipeline_leads.ts` — Postgres pipeline counts, daily limit tracker, and active enrichment batches.
  - `research_company.ts` — SSRF-safe public site fetcher scanning `/`, `/about`, `/careers`, `/blog`, `/news` for India gig-ops signals (`hub manager`, `dark store`, `shift lead`, expansion cities, etc.).
  - `save_and_create_gmail_draft.ts` — Validates email copy against strict rules (word count, banned phrases, no links, no `"middle man"`), checks suppression + daily cap + idempotency, saves to Postgres, and creates a plain-text Gmail draft.
  - `suppress_lead.ts` — Permanent opt-out / bounce / domain exclusion list.
- `agent/channels/fullenrich.ts` — Webhook handler at `POST /eve/v1/fullenrich/webhook` with HMAC-SHA1 (`X-Signature-SHA1`) verification over the raw request body.
- `agent/schedules/daily-outreach.ts` — Runs weekdays at **09:30 AM IST** (`Asia/Kolkata`).
- `sql/001_init.sql` & `scripts/migrate.mjs` — PostgreSQL schema & migration runner.

## Quickstart

### 1. Configure `.env`

```powershell
Copy-Item .env.example .env
```

Fill in:
- **Local AI (Ollama — no API key or credit card):**
  - Install from https://ollama.com/download
  - Pull a tool-calling model: `ollama pull qwen3:8b` (or `qwen3:4b` on 8 GB RAM)
  - Optional `.env` overrides: `OLLAMA_MODEL=qwen3:8b`, `OLLAMA_BASE_URL=http://localhost:11434/v1`, `OLLAMA_CONTEXT_LENGTH=64000`
- `DATABASE_URL` (local Postgres, Neon, or Supabase; set `DATABASE_SSL=true` if required)
- `APOLLO_API_KEY` (needs `mixed_people_api_search` permission)
- `FULLENRICH_API_KEY` (Bearer token; also verifies webhook HMAC-SHA1 signatures)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GMAIL_SENDER_EMAIL`
  - Enable **Gmail API** in Google Cloud Console.
  - Use a **secondary Google Workspace domain** (e.g., `tryyourbrand.com`) configured with SPF, DKIM, and DMARC and warmed up for 2–3 weeks.
  - Request scope `https://www.googleapis.com/auth/gmail.compose` when generating your OAuth refresh token.
- `PUBLIC_WEBHOOK_BASE_URL` (deployed URL or tunnel URL like ngrok/Cloudflare Tunnel; leave empty locally to use `check_fullenrich_batch` polling).
- `SENDER_NAME`, `COMPANY_NAME`, `PROOF_POINT`, `DAILY_LEAD_LIMIT` (recommended starting value: `15`).

### 2. Run the PostgreSQL migration

```powershell
npm run db:migrate
```

### 3. Run the agent locally

Interactive REPL:

```powershell
npm exec -- eve dev
```

Try asking the agent:
- `"Check my pipeline counts."`
- `"Find 10 quick-commerce/delivery founders in India and submit them to FullEnrich."`
- `"Draft custom emails for all enriched leads."`
- `"Suppress example.com because they opted out."`

Trigger the scheduled job manually during dev (`eve dev` exposes the local dev route):

```powershell
curl -X POST http://localhost:2000/eve/v1/dev/schedules/daily-outreach
```

### 4. Typecheck & build

```powershell
npm run typecheck
npm run build
```

## Notes on Deliverability & Compliance

- Keep `DAILY_LEAD_LIMIT` at `10–15` in week 1, `20–30` in weeks 2–3, and monitor bounce rates (`< 2%`).
- Immediately suppress any opt-out or bounce via `suppress_lead`.
- Review drafts in Gmail → Drafts before sending, and feed recurring edits back into `agent/instructions.md`.
