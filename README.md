# SEC Filing Intelligence

> **Ask questions about SEC filings in plain English.** An AI agent looks up reported figures, reads the filings, checks its numbers, and answers with links to the source. Then you can ask a follow-up.

**Live Demo:** [sec-intelligence-system.vercel.app](https://sec-intelligence-system.vercel.app) · **GitHub:** [source code](https://github.com/bhattaraisubal/sec-intelligence-system)

![An answer comparing Apple and Microsoft, with cited passages highlighted and linked to their source filings](docs/agent-screenshot.png)

## Why I Built This

### The problem

Try answering this:

> *"Compare revenue of AAPL vs MSFT 2023 — what contributed the most to revenue generation for each company?"*

Sounds simple. Here's what it actually takes:

**If you do this manually:**

1. Go to [SEC EDGAR](https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany)
2. Search for Apple's FY2023 10-K filing
3. Scroll through **80+ pages** of legal boilerplate
4. Find the Consolidated Statements of Operations — extract total revenue
5. Scroll further to the segment reporting footnotes — figure out which segment (iPhone? Services?) drove the most revenue
6. **Now repeat the entire process for Microsoft:**
   - Find MSFT's FY2023 10-K
   - Extract total revenue
   - Locate segment reporting (Intelligent Cloud vs Productivity vs Personal Computing)
   - Normalize for fiscal year differences (Apple ends in September, Microsoft ends in June)
   - Cross-check management commentary in MD&A
   - Make sure the numbers actually tie to the XBRL data

That's **30–60 minutes** of manual work. For one question.

**What the agent finds, in seconds:**

| | Apple (AAPL) | Microsoft (MSFT) |
|---|---|---|
| **FY2023 revenue** | $383.29B | $211.91B |
| **Largest contributor** | iPhone: $200.58B (52%) | Intelligent Cloud: $87.91B (41%) |
| **Second largest** | Services: $85.20B (22%) | Productivity and Business Processes: $69.27B (33%) |

Apple is shown by product and Microsoft by business segment, as originally reported in each FY2023 10-K. Every answer links to the filings it used, and you can watch each lookup as it happens.

### The core insight

SEC filings contain **two fundamentally different types of information**:

| Type | Examples | Right retrieval method |
|------|----------|----------------------|
| **Structured data** | Revenue, net income, EPS, total assets | Relational DB queries over parsed XBRL facts |
| **Unstructured narrative** | Risk Factors, MD&A, Business descriptions | Vector similarity search + reranking |

Real analyst questions often need **both**, and what to look up next depends on what the last lookup showed. A pipeline that retrieves once and answers once can't do that, so an agent decides each step.

### What makes it different

- **It works in steps.** The agent splits a question into lookups, runs independent ones in parallel, reads the results, and tries another route when one comes back empty
- **It remembers the conversation.** Ask "what drove that?" or "how does NVIDIA compare?"
- **Numbers come from structured data.** Financial metrics come from XBRL facts, and margins and growth rates come from a calculator tool, not the model's arithmetic
- **Search is for narrative.** Risks, strategy and management's explanations come from pgvector search with cross-encoder reranking over 130K+ filing chunks
- **It checks its figures.** Dollar amounts and percentages are matched to the retrieved data. A mismatch gets one correction, and anything still unmatched is flagged to the reader
- **It handles the awkward parts of filings**
  - Fiscal years end in different months (NVIDIA's FY2024 ran Feb 2023–Jan 2024)
  - One filing holds this quarter, last year's quarter and year-to-date totals, so facts are selected by their actual period dates
  - Companies change XBRL tags over time (`us-gaap:Revenues` → `us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax`)
  - There is no Q4 10-Q, so Q4 is derived from the annual total

## Architecture

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'primaryColor': '#1e293b', 'primaryBorderColor': '#475569', 'lineColor': '#64748b'}}}%%
graph TD
    A["Question + recent chat"] --> B["Research agent<br/>GPT-6 Luna"]
    B <-->|"calls and results, repeated as needed"| tools

    subgraph tools [" Tools "]
        direction TB
        D["get_metrics<br/>XBRL figures"]
        E["get_segments<br/>revenue breakdowns"]
        F["search_filings<br/>vector search + reranking"]
        G["get_statement<br/>full statements"]
        H["calculate<br/>margins, growth, ratios"]
    end

    tools --> K[("PostgreSQL + pgvector")]
    B -->|"draft answer"| V{"Figures and<br/>citations traced?"}
    V -->|"no"| X["Correct once,<br/>then flag what remains"]
    V -->|"yes"| R["Answer with source links"]
    X --> R

    classDef io fill:#10b981,stroke:#059669,color:#fff,stroke-width:2px
    classDef agent fill:#8b5cf6,stroke:#7c3aed,color:#fff,stroke-width:2px
    classDef check fill:#f59e0b,stroke:#d97706,color:#fff,stroke-width:2px
    classDef db fill:#3b82f6,stroke:#2563eb,color:#fff,stroke-width:2px
    class A,R io
    class B agent
    class V,X check
    class K db
    style tools fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
