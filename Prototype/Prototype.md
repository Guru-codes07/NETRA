# NETRA — Prototype Technical Reference

## 1. Overview

NETRA (Network Entity Tracking & Relationship Analysis) is a working prototype for exploring relationships in synthetic criminal-investigation data. It was originally built for SIH 2026 (problem statement SIH26189) and runs entirely locally — no external API calls, no data leaves the machine.

The core problem it addresses is *fragmented investigative records*: a person of interest may appear across phone CDRs, bank transactions, vehicle registrations, and case files stored in separate silos. NETRA loads all of these into a single Neo4j property graph and exposes the connections through an investigator-oriented interface — in plain English via an AI assistant, or through direct graph traversal and visualization.

### What the prototype does

- **Graph visualization** — interactive network of Persons, Phones, Accounts, Vehicles, and Cases rendered by Cytoscape.js; nodes color-coded by risk level (red/orange/green) and gold-ringed when watchlisted
- **Network traversal** — explore any person's network up to 4 hops; find the shortest relationship chain between any two persons via `GET /path/{from}/{to}`
- **AI assistant** — a locally-run Llama 3.1 8B model translates natural-language investigator questions into Cypher, runs them against the graph, and explains the results in plain English; generated Cypher is shown on demand for transparency
- **Risk scoring** — every person gets a 0–100 score based on graph connectivity and case involvement, with a one-hop neighbor term; persisted directly on Person nodes so it flows through every endpoint automatically
- **Cluster detection** — surfaces the most densely connected group of persons via shared entities (Phones, Accounts, Vehicles, Cases)
- **Timeline** — chronological merged list of a person's call and transaction events
- **Case browser** — browse all 16 cases; drill into one to see linked persons sorted by risk score, plus their phones/accounts/vehicles as a proxy for case evidence
- **Dashboard** — landing page with entity counts, risk distribution chart, most-connected people, and busiest cases; clicking any entry navigates directly to that person's network or case detail with auto-selection
- **Watchlist** — flag persons so they stay highlighted with a gold ring in every graph view, persisted as a property on the Person node
- **Notes** — attach free-text timestamped annotations to any entity type (Person, Phone, Account, Vehicle, Case)
- **Export** — download the current graph view as CSV or generate a printable PDF report

## 2. Architecture

Four processes, one Docker Compose file.

```
┌─────────────────────────────┐
│   Synthetic CSV Data        │
│   persons / phones /        │
│   bank_accounts / vehicles  │
│   cases / call_records /    │
│   transactions              │
└──────────────┬──────────────┘
               │  load_to_neo4j.py
               ▼
┌─────────────────────────────┐
│          Neo4j :7687        │
│                             │
│  Person / Phone / Account   │
│  Vehicle / Case / Note      │
│                             │
│  OWNS / CALLED /            │
│  TRANSACTED_WITH /          │
│  INVOLVED_IN / ANNOTATES    │
│                             │
│  + risk_score, risk_level,  │
│    on_watchlist (runtime)   │
└──────────────┬──────────────┘
               │  Bolt :7687
               ▼
┌─────────────────────────────┐       ┌──────────────────────┐
│   FastAPI Backend :8000     │◄─────►│  Ollama :11434       │
│                             │  HTTP │  Llama 3.1 8B        │
│   23 endpoints across:      │       └──────────────────────┘
│   graph / risk / timeline   │
│   cases / dashboard /       │
│   watchlist / notes /       │
│   path / ask (LLM)          │
└──────────────┬──────────────┘
               │  HTTP / JSON
               ▼
┌─────────────────────────────┐
│   React Frontend :5173      │
│   (Vite dev server)         │
│                             │
│   Dashboard / Graph /       │
│   Cases view switcher       │
│                             │
│   Cytoscape.js graph        │
│   AI chat / Timeline /      │
│   Watchlist / Notes /       │
│   PathFinder sidepanels     │
└─────────────────────────────┘

Neo4j Browser:  http://localhost:7474
Backend API:    http://localhost:8000
Frontend:       http://localhost:5173
```

The three backing services (Neo4j, Ollama, FastAPI) are orchestrated by `docker-compose.yml` at the repo root. The frontend runs separately with `npm run dev` to keep Vite's hot-reload. A one-shot loader container (`Prototype/Loader/Dockerfile`) runs the CSV-to-graph import on first startup and exits.

