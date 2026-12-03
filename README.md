# PULSE: Website Uptime Monitor

PULSE checks your websites every minute and tells you, in simple words, whether each one is **UP**, **SLOW**, or **DOWN**, and *why*.

## Demo

![PULSE demo: add a website, see it go DOWN with a self-signed SSL certificate, read the AI explanation, open the response-time chart, remove the website](docs/demo.gif)

**What the demo shows (about 1 minute):**

1. The **Overview** dashboard: KPI cards, websites that need attention, and the monitored websites table.
2. **Add website**: `self-signed.badssl.com` is added and shows as *Pending*.
3. The background worker checks it. After a **Refresh** it is **DOWN** with the reason *"SSL certificate is self-signed"*. The wait for the first check is cut from the video.
4. **Explain why** opens the AI explanation: a summary in simple words, the likely cause, evidence, next steps, and the verified facts from the database.
5. The **website details** page: KPI cards and the response-time chart, where the failed check appears as a red dot with a tooltip.
6. **Remove**: the monitor is deleted after confirmation.

> Prefer a video? The same demo is available as [`docs/demo.mp4`](docs/demo.mp4) (1.8 MB). The GIF is 4.8 MB.

---

## Requirements checklist

| # | Requirement | Where it is |
|---|---|---|
| 1 | **Add and remove websites** to monitor | **Add website** button (Overview / Monitors), trash icon on each row, or the trash button on the details page. Pause/resume is also supported. |
| 2 | **Dashboard** with each site's status (UP / SLOW / DOWN), uptime %, and a response-time chart | Overview page (KPI cards, status, uptime %, 24h history bars) and each website's details page (response-time chart for 1h / 24h / 7d). |
| 3 | **AI explains the cause** in simple words (e.g. *"SSL certificate expired"*) | **Explain why** / **Why?** buttons open a panel that starts with an *In simple words* summary, then the likely cause and what to do next. |
| 4 | **README**: how to run, how checks work, how the AI works | This file: [How to run](#how-to-run-locally), [How checks work](#how-monitoring-checks-work), [How the AI explanation works](#how-the-ai-explanation-works). |

---

## Screenshots

### Overview: is everything OK?
Four KPI cards summarise the last 24 hours (overall uptime, websites by status, failed and slow checks per hour). **Needs attention** lists every website that is DOWN or SLOW with a one-line reason, and the footer of the table explains what each status means.

![Overview dashboard](docs/screenshots/01-overview.png)

### AI explanation
Click **Explain why** on any problem. The panel starts with an *In simple words* summary, then the likely cause, the evidence and what to do next. The facts at the bottom come straight from the database, not from the AI. A badge shows whether Groq (**AI · model**) or the built-in rules wrote the answer.

![AI explanation panel](docs/screenshots/02-ai-explanation.png)

### Website details and response-time chart
KPI cards show the latest response time, 24-hour uptime, last check and uptime for every window. On the chart, the dashed amber line is the SLOW threshold (2 s) and red dots at 0 ms mark failed checks. Every individual check and incident is listed below the chart.

![Monitor details with response-time chart](docs/screenshots/03-monitor-details.png)

### Add a website

![Add website dialog](docs/screenshots/04-add-website.png)

### Incidents and Settings

| Incidents | Settings |
|---|---|
| ![Incidents](docs/screenshots/05-incidents.png) | ![Settings](docs/screenshots/06-settings.png) |

### Dark mode

![Dark mode](docs/screenshots/07-overview-dark.png)

---

## How it is built

```text
 ┌──────────────────────┐   HTTP/JSON    ┌───────────────────────┐
 │  frontend/ (Next.js) │ ─────────────▶ │ backend/ API server   │
 │  dashboard UI, SWR   │ ◀───────────── │ (node:http, port 4000)│
 │  polls every 15 s    │                └──────────┬────────────┘
 └──────────────────────┘                           │ SQL
                                                    ▼
                                         ┌───────────────────────┐
                                         │  PostgreSQL (Neon)    │
                                         │  websites, checks,    │
                                         │  incidents, events,   │
                                         │  explanations, ...    │
                                         └──────────▲────────────┘
                                                    │ SQL
 ┌──────────────────────┐   HEAD/GET     ┌──────────┴────────────┐
 │  Monitored websites  │ ◀───────────── │ backend/ worker       │
 │  (the internet)      │                │ cron tick every 10 s  │
 └──────────────────────┘                └───────────────────────┘
                     Groq LLM ◀── API "explain" endpoint (optional)
```

Three processes, one database:

1. **Frontend** (`frontend/`): a Next.js dashboard. It only talks to the API and never sees the DB or API keys.
2. **API** (`backend/src/api/`): a small REST server for adding/removing sites, reading stats and charts, and asking for explanations.
3. **Worker** (`backend/src/worker/`): runs the actual checks in the background and writes results to the database.

```text
├── frontend/               # Next.js App Router dashboard UI (deploys to Vercel)
│   ├── src/app/            # Overview, Monitors, Website details, Incidents, Settings pages
│   │   └── globals.css     # Design tokens (light + dark) and shared component classes
│   ├── src/components/     # Layout shell, page header, KPI cards, table, chart, modals, explanation drawer
│   └── src/lib/            # Types, formatting (incl. plain-language reasons), API client
├── backend/                # Standalone Node.js backend (deploys to Render)
│   ├── db/migrations/      # Raw SQL schema
│   ├── scripts/migrate.ts  # Migration runner
│   └── src/
│       ├── api/            # REST API server, router, routes
│       ├── worker/         # Background monitoring worker
│       └── server/
│           ├── monitoring/ # probe.ts (HTTP check), classify.ts (UP/SLOW/DOWN), ssrf.ts, url.ts
│           ├── ai/         # explain.ts (Groq), rules.ts (fallback), facts.ts (verified facts)
│           └── db/         # pg pool + one repository file per table
├── docs/                   # demo.gif / demo.mp4 and screenshots used in this README
├── package.json            # Workspace root scripts
├── render.yaml             # Render blueprint (API web service + worker)
└── THIRD_PARTY_NOTICES.md  # License for the adapted dashboard template
```

### UI design

The dashboard layout is adapted from the [Capitalio dashboard template](https://ui.watermelon.sh/dashboard/capitalio-dashboard) by Watermelon UI (MIT, see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)): a sidebar with a lifted active item, an inset content frame, KPI cards with dark icon tiles and small charts, tinted status tags, and tables with a rounded header bar. It is rebuilt with plain Tailwind classes and CSS variables (no shadcn/ui dependency) and adjusted for monitoring:

- **IBM Plex Sans / Mono** for text and technical values.
- **Status colors are reserved** for UP / SLOW / DOWN and always come with a text label, so status never depends on color alone.
- **No decorative gradients**: the template's gradient fills and conic icon badges are replaced with solid fills.
- **Light and dark themes** come from one set of tokens in `globals.css` (toggle in the sidebar footer).

---

## How to run locally

**Requirements:** Node.js 20+ and a PostgreSQL database (a free [Neon](https://neon.tech) database works).

### 1. Configure environment variables

Copy the examples and fill them in. `.env` files are git-ignored, so never commit keys.

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

| File | Variable | Required | Meaning |
|---|---|---|---|
| `backend/.env` | `DATABASE_URL` | yes | PostgreSQL connection string |
| | `PORT` | no (`4000`) | API port |
| | `CORS_ORIGIN` | no (`*`) | Frontend origin(s), e.g. `http://localhost:3000` |
| | `GROQ_API_KEY` | no | Turns on AI explanations. Without it PULSE uses built-in rules. Get one free at [console.groq.com](https://console.groq.com). |
| | `GROQ_MODEL` | no | Default `openai/gpt-oss-20b` |
| `frontend/.env` | `NEXT_PUBLIC_API_URL` | no | API base URL, default `http://localhost:4000` |

### 2. Install and create the database tables

```bash
npm install
npm run db:migrate
```

### 3. Start the three processes (three terminals, from the repo root)

```bash
npm run dev:api       # REST API      -> http://localhost:4000
npm run dev:worker    # checks websites in the background
npm run dev:frontend  # dashboard     -> http://localhost:3000
```

Open http://localhost:3000 and click **Add website**. The sidebar footer shows **Worker online** when the worker is running.

**Good URLs to try:**

| URL | Expected result |
|---|---|
| `https://example.com` | UP |
| `https://postman-echo.com/delay/3` | SLOW (takes ~3 s) |
| `https://httpbin.org/status/503` | DOWN: Service unavailable (HTTP 503) |
| `https://expired.badssl.com` | DOWN: SSL certificate expired |
| `https://this-domain-does-not-exist-12345.com` | Rejected when adding (DNS lookup fails) |

### 4. Quality checks

```bash
npm run typecheck
npm run lint
npm test          # 27 unit tests: classification, SSRF, URL parsing, AI rules, router
npm run build
```

---

## How monitoring checks work

### How often

- The worker wakes up **every 10 seconds** (`node-cron`) and picks up every website whose next check is due.
- Each website is checked **every 60 seconds** by default (configurable in **Settings**, 30 s to 1 h).
- **Check now** on a website's page makes it due immediately, so it is checked within about 10 seconds.
- Up to **8 websites are checked in parallel**. A database "lease" ensures only one worker runs checks even if you start two.

### What one check does

1. Sends an HTTP **`HEAD`** request (no body download). If the server rejects HEAD (any 4xx/5xx, reset, or invalid reply), it tries **`GET`** instead. Many servers do not support HEAD properly.
2. Follows up to **5 redirects**, re-checking each hop.
3. Measures the **response time** from the start of the request until the response headers arrive.
4. Gives up after the **request timeout** (default **10 s**).
5. If the result is DOWN, **retries once** after 0.5 s before confirming it (configurable 0 to 3 retries). This avoids false alarms from one dropped packet.

### What counts as UP, SLOW, or DOWN

| Status | Rule (defaults) | Example |
|---|---|---|
| **UP** | HTTP status **200-399** and response time **under 2,000 ms** | `example.com` answers 200 in 250 ms |
| **SLOW** | HTTP status **200-399** but response time **2,000 ms or more** | Answers 200 after 3.5 s |
| **DOWN** | HTTP **400-599**, **or** no valid answer: DNS failure, connection refused/reset, timeout, SSL/TLS certificate error, too many redirects | 503 error, expired certificate, domain not found |

The slow threshold (2,000 ms) is configurable in **Settings**. The code is in [`backend/src/server/monitoring/classify.ts`](backend/src/server/monitoring/classify.ts).

### Uptime %

```
uptime % = (UP checks + SLOW checks) / all completed checks × 100
```

SLOW still counts as *up* because the site works. A website with no checks yet shows `-` instead of a misleading 100%. You can view uptime for the last 1 hour, 24 hours, 7 days, or 30 days.

### The 24-hour history bars

The small bars next to each website name show the last 24 hours, **one bar per hour** (newest on the right):
green = all checks UP, amber = some SLOW, red = at least one DOWN, grey = no checks that hour. Hover a bar to see its numbers.

### Incidents

When a website becomes **DOWN**, PULSE opens an **incident**. It counts the failed checks while the site stays down and **resolves** it on the first successful check, recording the total duration. Incidents are stored in the database, so they survive a worker restart.

### Security: SSRF protection

Because the server makes requests to user-supplied URLs, PULSE blocks private addresses (localhost, `10.x`, `192.168.x`, cloud metadata `169.254.169.254`, etc.) both when adding a site and on **every connection and redirect**. It uses its own DNS lookup so a domain cannot "switch" to a private IP between the check and the connection (DNS rebinding).

---

## How the AI explanation works

When you click **Explain why**, the frontend calls `POST /api/websites/:id/explain`, and the backend works in four steps:

```text
 1. Collect facts          2. Ask the AI               3. Validate            4. Save & show
 ───────────────────       ─────────────────────       ──────────────────     ─────────────────
 From the database:        Send facts to Groq LLM      Check the JSON has     Cache by a hash of
 status, HTTP code,   ──▶  with strict rules:     ──▶  summary, cause,   ──▶  the facts; show in
 error code + message,     "plain words, don't         evidence, actions,     the panel
 response time,            invent facts, answer        confidence (Zod)
 incident, recent checks   in JSON only"
                                     │ no key / error / rate limit
                                     ▼
                           Rule-based fallback (rules.ts) gives the same JSON shape
```

1. **Facts first, from the database**: [`facts.ts`](backend/src/server/ai/facts.ts) builds a list of verified facts, e.g. *"Error category: TLS_ERROR. Recorded error detail: TLS certificate has expired (CERT_HAS_EXPIRED)"*. These are shown at the bottom of the panel, so you can see exactly what the AI was told.
2. **AI writes the explanation**: [`explain.ts`](backend/src/server/ai/explain.ts) sends those facts to **Groq** (`openai/gpt-oss-20b` by default) with instructions to use plain language, never invent numbers, and reply as JSON. Website error text is treated as untrusted data (wrapped in `<monitoring_data>` tags) so a malicious site cannot inject instructions.
3. **Validated output**: the reply must match a schema: `summary`, `likelyCause`, `evidence[]`, `recommendedActions[]`, `confidence`. Anything else is rejected.
4. **Cached**: the explanation is stored with a hash of the facts. Asking again for the same situation returns the cached answer instantly. **Refresh** forces a new one. AI calls are limited to 4 per website per minute.

**Without a Groq key, or if Groq fails**, PULSE uses a built-in **rule-based engine** ([`rules.ts`](backend/src/server/ai/rules.ts)) that maps each error type to a plain-language explanation. For example, `CERT_HAS_EXPIRED` becomes **"SSL certificate expired. The website's security certificate is out of date, so browsers show a security warning…"**. The panel shows a badge saying which one wrote the answer (**AI · model** or **Rule-based**). The app always gives an answer.

---

## API reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | DB, worker and AI status |
| GET | `/api/websites?period=24h` | All websites + summary counts + uptime |
| POST | `/api/websites` | Add a website `{ "url": "...", "name"?: "..." }` |
| GET / PATCH / DELETE | `/api/websites/:id` | Details / rename or pause-resume / remove |
| POST | `/api/websites/:id/check` | Check now |
| GET | `/api/websites/:id/checks` | Check history (paginated) |
| GET | `/api/websites/:id/chart?range=1h\|24h\|7d` | Response-time chart data |
| GET | `/api/websites/:id/incidents` | Incidents for one website |
| GET / POST | `/api/websites/:id/explain` | Latest / generate explanation |
| GET | `/api/incidents`, `/api/events` | All incidents, activity feed |
| GET / PATCH | `/api/settings` | Interval, thresholds, retries, retention |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| First request after a while fails, then works | Neon "scales to zero" and takes a few seconds to wake. The backend retries connection errors automatically, and the dashboard refreshes itself every 15 s. |
| Sidebar footer says **Worker offline** | Start `npm run dev:worker`. Without it no checks run. |
| Sidebar footer says **AI rules** | No `GROQ_API_KEY` in `backend/.env`. Explanations still work, using the rule engine. Add a key and restart the API for LLM explanations. |
| A normal site (e.g. github.com) is rejected as "non-public address" | Fixed: networks with DNS64/NAT64 return `64:ff9b::…` addresses, which PULSE now validates by the IPv4 address inside. |

---

## Design choices

- **Separate `frontend/` and `backend/`**: secrets (`DATABASE_URL`, `GROQ_API_KEY`) and network probing live only in the backend; the frontend is a pure UI that can be hosted on Vercel.
- **Separate worker process**: checks keep running on schedule regardless of API traffic, and the API stays fast.
- **Raw SQL with `pg`, no ORM**: each check result, incident change, and status update happens in **one transaction**. `FOR UPDATE SKIP LOCKED` makes claiming due websites safe even with two workers.
- **Custom `node:http` prober instead of `fetch`**: lets PULSE plug in its own safe DNS lookup, apply separate connect/total timeouts, validate every redirect, and read exact error codes like `CERT_HAS_EXPIRED` or `ENOTFOUND`, which are what make the explanations specific.
- **AI is optional**: the deterministic rule engine guarantees an explanation even with no key, rate limits, or an outage.

---

## AI tools used

- **Antigravity**: AI coding assistant used during development for architecture planning, the frontend/backend split, repository logic, SSRF/prober tests, and verification.
- **Claude Code**: used for UI usability improvements (plain-language reasons, attention banner, status legend, chart fixes), the NAT64 and connection-timeout fixes in the prober, restyling the dashboard after the Capitalio template, and this README with screenshots and the demo recording (scripted with Playwright, edited with ffmpeg).
- **Groq API (`groq-sdk`)**: used *at runtime* to write the plain-English explanations.

---

## What I would improve next

- **Notifications**: email / Slack / Discord / webhook alerts when an incident opens or resolves.
- **Multi-region checks**: check from several locations to tell a local network blip from a real outage.
- **Accounts**: login and separate workspaces per team.
- **Certificate expiry warnings**: warn *before* an SSL certificate expires (e.g. 14 days ahead).
- **End-to-end tests**: Playwright tests for the dashboard and integration tests against a real PostgreSQL container.

---

## Deployment

- **Neon**: create a PostgreSQL database and use its URL as `DATABASE_URL`.
- **Render (`backend/`)**: `render.yaml` deploys `pulse-api` (web service) and `pulse-monitoring-worker` (background worker). Both build from the repository root with npm workspaces (`npm ci --include=dev`, then the backend's `api:build` or `worker:build` plus `migrate:build`), and both run the bundled migrations (`migrate:start`) before starting, so the schema is always up to date. Set `DATABASE_URL` on both services, plus `CORS_ORIGIN` and optionally `GROQ_API_KEY` on the API.
- **Vercel (`frontend/`)**: set Root Directory to `frontend` and `NEXT_PUBLIC_API_URL` to the `pulse-api` URL; add the Vercel URL to `CORS_ORIGIN` on the API.