```

Each step streams to the browser over SSE as it happens. A question is capped at 10 steps, and the agent stops looking things up after 120 seconds. See [Research Agent](docs/architecture.md#research-agent-agentpy-agent_toolspy) for details.

<details>
<summary>Original fixed pipeline (still available at <code>/query</code>)</summary>

This version classifies each question, sends it down one of five retrieval routes, and answers once. It also provides a 0–100 confidence score and contradiction detection.

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'primaryColor': '#1e293b', 'primaryBorderColor': '#475569', 'lineColor': '#64748b'}}}%%
graph TD
    A["🔍 User Query"] --> B["React Frontend"]
    B -->|"SSE"| C["FastAPI Backend"]

    subgraph classification [" 🧠 Classification "]
        C --> D["Query Classifier<br/>GPT-4o-mini"]
        D --> E{{"5-Way Router"}}
    end

    subgraph retrieval [" 📡 Retrieval Routes "]
        E -->|"metric_lookup"| F["XBRL Facts<br/>annual / quarterly"]
        E -->|"timeseries"| G["XBRL Timeseries<br/>multi-period"]
        E -->|"full_statement"| H["Financial Statements<br/>income / balance / cash"]
        E -->|"narrative"| I["Vector Search<br/>pgvector cosine"]
        E -->|"hybrid"| J["Relational + Vector"]
    end

    subgraph storage [" 🗄️ Data Layer "]
        K[("PostgreSQL + pgvector")]
    end

    F --> K
    G --> K
    H --> K
    I --> K
    J --> K

    I --> L["Cross-Encoder Reranker<br/>ms-marco-MiniLM-L-6-v2"]
    J --> L

    subgraph trust [" 🛡️ Trust & Validation "]
        M["Guardrails"]
        M --> N["Contradiction Detection<br/>narrative vs XBRL"]
        N --> O["Confidence Scoring<br/>5 signals → 0-100"]
    end

    K --> M
    L --> M

    O --> P["Answer Generation<br/>GPT-4o-mini"]
    P --> Q["⚡ Streamed Response<br/>with source attribution"]

    classDef input fill:#10b981,stroke:#059669,color:#fff,stroke-width:2px
    classDef router fill:#f59e0b,stroke:#d97706,color:#fff,stroke-width:2px
    classDef db fill:#3b82f6,stroke:#2563eb,color:#fff,stroke-width:2px
    classDef ml fill:#8b5cf6,stroke:#7c3aed,color:#fff,stroke-width:2px

    class A,Q input
    class E router
    class K db
    class L ml

    style classification fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style retrieval fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style storage fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style trust fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
```

</details>