## 3. Tech Stack

| Layer | Technology | Pinned version | Role |
| --- | --- | --- | --- |
| Graph database | Neo4j | `neo4j:5.24` (Docker image) | Stores all nodes, relationships, and runtime-computed properties |
| Backend language | Python | 3.11 (`python:3.11-slim` in Dockerfile) | Backend API and graph-loading scripts |
| Backend framework | FastAPI | `0.115.0` (requirements.txt) | HTTP API, request validation, OpenAPI docs |
| ASGI server | Uvicorn | `0.30.6[standard]` | Serves FastAPI |
| Graph driver | Neo4j Python Driver | `5.24.0` | Backend and loader → Neo4j over Bolt |
| HTTP client | Requests | `2.31.0` | `llm.py` → Ollama REST API |
| AI runtime | Ollama | `ollama/ollama:latest` (Docker) | Serves Llama 3.1 locally over HTTP |
| AI model | Llama 3.1 8B | pulled via `ollama pull llama3.1:8b` (\~4.7 GB) | Cypher generation and result explanation |
| Frontend framework | React + React DOM | `^19.2.8` | UI |
| Graph visualization | Cytoscape.js | `^3.34.2` | Interactive node-link graph |
| Graph layout | cytoscape-cose-bilkent | `^4.1.0` | CoSE-Bilkent force-directed layout |
| HTTP client | Axios | `^1.20.0` | Frontend → backend API calls |
| Build tool | Vite | `^8.2.2` | Dev server and production build |
| React plugin | @vitejs/plugin-react | `^6.1.0` | JSX transform |
| Linter | oxlint | `^1.79.0` | JS/React linting |
| Orchestration | Docker Compose | — | One-command local stack |

Key source files for version references: `Prototype/Backend/requirements.txt`, `Prototype/Backend/Dockerfile`, `Prototype/Loader/Dockerfile`, `Prototype/Frontend/package.json`, `docker-compose.yml`.

## 4. Data Model

The graph is created by `Prototype/Graph/load_to_neo4j.py` from seven CSV files in `Prototype/Data/`. `Note` nodes and the `risk_score`, `risk_level`, and `on_watchlist` properties are added at runtime by the backend — not by the loader.

### Node types

| Neo4j label | Source CSV | Key property | Other properties |
| --- | --- | --- | --- |
| `Person` | `persons.csv` | `person_id` | `name`, `age`, `gender`, `address`, `city`; + `risk_score`, `risk_level` (written by `risk.py`), `on_watchlist` (written by `watchlist.py`) once those endpoints are called |
| `Phone` | `phones.csv` | `phone_number` | — |
| `Account` | `bank_accounts.csv` | `account_id` | `bank_name` |
| `Vehicle` | `vehicles.csv` | `plate_number` | `vehicle_type` |
| `Case` | `cases.csv` | `case_id` | `description`, `location` |
| `Note` | Runtime via `notes.py` | `note_id` | `text`, `created_at` (ISO UTC) |

### Relationship types

| Relationship | Direction | Properties | Meaning |
| --- | --- | --- | --- |
| `OWNS` | `Person → Phone/Account/Vehicle` | — | A person owns a phone, bank account, or vehicle |
| `CALLED` | `Phone → Phone` | `timestamp`, `duration_seconds` | CDR — one phone called another |
| `TRANSACTED_WITH` | `Account → Account` | `timestamp`, `amount` | Bank transaction between two accounts |
| `INVOLVED_IN` | `Person → Case` | — | Person is linked to a case (from `cases.csv` `linked_person_ids` column) |
| `ANNOTATES` | `Note → any entity` | — | A note is attached to a Person, Phone, Account, Vehicle, or Case |

### Synthetic dataset (checked-in)

| File | Records |
| --- | --- |
| `persons.csv` | 80 persons |
| `phones.csv` | 110 phones |
| `bank_accounts.csv` | 80 accounts |
| `vehicles.csv` | 33 vehicles |
| `cases.csv` | 16 cases |
| `call_records.csv` | 325 call events |
| `transactions.csv` | 156 transactions |

### Path traversal scope

