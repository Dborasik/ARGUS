<div align="center">

# 🔭 ARGUS

### Automated Registry of Global User-accessible Streams

*A self-hosted OSINT tool that maps publicly indexed IP cameras on an interactive world map — with optional AI-powered scene analysis and intelligence briefs.*

[![CI](https://github.com/Dborasik/ARGUS/actions/workflows/ci.yml/badge.svg)](https://github.com/Dborasik/ARGUS/actions/workflows/ci.yml)
![python](https://img.shields.io/badge/python-3.12%2B-3776ab)
![license](https://img.shields.io/badge/license-GPL%20v3-22863a)
![platform](https://img.shields.io/badge/platform-linux%20%7C%20windows%20%7C%20macos-6c757d)
![AI](https://img.shields.io/badge/AI-OpenAI%20Vision-7c3aed)
![data](https://img.shields.io/badge/data-insecam-dc2626)

<!-- SCREENSHOT: full app view — map with pins, camera list, detail panel -->
<!-- Drop a screenshot here once captured. e.g.: -->
<!-- ![ARGUS UI](docs/screenshot-main.png) -->

</div>

---

## ✨ Features

| | |
|---|---|
| 🗺️ **Interactive map** | Every camera plotted as a pin on an OpenStreetMap dark tile layer |
| 🔍 **Device intelligence panel** | IP, geolocation, coordinates, timezone, manufacturer, stream URL — one click away |
| 📡 **Live stream preview** | MJPEG proxied through your server — the camera host never sees your IP |
| ⚡ **Real-time progress** | Scrape updates streamed live over SSE as each country completes |
| 🔎 **Search & filter** | Filter the index by city, country, or manufacturer instantly |
| 🤖 **AI enrichment** | Scene analysis (vision model) + OSINT intelligence briefs (text model) — opt-in, user-triggered |
| 📋 **Bulk analysis queue** | Queue hundreds of cameras, monitor a live system log, start/stop workers |
| 📱 **Mobile responsive** | Full tabbed layout at < 1100 px — map, list, and detail as separate tabs |
| 🔌 **Plugin sources** | Add a new data source by dropping one Python file into `backend/sources/` |
| 🐳 **One-command deploy** | `docker compose up --build` and you're running |

---

## 🚀 Quick Start

### Docker (recommended)

```bash
git clone https://github.com/Dborasik/ARGUS.git
cd argus
cp .env.example .env
docker compose up --build
```

Open [http://localhost:5173](http://localhost:5173) — that's it.

---

### Manual setup

**Backend**
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Frontend** (separate terminal)
```bash
cd frontend
npm install
npm run dev
```

The Vite dev server proxies `/api` to the backend automatically.

---

## 🔌 Sources

ARGUS fetches camera data through a **plugin-style sources system**. Each source is a self-contained Python module in `backend/sources/` — no other code needs to change when you add or remove one.

| Source | ID | Credentials | Description |
|--------|----|-------------|-------------|
| Insecam | `insecam` | None | Publicly listed cameras on insecam.org |

### Adding your own source

1. Copy `backend/sources/_template.py` → `backend/sources/<name>.py`
2. Fill in the metadata and implement `scrape()`
3. Restart the backend — your source appears in the boot screen automatically

See [`backend/sources/_template.py`](backend/sources/_template.py) for the full documented contract.

---

## 🤖 AI Features (optional)

AI is **off by default**. No API key needed, no cost, no UI surface until you opt in.

Set in `.env`:

```env
AI_ENABLED=true
OPENAI_API_KEY=sk-...
```

Any OpenAI-compatible endpoint works — [OpenRouter](https://openrouter.ai), [Ollama](https://ollama.com), LiteLLM, etc.:

```env
OPENAI_BASE_URL=http://localhost:11434/v1   # Ollama example
```

Once enabled, three features appear:

- **🔬 ANALYZE FEED** — sends a stream frame to a vision model, stores a scene description on the camera record
- **📄 INTELLIGENCE BRIEF** — streams an OSINT assessment using all available metadata
- **⚙️ BULK ANALYZE** — queue many cameras, run with configurable concurrent workers, watch a live log

<!-- SCREENSHOT: detail panel with AI brief visible -->
<!-- ![Detail panel with AI brief](docs/screenshot-detail-ai.png) -->

---

## ⚙️ Configuration

All settings are environment variables. Copy `.env.example` to `.env` and adjust — the backend reads from there automatically.

### Core

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./argus.db` | SQLite (default) or PostgreSQL |
| `API_PORT` | `8000` | Backend listen port |
| `CORS_ORIGINS` | `["http://localhost:5173"]` | Allowed frontend origins |

### Scraper

| Variable | Default | Description |
|---|---|---|
| `SCRAPER_WORKERS` | `10` | Concurrent HTTP workers per country |
| `SCRAPER_REQUEST_TIMEOUT` | `15` | Per-request timeout (seconds) |
| `SCRAPER_PAGE_DELAY` | `0.2` | Delay between country batches (seconds) |
| `SCRAPER_RETRY_COUNT` | `3` | Retries on transient failures |
| `SCRAPER_RETRY_BACKOFF` | `0.5` | Exponential back-off factor |

### AI

| Variable | Default | Description |
|---|---|---|
| `AI_ENABLED` | `false` | Master switch |
| `OPENAI_API_KEY` | `""` | Required when AI is enabled |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Override for local/alternate providers |
| `AI_SCENE_MODEL` | `gpt-4o-mini` | Vision model for scene analysis |
| `AI_INTEL_MODEL` | `gpt-4.1-mini` | Text model for intelligence briefs |
| `AI_QUEUE_WORKERS` | `3` | Concurrent bulk analysis workers |

### PostgreSQL

The default is SQLite — zero config. To switch to PostgreSQL:

```env
DATABASE_URL=postgresql+psycopg2://argus:argus@localhost:5432/argus
```

Install the driver: `pip install -r backend/requirements-postgres.txt`
Or with Docker: `docker compose --profile postgres up --build`

---

## 🏗️ Architecture

```
Browser  (React 18 + Vite + TypeScript + Leaflet)
  |
  +-- BootOverlay          source selection on first load
  +-- TopBar               scrape controls, status, bulk AI
  +-- CameraList           left panel — filterable camera index
  +-- MapView              centre — OSM dark tile map
  +-- DetailPanel          right panel — device intelligence
  |
  |   HTTP + SSE  (/api/*)
  |
Backend  (Python 3.12 + FastAPI)
  |
  +-- GET  /api/sources              available source plugins
  +-- POST /api/scrape/start         kick off background scrape
  +-- GET  /api/scrape/progress      SSE stream of scrape events
  +-- GET  /api/cameras              full camera index
  +-- GET  /api/cameras/{id}         single camera record
  +-- GET  /api/stream/proxy         MJPEG proxy (hides client IP)
  +-- POST /api/cameras/{id}/ai/*    scene analysis + intel brief
  +-- GET  /api/ai/queue/*           bulk analysis queue + SSE
  |
  +-- Sources   autodiscovered plugins in backend/sources/
  +-- Store     CameraStore -- in-memory + SQLite/PostgreSQL
```

<details>
<summary>📁 Full project layout</summary>

```
argus/
├── backend/
│   ├── config.py          All tuneable settings (pydantic-settings)
│   ├── main.py            uvicorn entry point
│   ├── models/            camera.py, ai.py (Pydantic models)
│   ├── utils/http.py      Generic HTTP session factory with retry
│   ├── db/                SQLAlchemy ORM, schema init, session factory
│   ├── ai/                Optional AI layer (disabled by default)
│   │   ├── client.py      Lazy AsyncOpenAI singleton
│   │   ├── prompts.py     All system prompts as module-level constants
│   │   ├── service.py     AIService — analyze_scene(), brief_camera()
│   │   └── queue.py       AnalysisQueue — all scene analysis jobs
│   ├── sources/           Source plugins (autodiscovered)
│   │   ├── _template.py   Documented plugin contract
│   │   └── insecam/       Insecam source package
│   └── api/
│       ├── app.py         FastAPI factory + CORS + lifespan
│       ├── routes.py      All HTTP endpoints (including AI routes)
│       └── store.py       Thread-safe CameraStore
├── frontend/src/
│   ├── types/             TypeScript mirrors of backend models
│   ├── utils/api.ts       All fetch/SSE calls
│   ├── hooks/             useScrape, useAI, useAnalysisQueue, ...
│   └── components/        BootOverlay, TopBar, CameraList, MapView,
│                          DetailPanel, BulkAnalysisModal, mobile/
└── tests/
    ├── unit/              test_parse.py, test_store.py, test_ai_*
    └── integration/       test_routes.py
```

</details>

---

## 🛠️ Development

```bash
# Run all tests
python -m pytest tests/ -v

# Frontend type-check + build
cd frontend && npm run build
```

---

## 🤝 Contributing

Contributions are welcome. Please open an issue first for non-trivial changes.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, code conventions, and the PR checklist.
See [AGENTS.md](AGENTS.md) for AI coding agent guidelines.

---

## ⚖️ Legal

This tool indexes data that is already publicly listed on its sources. It does not bypass authentication, exploit vulnerabilities, or interact with camera devices beyond loading their publicly accessible stream URLs (only when the user explicitly enables the live preview toggle, which proxies through the server).

Use responsibly and in accordance with the laws of your jurisdiction.

---

## 📄 License

ARGUS is licensed under the [GNU General Public License v3.0](LICENSE).