### Data Ingestion Pipeline

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'primaryColor': '#1e293b', 'primaryBorderColor': '#475569', 'lineColor': '#64748b'}}}%%
graph LR
    A["🌐 SEC EDGAR API"] -->|"rate limited"| B["Fetch Metadata"]

    subgraph parse [" 📊 Parse & Extract "]
        B --> C["Parse XBRL"]
        B --> E["Fetch Statements"]
        B --> G["Extract Sections"]
    end

    subgraph store [" 🗄️ Store "]
        C --> D[("annual_facts<br/>quarterly_facts")]
        E --> F[("financial_documents")]
        G --> H[("filing_sections")]
    end

    subgraph embed [" 🔮 Embed "]
        H --> I["Chunk + Embed<br/>text-embedding-3-small"]
        I --> J[("sections_10k<br/>sections_10q")]
    end

    classDef source fill:#f59e0b,stroke:#d97706,color:#fff,stroke-width:2px
    classDef db fill:#3b82f6,stroke:#2563eb,color:#fff,stroke-width:2px
    classDef vector fill:#8b5cf6,stroke:#7c3aed,color:#fff,stroke-width:2px

    class A source
    class D,F db
    class J vector

    style parse fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style store fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style embed fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
```

For detailed documentation, see:
- [Key Decisions & Challenges](docs/decisions-and-challenges.md) - Engineering trade-offs, domain complexities, deployment, and lessons learned
- [System Architecture](docs/architecture.md) - Component design, data flow, caching, guardrails
- [Database Design](docs/database.md) - Table schemas, indexes, vector search, data volumes
- [Retrieval Routes](docs/retrieval-routes.md) - How each route in the original `/query` pipeline works

## Features

- **Multi-step research** - The agent plans lookups and adapts to what it finds
- **Follow-up questions** - Multi-turn chat that keeps context
- **Live step trace** - See each lookup and its result as it runs, and stop at any time
- **Figure tracing** - Shows how many figures were matched to retrieved data, and flags any that were not
- **Highlighted citations** - Text and table values cited to a filing are highlighted. Hover a source to see exactly what it supports, or click through to sec.gov
- **Company overview** - Latest annual revenue, net income and margin for every covered company
- **Cost tracking** - Token usage and estimated cost per question
- **Redis caching** - Repeated standalone questions return instantly (optional)

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React, Tailwind CSS |
| Backend | FastAPI, Python |
| Database | PostgreSQL + pgvector |
| Embeddings | OpenAI `text-embedding-3-small` (1536 dims) |
| Reranking | `cross-encoder/ms-marco-MiniLM-L-6-v2` |
| LLM | GPT-6 Luna (agent), GPT-4o-mini (`/query` pipeline) |
| Data Source | SEC EDGAR (XBRL + full filings) |

## Coverage

**Tickers:** AAPL, MSFT, NVDA, AMZN, GOOGL, META, BRK-B, LLY, AVGO, JPM

**Filings:** 10-K (annual) and 10-Q (quarterly) from 2010 to present

## Limitations

- Figure tracing checks numbers, not reasoning. An answer can quote correct figures and still compare them wrongly, so check the linked filing before relying on it
- Narrative search covers Risk Factors, MD&A and some Business sections, not whole filings
- Quarterly cash flow is stored only for Q1 for some companies (AAPL, NVDA, AVGO). The agent can work out later quarters from year-to-date statements
- Not investment advice

## Project Structure

```
sec_rag_system/
├── api_server.py              # FastAPI server (SSE streaming + REST)
├── agent.py                   # Research agent: tool loop, verification, streaming
├── agent_tools.py             # Agent tools: metrics, segments, search, statements, calculator
├── tests/                     # Offline agent tests
├── rag_query.py               # Original /query pipeline, plus shared XBRL concept mapping
├── config.py                  # Tickers, years, fiscal year mappings
├── guardrails.py              # Query validation, retrieval filtering, confidence scoring
├── guardrails.yaml            # Guardrail thresholds and config
├── cache.py                   # Redis caching layer
├── chunk_and_embed.py         # Section chunking + OpenAI embeddings
├── xbrl_to_postgres.py        # XBRL parsing + PostgreSQL storage
├── fetch_financials_to_postgres.py  # Financial statement fetching
├── filing_sections.py         # 10-K/10-Q section extraction
├── section_vector_tables.py   # pgvector table setup
├── backfill_pipeline.py       # Unified data ingestion pipeline
├── requirements.txt           # Python dependencies
├── requirements-server.txt    # Smaller set for the hosted server
├── render.yaml                # Render deployment config
├── Procfile                   # Process start command
└── frontend/                  # React frontend
    └── src/
        ├── App.js             # Screens: company overview, chat, sources
        ├── Answer.js          # Answer rendering with highlighted citations
        ├── citations.js       # Works out which text each citation covers
        └── About.js           # "How it works" page