`paths.py` uses Neo4j's built-in `shortestPath()` over `OWNS | INVOLVED_IN | CALLED | TRANSACTED_WITH` relationships, capped at `MAX_HOPS = 10`. A chain can run through shared entities (Person A owns a Phone that CALLED a Phone owned by Person B) or shared cases (both persons linked to the same case node).

## 5. API Endpoints

23 routes total, defined in `Prototype/Backend/main.py` and backed by the modules listed in each row.

### Core graph

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/` | `main.py` | Health check — returns `{"status": "NETRA API running"}` |
| GET | `/person/{person_id}` | `main.py` | Person node + all directly connected nodes/relationships. `404` if not found |
| GET | `/person/{person_id}/network` | `main.py` | Extended network up to `depth` hops (`Query(2, ge=1, le=4)`). `404` if not found |
| GET | `/cluster/detect` | `main.py` | Most densely connected person + their linked persons. `404` if graph is empty |
| GET | `/search` | `main.py` | Case-insensitive partial name search, max 20 results (`Query(min_length=1)`) |
| GET | `/path/{from_id}/{to_id}` | `paths.py` | Shortest relationship chain between two persons. `404` if either person missing; `200` with `found=false` if no chain within `MAX_HOPS=10` |

### AI assistant

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| POST | `/ask` | `llm.py` | Body `{"question": "…"}`. Generates Cypher via Llama 3.1 → validates read-only → runs against Neo4j → explains result. Always returns `200`; failures surface in the `error` field |

### Risk scoring

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| POST | `/risk/precompute` | `risk.py` | Recomputes and persists `risk_score`/`risk_level` on every Person. Returns `scored_count` and `top_5_highest_risk` |
| GET | `/risk/{person_id}` | `risk.py` | On-demand score for one person (recomputes all for consistency). `404` if not found |

### Timeline

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/person/{person_id}/timeline` | `timeline.py` | Merged, chronologically-sorted call + transaction events for a person. `404` if not found |

### Cases

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/cases` | `cases.py` | All cases with `linked_person_count` |
| GET | `/cases/{case_id}` | `cases.py` | Full detail: case fields + linked persons (by risk desc) + their phones/accounts/vehicles. `404` if not found |

### Dashboard

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/dashboard` | `dashboard.py` | Entity counts, risk distribution, 5 most-connected people, 5 busiest cases |

