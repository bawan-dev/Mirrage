# Mirrage

[![CI](https://github.com/bawan-dev/Mirrage/actions/workflows/ci.yml/badge.svg)](https://github.com/bawan-dev/Mirrage/actions/workflows/ci.yml)

Mirrage is a privacy-first ambient AI assistant for the home, starting with a smart mirror interface.

The project is being built as a serious full-stack system: a mirror-first
frontend, a FastAPI backend, provider-based AI routing, live information
endpoints, Docker deployment, CI, and a documented hardware path for the first
physical build.

## v1 Release Status

Mirrage v1.0.0 remains the stable first portfolio release. The release
focus is the full-stack foundation, ambient mirror experience, demo readiness,
deployment path, and honest hardware plan.

v1 does not claim the physical mirror is assembled yet. It also does not claim a
trained wake-word model, real smart-home devices, Spotify, Calendar, or local AI
are available unless those providers are configured on the machine running it.

## v2 Development Status

`main` now contains three Mirrage v2 foundations: household identity and safety,
consent-based relationships and personalization, and a bounded agent framework.
Profiles are private by default, relationships never grant permissions, shared
context must be deliberate, and a trusted mirror still requires a temporary
human interaction session before showing private data. Agent runs are disabled
by default and can use only registered tools under the same permission,
approval, and audit controls.

This does not mean Mirrage recognizes who is speaking. Voice, face, UWB, phone
proximity, vehicle, and wearable identity evidence remain future work.

## Premium prototype branch

The premium prototype adds a true-black mirror surface, a Good Morning
briefing, explicit guest and demo states, and a display lock for an active
personal session. Demo weather and details are samples, not live data.
The lock protects the display; it is not a hardware microphone switch.
The local hardware-integration prototype adds four independently testable paths:

- [Private phone approval](docs/mirror-phone-approval.md): use a registered mirror
  and a separately enrolled phone over HTTPS. A short-lived one-time code opens
  a temporary personal session. Bluetooth is not the unlock mechanism.
- [Local face lab](docs/local-face-lab.md): open Household Identity in the normal
  (non-demo, non-kiosk) app. One-frame, consent-based matching uses a temporary
  in-memory template and cannot unlock or show private information.
- [Wake bench](docs/openwakeword.md): an offline fixture test verifies the local
  classifier path. It does not ship a branded or commercially cleared wake
  model and does not prove offline conversation.
- [Light dimming](docs/light-brightness.md): a registered personal session can
  dim compatible Home Assistant lights; demo actions stay synthetic.

The [slim-mount plan](hardware/slim-mount-plan.md) supersedes the earlier
deep-enclosure parts list. Reuse a display and compare mirror coupons before
purchasing a monitor or any custom glass.

The current ambient prototype keeps the mirror black until it is invoked and shows
only the requested view. The edge glow is an on-screen microphone indicator, not
a verified hardware LED. The [local integration guide](docs/local-integration-test.md)
describes the Windows launcher and test credentials. The
[offline wake experiment](docs/offline-wake-experiment.md) is separate from
the app; see the [ambient release gates](docs/ambient-release-checks.md) before
making customer-facing claims.

To preview the fictional mirror locally, from the repository root in PowerShell:

    cd frontend
    npm ci
    $env:VITE_MIRROR_MODE = 'true'
    $env:VITE_MIRRAGE_DEMO_MODE = 'true'
    node node_modules/vite/bin/vite.js --host 127.0.0.1

The [premium product brief](docs/premium-product.md) defines the £1,000 target,
physical prototype checks, and what still needs buyer and supplier evidence.


## Product Direction

The long-term version is not a cluttered dashboard. The goal is an assistant that stays quiet until it is needed:

```text
Minimal home state
  -> focused assistant / weather / media view
  -> return to home state
```

Planned direction:

- minimal mirror home screen with clock, weather, and subtle system state
- focus views for assistant, weather, media, calendar, and home controls
- local-first AI support where possible
- push-to-talk voice interaction first, with local wake-word runtime support
  being prepared before backend/local speech engines
- explicit demo mode for portfolio screenshots and walkthroughs without mixing
  fake data into production mode
- physical mirror build planned around tested display, mirror material, audio,
  microphone, heat, cable routing, and maintenance choices

Development note: I use AI-assisted development heavily on this project, but I
define the product direction, architecture, roadmap, acceptance criteria, testing
process, and review the implementation as it evolves.

## Current Build

What works now:

- React + TypeScript + Tailwind mirror interface
- premium v1 Mirror Mode polish with sparse typography, lightweight motion, and
  assistant listening/thinking/speaking visual states
- explicit frontend demo mode behind `VITE_MIRRAGE_DEMO_MODE=true`
- FastAPI backend with health, system, voice, weather, assistant, memory, Spotify, Calendar, presence, smart home, and AI runtime routes
- mirror interface connected to backend status data
- weather endpoint using Open-Meteo with a fallback state
- AI runtime with provider routing, task-aware model selection, privacy-aware context prompts, fallback behavior, and `stub`, `ollama`, and `openai` provider options
- browser push-to-talk voice input in the assistant focus view
- speech transcripts sent through the existing assistant endpoint
- browser text-to-speech for assistant replies
- mute and browser voice settings in the assistant focus view
- backend-owned assistant presence engine with Server-Sent Events
- local wake engine boundary with OpenWakeWord provider support, safe
  enable/disable configuration, cooldown handling, and `Hey Mirrage` by default
- local command routing for opening weather, media, assistant, calendar, and context focus views
- Spotify OAuth, currently playing, album artwork, and playback controls
- Google Calendar OAuth, today's schedule, upcoming events, and calendar assistant command
- local SQLite memory layer for preferences, facts, goals, and routines
- assistant memory commands for storing, recalling, and updating local memories
- provider-independent daily context aggregation from weather, calendar, and memory
- provider-independent proactive summary for calm daily nudges
- streaming-shaped assistant endpoint using Server-Sent Events for future token streaming
- Daily Briefing view for daily overview, goals, routines, and suggested focus
- optional Mirror Mode for kiosk-style wall display use, now styled as an ambient glass surface instead of a dashboard
- Docker Compose for running frontend and backend together
- production Docker Compose with restart policies, health checks, persistent data, backups, and logs
- backend structured JSON logging
- startup environment validation
- full health monitoring endpoint for subsystem checks
- local SQLite backup and restore utilities
- local SQLite identity store with owner, family, trusted guest, guest, and
  service roles
- one-time trusted-device enrollment tokens stored only as secure hashes
- deterministic default-deny authorization, permission overrides, expiring
  approvals, and append-only redacted audit events
- protected memory, context, Calendar, media, full-health, and smart-home routes
- owner-only Identity view and a personal Profile/Relationships workspace in
  normal mode; Mirror Mode stays uncluttered
- private-by-default profiles with field-level visibility and deterministic
  greeting, communication, quiet-hour, and proactive settings
- consent-based relationships that do not alter role permissions
- explicit shared context with relationship-scoped access and revocation
- short-lived, hash-only human interaction sessions bound to a trusted mirror
- privacy-filtered local and cloud AI context; shared values remain local
- opt-in bounded agent runs with persistent structured plans, registered tools,
  per-step authorization, separate approval gates, pause/resume/cancel, safe
  events, runtime limits, health checks, and backup support
- a normal-mode Agent workspace split into focused React components; Mirror
  Mode does not expose agent administration
- backend-owned smart home foundation for Home Assistant discovery, safe light/switch control, scene activation, and read-only sensors
- backend tests, frontend lint/type/build checks, and GitHub Actions CI
- physical build documentation for the first mirror prototype, including
  display, mirror material, compute, audio, microphone, frame, thermal, cable,
  maintenance, cost, assembly, and testing plans

What is still planned:

- trained and hardware-tested local `Hey Mirrage` wake-word model asset
- backend or local speech-to-text option
- backend or local text-to-speech option
- Spotify persistence, device picker, and voice playback commands
- Calendar token persistence and richer schedule actions
- memory editing UI and stronger privacy controls
- true per-user memory partitioning and migration from the existing owner-only
  memory store
- real human recognition evidence for automatic mirror sessions
- AI-enhanced context summaries behind explicit privacy controls
- true provider token streaming
- richer local model profiles for small, summary, planning, and future agent tasks
- richer agent clarification and scheduling workflows after the bounded
  foundation has been exercised with real users
- approved-source live research tools; unrestricted browsing remains disabled
- richer smart home permissions, confirmations, and device categories
- physical mirror installation and real hardware validation

The default assistant provider is still `stub`. Real model replies require configuring Ollama or an OpenAI-compatible API provider.

## Current Status

| Area | Status |
| --- | --- |
| Mirror UI | v1 ambient mirror interface with polished focus views |
| Mirror Mode | Working behind `VITE_MIRROR_MODE=true` |
| Demo mode | Working behind `VITE_MIRRAGE_DEMO_MODE=true`; fake data is explicit |
| Backend API | Working FastAPI service |
| Assistant | Runtime, provider routing, fallback, and deterministic handlers work; default provider is still `stub` |
| Voice | Browser push-to-talk, browser speech synthesis, and backend presence events |
| Wake word | Local engine boundary and OpenWakeWord provider prepared; real model and microphone testing still required |
| Weather | Live backend weather endpoint with fallback |
| Calendar | Google Calendar OAuth and read-only schedule views |
| Spotify | OAuth, current playback, artwork, and basic controls |
| Memory | Local SQLite preferences, facts, goals, and routines |
| Operations | Production Compose, health checks, logs, startup validation, local backups |
| Proactive assistant | Local rule-based daily nudge from context sources |
| Identity and safety | v2 local identity store, trusted devices, permissions, approvals, and audit logs |
| Relationships | Consent-based lifecycle with no permission side effects |
| Personalization | Private profiles, human sessions, deterministic greetings, and explicit shared context |
| Agents | Opt-in bounded runs with registered tools, approval gates, limits, persistence, and audit; unrestricted autonomy is disabled |
| Smart home | Home Assistant foundation with safe domains; real devices require local configuration |
| Hardware | Physical build plan documented; real parts still need testing |
| Vision | Not built yet |

## Screenshots And Demo

![Mirrage ambient mirror home](assets/screenshots/mirror-home.png)

| View | Screenshot |
| --- | --- |
| Mirror home | [assets/screenshots/mirror-home.png](assets/screenshots/mirror-home.png) |
| Weather focus | [assets/screenshots/weather-focus.png](assets/screenshots/weather-focus.png) |
| Assistant focus | [assets/screenshots/assistant-focus.png](assets/screenshots/assistant-focus.png) |
| Calendar focus | [assets/screenshots/calendar-focus.png](assets/screenshots/calendar-focus.png) |
| Context focus | [assets/screenshots/context-focus.png](assets/screenshots/context-focus.png) |
| Media focus | [assets/screenshots/media-focus.png](assets/screenshots/media-focus.png) |
| Smart Home focus | [assets/screenshots/smart-home-focus.png](assets/screenshots/smart-home-focus.png) |
| Identity administration | [assets/screenshots/identity-admin.png](assets/screenshots/identity-admin.png) |

Demo video: `TBD`

Demo flow: [docs/demo-guide.md](docs/demo-guide.md)

## Architecture

![Mirrage architecture](assets/diagrams/architecture.svg)

```text
Mirror Interface
      |
      v
Authentication -> Principal -> Authorization / Approval -> Audit
      |
      v
FastAPI Backend
      |
      +-- AI Runtime
      |     +-- Context Builder
      |     +-- Provider Router
      |     +-- Local / Cloud Providers
      |
      +-- Local Memory Store
      |
      +-- Identity Store + Trusted Devices
      |
      +-- Profiles + Relationships + Human Sessions
      |
      +-- Explicit Shared Context
      |
      +-- Bounded Agent Framework
      |     +-- Structured Planner
      |     +-- Tool Registry + Policy
      |     +-- Approval-Gated Executor
      |     +-- Persistent Runs + Safe Events
      |
      +-- Personal Context Layer
      |
      +-- Proactive Assistant Layer
      |
      +-- Calendar Integration
      |
      +-- Spotify Integration
      |
      +-- Smart Home Layer
      |
      +-- Local Wake Engine + Presence Layer
      |
      +-- Voice Pipeline
      |
      +-- Health, Logging, Backups
      |
      +-- Physical Build Planning Layer
```

The physical plan treats the mirror as a home appliance: mirror glass, display,
mini PC, microphone, speakers, ventilation, cable routing, and service access
are documented before buying final parts. The frontend renders the mirror
experience. The backend owns API boundaries, service state, assistant routing,
daily context, proactive summaries, local memory, smart home safety rules,
bounded agent execution, external data, health checks, structured logs, and
local backup utilities. The
AI runtime builds a small privacy-aware context, chooses a provider, and falls
back safely if the selected provider is unavailable. AI providers, context
aggregation, memory storage, smart home control, voice input, and hardware
integration stay behind those boundaries so they can change without rewriting
the mirror surface.

More detail:

- [Architecture](docs/architecture.md)
- [AI runtime](docs/ai-runtime.md)
- [API notes](docs/api.md)
- [Backups](docs/backups.md)
- [Calendar setup](docs/calendar.md)
- [Command routing](docs/command-routing.md)
- [Context system](docs/context.md)
- [Deployment](docs/deployment.md)
- [Environment](docs/environment.md)
- [Health monitoring](docs/health-monitoring.md)
- [Identity and safety](docs/identity-safety.md)
- [Relationship engine](docs/relationship-engine.md)
- [Relationship privacy](docs/relationship-privacy.md)
- [Personalization](docs/personalization.md)
- [Shared context](docs/shared-context.md)
- [Security model](docs/security-model.md)
- [Permissions](docs/permissions.md)
- [Trusted devices](docs/trusted-devices.md)
- [Approvals](docs/approvals.md)
- [Agent framework](docs/agent-framework.md)
- [Agent safety](docs/agent-safety.md)
- [Agent tools](docs/agent-tools.md)
- [Agent approvals](docs/agent-approvals.md)
- [Audit logs](docs/audit-logs.md)
- [Logging](docs/logging.md)
- [Memory layer](docs/memory.md)
- [Mirror Mode](docs/mirror-mode.md)
- [Operations](docs/operations.md)
- [Proactive assistant](docs/proactive-assistant.md)
- [Roadmap](docs/roadmap.md)
- [v1 release notes](docs/v1-release.md)
- [Showcase notes](docs/showcase.md)
- [Demo script](docs/demo-script.md)
- [Smart home](docs/smart-home.md)
- [Home Assistant setup](docs/home-assistant.md)
- [Spotify setup](docs/spotify.md)
- [Updates](docs/updates.md)
- [Voice and presence](docs/voice.md)
- [Wake engine](docs/wake-engine.md)
- [Wake word and presence](docs/wake-word-presence.md)
- [OpenWakeWord notes](docs/openwakeword.md)
- [Run notes](docs/run-notes.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Website update notes](docs/website-update-notes.md)

Hardware notes:

- [Build plan](hardware/build-plan.md)
- [Component tracker](hardware/components.md)
- [Wiring notes](hardware/wiring-notes.md)
- [Physical build overview](hardware/physical-build.md)
- [Display selection](hardware/display-selection.md)
- [Mirror material](hardware/mirror-glass.md)
- [Compute options](hardware/compute-options.md)
- [Audio](hardware/audio.md)
- [Microphones](hardware/microphones.md)
- [Thermal design](hardware/thermal-design.md)
- [Cable routing](hardware/cable-routing.md)
- [Frame design](hardware/frame-design.md)
- [Maintenance](hardware/maintenance.md)
- [Shopping list](hardware/shopping-list.md)
- [Cost estimate](hardware/cost-estimate.md)
- [Assembly guide](hardware/assembly-guide.md)
- [Testing checklist](hardware/testing-checklist.md)

## Tech Stack

| Area | Tooling |
| --- | --- |
| Frontend | React, TypeScript, Tailwind CSS, Vite |
| Backend | Python, FastAPI |
| AI | Runtime with provider routing, local/cloud privacy prompts, stub, Ollama, and OpenAI-compatible APIs |
| Weather | Backend Open-Meteo integration with fallback behavior |
| Music | Spotify OAuth and Web API through backend endpoints |
| Calendar | Google Calendar OAuth and read-only events through backend endpoints |
| Voice | Browser speech recognition, browser speech synthesis, and backend presence lifecycle |
| Wake word | Backend wake engine boundary with OpenWakeWord support; real model and mic testing still pending |
| Commands | Frontend intent routing for local UI actions |
| Context | Backend aggregation across weather, Calendar, and local memory |
| Memory | Local SQLite storage for preferences, facts, goals, and routines |
| Proactive | Deterministic backend summary for non-intrusive daily nudges |
| Agents | Persistent bounded runs, typed plans, registered tools, permission checks, approval gates, and SSE history |
| Smart Home | Home Assistant integration through backend safety boundaries |
| Mirror Mode | Frontend kiosk mode behind `VITE_MIRROR_MODE=true` |
| Demo | Explicit frontend demo data behind `VITE_MIRRAGE_DEMO_MODE=true` |
| Deployment | Docker Compose for development and production, systemd examples |
| Operations | Health endpoints, structured logs, startup validation, local backups |
| Hardware Plan | 27 inch display target, two-way mirror material testing, Intel N100 mini PC recommendation |
| Quality | Pytest, Ruff, ESLint, Prettier, TypeScript |
| CI | GitHub Actions |

## Local Development

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open:

```text
http://127.0.0.1:5173
```

Mirror Mode is optional:

```powershell
cd frontend
$env:VITE_MIRROR_MODE="true"
npm run dev
```

Details: [docs/mirror-mode.md](docs/mirror-mode.md).

Portfolio demo mode is also optional:

```powershell
cd frontend
$env:VITE_MIRROR_MODE="true"
$env:VITE_MIRRAGE_DEMO_MODE="true"
npm run dev
```

Demo mode uses clearly fake local frontend data for screenshots and walkthroughs.
Turn it off when testing real backend providers.

### Backend

```powershell
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload
```

Open:

```text
http://127.0.0.1:8000/health
```

Expected response:

```json
{"service":"mirrage-api","status":"online"}
```

### Docker

```powershell
docker compose up --build
```

Open:

```text
http://127.0.0.1:5173
http://127.0.0.1:8000/health
```

Stop Docker:

```powershell
Ctrl + C
docker compose down
```

### Production Docker

```powershell
docker compose -f docker-compose.prod.yml up -d --build
```

Check:

```text
http://127.0.0.1:8000/api/health
http://127.0.0.1:5173/health
```

Full health is protected. Call `http://127.0.0.1:8000/api/health/full` with an
owner trusted-device bearer token.

Production notes: [docs/deployment.md](docs/deployment.md).

## Testing

Current automated checks:

```powershell
# frontend
cd frontend
npm run lint
npm run format:check
npm run type-check
npm run build
```

```powershell
# backend, from repo root
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements-dev.txt
pytest
```

Current manual checks:

Protected v2 endpoints require `Authorization: Bearer <DEVICE_TOKEN>`. For an
explicit local-only shortcut, set `MIRRAGE_IDENTITY_DEV_BYPASS=true`; production
startup rejects that setting. The complete identity walkthrough is in
[Run notes](docs/run-notes.md#phase-38-identity-and-safety-manual-validation).

- open `http://127.0.0.1:5173` and confirm the mirror UI loads
- set `VITE_MIRROR_MODE=true`, reload the frontend, and confirm the ambient Mirror Mode home appears
- set `VITE_MIRRAGE_DEMO_MODE=true` only for portfolio walkthroughs and confirm
  demo data appears without needing real OAuth accounts
- confirm Mirror Mode dims after inactivity and returns to home from a focus view after the second timeout
- open `http://127.0.0.1:8000/health` and confirm the backend is online
- call `http://127.0.0.1:8000/api/health/full` with an owner bearer token and confirm subsystem health checks return without secrets
- check the mirror home shows backend status when the API is running
- check the weather view either shows live data or a clear fallback
- open the assistant focus view, press `Push to talk`, allow microphone access, and confirm the transcript appears
- confirm the voice transcript is sent to `/api/assistant/message` and the assistant reply appears in the assistant view
- confirm assistant replies are spoken aloud when speech output is not muted
- confirm `Mute`, `Test voice`, and the browser voice selector work in the assistant focus view
- open `http://127.0.0.1:8000/api/proactive/summary` and confirm it returns `headline`, `message`, `priority`, `suggestions`, and `should_interrupt`
- open `http://127.0.0.1:8000/api/presence/status` and confirm `state` and `wake_phrase` are present
- open `http://127.0.0.1:8000/api/wake-word/status` and confirm the local wake engine reports disabled, unconfigured, stopped, or running
- open `http://127.0.0.1:8000/api/ai/runtime/status` and confirm runtime settings load without secrets
- open `http://127.0.0.1:8000/api/ai/providers` and confirm `stub`, `ollama`, and `openai` are listed
- post a message to `http://127.0.0.1:8000/api/assistant/stream` and confirm `status`, `chunk`, and `done` events are returned
- post `{ "phrase": "Hey Mirrage" }` to `/api/wake-word/detect` and confirm the state moves to `wake_detected`; repeat during cooldown and confirm duplicates are suppressed
- in Mirror Mode, confirm the lower-right nudge shows a calm daily summary or fallback
- type `What is the weather?` in the assistant view and confirm Weather focus opens
- type `Show my music` in the assistant view and confirm Media focus opens
- type `What is on my calendar today?` and confirm Calendar focus opens with a schedule response
- type `daily briefing` and confirm Context focus opens with a provider-independent proactive briefing
- type `Good morning` or `What needs my attention?` and confirm the assistant replies with `provider: proactive`
- open `http://127.0.0.1:8000/api/context/daily` and confirm weather, calendar, memory, and suggested focus fields exist
- open `http://127.0.0.1:8000/api/smart-home/status` and confirm it returns disabled, unconfigured, unavailable, or connected without exposing tokens
- if Home Assistant is configured, open the Smart Home focus view and confirm supported lights, switches, scenes, and sensors appear
- type `Open assistant` and confirm Assistant focus opens
- type `show my smart home devices` and confirm Smart Home focus opens
- type `remember my favorite drink is coffee` and confirm the assistant replies with `provider: memory`
- type `what do you remember about me?` and confirm the response includes `favorite drink: coffee`
- open `http://127.0.0.1:8000/api/memory/summary` and confirm the memory appears under preferences
- create a local memory backup and confirm a file appears in `backups/`
- set `MIRRAGE_AGENTS_ENABLED=true`, open the normal-mode Agents view, and
  create a read-only Planning task
- confirm the proposed steps contain only registered tools, start the run, and
  inspect its safe event history
- create a memory-write task and confirm it waits; verify the requester cannot
  self-approve and a second identity with `agents.approve` can decide it
- pause, resume, and cancel separate test runs, then confirm their states survive
  a backend restart
- configure Spotify credentials, connect through the Media view, and confirm playback state loads
- test Spotify play/pause/next/previous with an active Spotify device
- configure Google Calendar credentials, connect through the Calendar view, and confirm today's events load
- send a message to `/api/assistant/message` and confirm the response shape stays stable
- run `docker compose up --build` when development Docker changes
- run `docker compose -f docker-compose.prod.yml config` when production Docker changes

Browser voice works best in Chrome or Edge because it uses browser speech recognition and speech synthesis. Wake-word audio should be handled by a local engine. This repo now includes the backend wake engine boundary and OpenWakeWord provider support, but not a trained or hardware-tested `Hey Mirrage` model asset.

Spotify playback controls require a connected Spotify account and an active Spotify
device. The first token store is in process memory, so reconnect after backend
restart.

Google Calendar uses a read-only events scope. The first token store is also in
process memory, so reconnect after backend restart.

Smart home control is disabled by default. Home Assistant requires a local base
URL and long-lived access token in `.env`; supported actions are limited to
lights, switches, scenes, and read-only sensors.

Memory records are stored locally in `data/mirrage-memory.sqlite3`. That file is
ignored by Git. Production Docker Compose mounts `./data`, `./backups`, and
`./logs` into the backend container so local memory, backups, and logs can
survive container restarts.

CI runs the core checks on every push and pull request through [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Recruiter / Interview Showcase

Mirrage demonstrates full-stack product engineering across frontend, backend,
AI boundaries, integrations, deployment, operations, and hardware planning. The
interesting part is not one API call; it is the system shape:

- React mirror interface designed for a wall display, not a normal dashboard
- FastAPI backend with service boundaries for AI, memory, weather, Calendar,
  Spotify, smart home, identity, authorization, approvals, audit, wake-word,
  health, logging, and backups
- local-first privacy decisions around memory, context, wake-word detection, and
  deterministic assistant commands
- production path with Docker Compose, systemd notes, persistent data, health
  checks, structured logs, and backup utilities
- physical build documentation that covers display, mirror material, compute,
  audio, microphones, heat, frame, cabling, cost, maintenance, and testing
- backend-owned trusted-device authentication and deterministic authorization;
  AI output cannot grant access or bypass smart-home safety policy

Short interview explanation:

```text
Mirrage is a privacy-first ambient AI mirror platform. I built it as a
full-stack system with a React mirror interface, FastAPI backend, AI runtime,
local memory, presence engine, smart-home boundary, production deployment setup,
and physical hardware build documentation.
```

## Project Structure

```text
mirrage/
  frontend/       mirror interface
  backend/        FastAPI service
  ai/             assistant provider layer
  deploy/         systemd service examples
  data/           local runtime data placeholder
  backups/        local backup placeholder
  logs/           local log placeholder
  docs/           architecture, API, roadmap, run notes
  hardware/       physical build planning
  assets/         screenshots and diagrams
```

## Roadmap Snapshot

Completed foundation work:

- frontend mirror interface
- backend API
- AI provider boundary and runtime
- live weather endpoint and ambient weather view
- Ambient Interaction Layer with focus views
- push-to-talk voice foundation
- browser text-to-speech foundation
- wake-word adapter and presence engine
- local wake engine boundary with OpenWakeWord provider support
- local command routing for focus views
- Spotify media integration
- Google Calendar daily schedule integration
- local memory layer
- personal context system
- mirror mode
- proactive ambient intelligence layer
- ambient intelligence redesign with sparse typography, fewer containers, and refreshed screenshots
- AI runtime with privacy-aware context building, provider routing, fallback, and stream shape
- smart home foundation with Home Assistant discovery, safe action boundaries, health checks, and a small focus view
- Docker development setup
- production Compose, health monitoring, structured logging, local backups, and systemd examples
- tests and CI
- physical mirror build documentation and hardware plan
- v1 premium mirror polish, explicit demo mode, refreshed screenshots, and
  release checklist
- v2 identity, permissions, trusted devices, approvals, audit, route protection,
  and identity backup/restore foundation
- v2 profiles, consent-based relationships, temporary human sessions, explicit
  shared context, and privacy-filtered personalization
- v2 bounded agents with structured planning, registered tools, per-step
  authorization, separate approvals, resource limits, persistence, and safe
  execution history

Current milestone:

- Phases 38 and 39 are complete. Phase 40 is the current v2 development
  milestone on `main`; v1.0.0 remains the stable tagged portfolio release

Future milestones:

- Wake Word Hardware Validation
- AI Runtime Refinement
- Production Hardening Refinement
- Spotify Refinement
- Calendar Refinement
- Memory Refinement
- Context Refinement
- Smart Home Refinement
- Physical Mirror Assembly
- Home Installation

The full phase breakdown lives in [docs/roadmap.md](docs/roadmap.md).

## v1 Release Checklist

- [x] README updated for v1
- [x] demo guide updated
- [x] screenshots refreshed
- [x] known limitations documented
- [x] automated checks documented
- [ ] GitHub Actions green on the final pushed commit
- [ ] final commit pushed
- [ ] tag created

Suggested release tag:

```powershell
git tag v1.0.0
git push origin v1.0.0
```