```

## Local Development

### Prerequisites

- Python 3.11+
- PostgreSQL 17 with pgvector extension
- Node.js 18+
- Redis (optional, for caching)

### Setup

```bash
# Clone
git clone https://github.com/bhattaraisubal/sec-intelligence-system.git
cd sec-intelligence-system

# Backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Create .env
cat > .env << 'EOF'
OPENAI_API_KEY=sk-...
PG_HOST=localhost
PG_PORT=5432
PG_USER=your_user
PG_PASSWORD=your_password
PG_DATABASE=sec_filings
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSION=1536
EOF

# Start backend
uvicorn api_server:app --reload --port 8000

# Frontend (separate terminal)
cd frontend
npm install
npm start
```

### Tests

```bash
# No OpenAI calls. Database tests are skipped if Postgres isn't running
python -m unittest discover tests
cd frontend && npm test -- --watchAll=false
```

### Data Ingestion

```bash
# Run the backfill pipeline to populate the database
python backfill_pipeline.py
```

## Deployment

Set up for **Render** (backend), **Neon** (PostgreSQL) and **Vercel** (frontend). `render.yaml` defines the backend: in Render, choose New → Blueprint and pick this repository.

| Component | Service |
|-----------|---------|
| Frontend | [Vercel](https://vercel.com) (free) |
| Backend | [Render](https://render.com) (free, 512 MB; sleeps when idle) |
| Database | [Neon](https://neon.com) with pgvector (about 3.5 GB, so a paid plan) |

### Environment Variables (Render)

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Neon's pooled connection string (auto-parsed into PG_* vars) |
| `OPENAI_API_KEY` | OpenAI API key |
| `FRONTEND_URL` | Vercel frontend URL (for CORS) |
| `EMBEDDING_MODEL` | `text-embedding-3-small` |
| `EMBEDDING_DIMENSION` | `1536` |
| `AGENT_MODEL` | Optional. Agent model (default `gpt-6-luna`) |
| `AGENT_REASONING_EFFORT` | Optional. Default `medium` |
| `RERANK_ENABLED` | Optional. `false` skips the reranking model, which doesn't fit in 512 MB (default `true`) |
| `DAILY_QUERY_LIMIT` | Optional. Questions per visitor per day, including follow-ups (default `5`) |
| `GLOBAL_DAILY_LIMIT` | Optional. Questions per day across all visitors (default `60`) |

Deploy the backend before the frontend: the web app needs `/agent/stream`.

### Environment Variables (Vercel)

| Variable | Description |
|----------|-------------|
| `REACT_APP_BACKEND_URL` | Render backend URL |

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/agent/stream` | SSE research agent: `{"query": "...", "history": [{"question", "answer"}]}` |
| POST | `/query/stream` | SSE streaming query (classification + plan + result) |
| POST | `/query` | Non-streaming query |
| GET | `/companies` | Latest annual headline figures for each company |
| GET | `/health` | Health check |
| GET | `/cache/stats` | Redis cache statistics |
| POST | `/cache/clear` | Clear cache (optional `layer` param) |

## Example Questions

- "Why did NVIDIA's revenue grow so much in fiscal 2025?" Then: "What risks did management flag about that?"
- "Compare operating margins for Apple, Microsoft and Alphabet since 2022"
- "What drove Broadcom's drop in net income in fiscal 2024?"
- "How much free cash flow did Apple generate each quarter of fiscal 2024?"
- "Show JPMorgan's balance sheet for 2023"