### Watchlist

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/watchlist` | `watchlist.py` | All currently flagged persons, alphabetical |
| POST | `/watchlist/{person_id}` | `watchlist.py` | Sets `on_watchlist=true` on the Person node. `404` if not found |
| DELETE | `/watchlist/{person_id}` | `watchlist.py` | Sets `on_watchlist=false`. `404` if not found |

### Notes

| Method | Path | Module | Description |
| --- | --- | --- | --- |
| GET | `/entities/{entity_type}/{entity_id}/notes` | `notes.py` | All notes on an entity, newest first. `400` if `entity_type` not in whitelist |
| POST | `/entities/{entity_type}/{entity_id}/notes` | `notes.py` | Body `{"text": "…"}` (1–2000 chars). Creates a `Note` node linked via `ANNOTATES`. `404` if entity not found |
| DELETE | `/notes/{note_id}` | `notes.py` | Deletes one note. `404` if not found |

## 6. Key Features

### 6.1 Risk Scoring (`risk.py`)

Scores every Person 0–100 using a two-pass heuristic — not a trained ML model.

**Pass 1 — own score** (normalized to 0–1):

```
own_score = 0.5 × (degree / max_degree) + 0.5 × (case_count / max_cases)
```

`degree` counts all direct relationships (phones, accounts, vehicles, cases). Both terms are normalized across all persons so scores are relative, not absolute.

**Pass 2 — neighbor blend**:

```
neighbor_avg  = mean(own_score) over persons linked via a shared Phone/Account/Vehicle/Case
final_score   = (0.7 × own_score + 0.3 × neighbor_avg) × 100
```

The 30% neighbor term is a one-hop guilt-by-association nudge. Scores are written back onto Person nodes as `risk_score` (0–100, one decimal) and `risk_level` (`High` ≥ 66, `Medium` ≥ 33, `Low` below that) in a single batched `UNWIND` query. Because they're plain node properties, every endpoint that returns Person nodes picks them up automatically — no per-endpoint changes needed.

### 6.2 AI Assistant (`llm.py`)

Full pipeline on `POST /ask`:

1. Send the investigator's question to Llama 3.1 8B (Ollama, `temperature=0.1`) with a system prompt containing the graph schema and strict read-only Cypher rules
2. Strip any markdown code fences the model adds despite instructions
3. Validate the generated Cypher: reject if it contains `CREATE`, `MERGE`, `DELETE`, `DETACH`, `SET`, `REMOVE`, `DROP`, `CALL {`, `LOAD CSV`, or has no `RETURN` clause — raises `UnsafeQueryError`
4. Run the validated Cypher against Neo4j
5. Send the question + Cypher + result rows back to the model and ask for a plain-English explanation

All failure modes (Ollama unreachable, timeout, `UnsafeQueryError`, Neo4j syntax error) return HTTP `200` with the error in the `error` field rather than a bare 500, so the frontend can always show a useful message. Configuration: `OLLAMA_HOST` env var (default `http://localhost:11434`), `OLLAMA_MODEL` env var (default `llama3.1:8b`).

### 6.3 Cluster Detection (`GET /cluster/detect`)

Plain Cypher — no GDS plugin. For each Person, counts how many other distinct Persons they're linked to via a shared Phone, Account, Vehicle, or Case (`MATCH (p:Person)-[:OWNS|INVOLVED_IN]-(shared)-[:OWNS|INVOLVED_IN]-(other:Person)`), then returns the highest-degree person plus everyone they're linked to that way. Response includes `center_person_id`, `connected_ids`, `connection_count`, `shared_link_count`, and a human-readable `explanation` string. The detection is deterministic, not learned.

### 6.4 Path Finder (`paths.py`)

`GET /path/{from_id}/{to_id}` finds the shortest relationship chain between two persons using Neo4j's built-in `shortestPath()` over `OWNS | INVOLVED_IN | CALLED | TRANSACTED_WITH`, capped at `MAX_HOPS = 10`. Response includes:

- `found` (bool), `hops` (int)
- `steps` — ordered list of `{from, from_type, relationship, to, to_type}` for plain-English display in the sidebar
- `graph` — `{nodes, edges}` JSON for rendering the chain in the graph view
- `person_ids` — every Person on the chain, in traversal order, for highlighting

If both persons exist but no chain is found within 10 hops, returns `200` with `found=false` rather than `404`.

### 6.5 Watchlist (`watchlist.py`)

Stores `on_watchlist=true/false` directly on the Person node — the same pattern as `risk_score`/`risk_level`. Because it's a node property, every endpoint that already returns Person nodes carries it automatically with no per-endpoint wiring. In the frontend, Cytoscape's `node[?onWatchlist]` selector (truthy check, not just attribute existence) renders a gold double-border ring on those nodes in every graph view.

### 6.6 Notes (`notes.py`)

Each note is its own `(:Note {note_id, text, created_at})` node linked to its target via `ANNOTATES`, not a property on the target. This allows multiple notes per entity, each with its own timestamp, and clean single-note deletion. `entity_type` is validated against the five-item whitelist `{Person, Phone, Account, Vehicle, Case}` before being interpolated as a Cypher label — the only way to safely use a label in Cypher, since labels can't be parameterized.

### 6.7 Dashboard → Case auto-navigation

The Dashboard's "Busiest Cases" list calls `onViewCase(case_id)` in `App.jsx`, which lifts `pendingCaseId` state to the app level, sets it, then switches to the Cases view. `CasesPage` receives `initialCaseId` as a prop, and a `useEffect` dependent on `[initialCaseId, loading]` calls `handleSelectCase` as soon as the case list finishes loading, then scrolls the matching list item into view with `scrollIntoView({behavior:"smooth",block:"nearest"})`.

## 7. Setup Instructions

The synthetic CSV data is checked in. No data-generation script is needed.

**Prerequisites:** Docker + Docker Compose, Node.js + npm

### Option A — Docker Compose (recommended)

```bash
# From the repository root — starts Neo4j, loads data, starts Ollama,
# pulls llama3.1:8b, then starts the FastAPI backend
docker-compose up --build
```

First run takes several minutes (pulling Neo4j and Ollama images + the \~4.7 GB model). Subsequent runs are fast — data and model are persisted in `neo4j_data` and `ollama_data` Docker volumes.

Then, in a separate terminal:

```bash
cd Prototype/Frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### Option B — Manual

```bash
# Terminal 1 — Neo4j
docker run --name netra-neo4j \
  -p 7474:7474 -p 7687:7687 \
  -e NEO4J_AUTH=neo4j/password123 \
  neo4j:5.24

# Terminal 2 — load data
python Prototype/Graph/load_to_neo4j.py

# Terminal 3 — Ollama
ollama serve
ollama pull llama3.1:8b

# Terminal 4 — backend
cd Prototype/Backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# Terminal 5 — frontend
cd Prototype/Frontend
npm install && npm run dev
```

`db.py` reads `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD` from environment variables, falling back to `bolt://localhost:7687` / `neo4j` / `password123`. `llm.py` reads `OLLAMA_HOST` (default `http://localhost:11434`) and `OLLAMA_MODEL` (default `llama3.1:8b`). Both setup paths work from the same codebase without edits.

CORS is configured to allow `http://localhost:3000` and `http://localhost:5173`.

### First steps after launch

1. Open `http://localhost:5173` — the Dashboard loads immediately
2. Click **Graph** → search any name or click **Detect Cluster** to load a network
3. Click **Compute Risk Scores** once to populate risk colors and the Dashboard's risk distribution chart
4. Use the **AI Assistant** to ask questions in plain English (e.g. "Which persons are linked to case C004?")

## 8. Current Status

### Implemented

- Synthetic CSV-based investigation dataset (80 persons, 325 calls, 156 transactions, 16 cases)
- Neo4j graph with Person, Phone, Account, Vehicle, Case, and runtime Note nodes
- Full relationship set: `OWNS`, `CALLED`, `TRANSACTED_WITH`, `INVOLVED_IN`, `ANNOTATES`
- Person lookup, configurable network traversal (depth 1–4), case-insensitive name search
- Shortest-path finder between any two persons (`shortestPath()`, max 10 hops), with step-by-step sidebar display and graph rendering of the chain
- Degree-based cluster detection (plain Cypher, no GDS required)
- Natural-language query assistant — Llama 3.1 8B via Ollama, fully local, with read-only Cypher validation and result explanation
- Heuristic risk scoring (0–100), pre-computed for all persons or on-demand for one, with two-pass neighbor blending
- Per-person call/transaction timeline
- Case browser with linked persons (sorted by risk), and linked entities as evidence proxy
- Dashboard landing page with counts, risk distribution, most-connected people, busiest cases, and direct auto-selecting navigation to case detail
- Watchlist: flag/unflag persons, persisted on the node, gold-ring highlighted in every graph view
- Notes: free-text timestamped annotations on any entity type, stored as separate `Note` nodes
- CSV and PDF export of the current graph view
- React frontend with Cytoscape visualization, Graph/Cases/Dashboard view switcher, and sidebar panels for AI chat, timeline, watchlist, notes, and path finder
- One-command local stack via Docker Compose with pinned dependency versions

### Not implemented

- Neo4j GDS community detection (Louvain, Leiden) — cluster detection uses plain Cypher
- Trained ML models for risk, classification, or entity resolution — risk scoring is a hand-written heuristic
- NER or general NLP beyond schema-aware Cypher generation
- A dedicated evidence data model — Case view "linked entities" are a structural proxy
- Authentication or role-based access control
- Automated test suite or CI/CD pipeline
- Real government, CDR, banking, police, or intelligence-system integration
- Production deployment or cloud hosting

## 9. Responsible AI Note

NETRA is an investigative decision-support prototype. It surfaces potentially significant relationships, network structures, and risk scores for investigator review. It does not identify individuals as criminals and does not determine guilt.

- **Cluster detection** is a deterministic Cypher query counting shared-entity connections — not a trained predictive model and not an accusation
- **Risk scoring** is a hand-written structural heuristic over graph connectivity and case involvement — not a trained classifier, not a measure of criminality, and not evidence of wrongdoing
- **Watchlist and notes** are investigator-driven annotations, not automated flags — they carry no inference of guilt on their own
- **AI Assistant** translates questions into read-only Cypher queries and summarizes result rows — it does not draw conclusions about guilt or make accusations; generated queries are shown on demand for full transparency
- **All data is synthetic** — no real personal, financial, or criminal records are involved

Final investigative decisions remain human-led and subject to applicable law, authorization, privacy requirements, and data-governance controls.

