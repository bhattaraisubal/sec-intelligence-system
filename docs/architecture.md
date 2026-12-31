# System Architecture

## Overview

The SEC Filing Intelligence Engine is a financial data retrieval system that answers natural language questions about SEC filings. Under the hood, it leverages retrieval-augmented generation (RAG) — combining structured XBRL relational queries, full financial statements, and semantic vector search over filing narratives.

## High-Level Data Flow

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'primaryColor': '#1e293b', 'primaryBorderColor': '#475569', 'lineColor': '#64748b'}}}%%
graph TD
    A["🖥️ React Frontend<br/>served by FastAPI"] -->|"SSE / REST"| B["⚡ FastAPI Server<br/>api_server.py"]

    subgraph caching [" ⚡ Cache Layer "]
        C[("Redis Cache<br/>query · classify · retrieval")]
    end

    B --> C
    B --> D

    subgraph classification [" 🧠 Classification "]
        D["Query Classifier<br/>GPT-4o-mini"]
        D --> E{{"5-Way Router"}}
    end

    subgraph retrieval [" 📡 5 Retrieval Routes "]
        E -->|"metric_lookup"| F["XBRL Facts"]
        E -->|"timeseries"| G["XBRL Timeseries"]
        E -->|"full_statement"| H["Financial Statements"]
        E -->|"narrative"| I["pgvector Search"]
        E -->|"hybrid"| J["Relational + Vector"]
    end

    subgraph data [" 🗄️ Data Layer "]
        K[("PostgreSQL + pgvector<br/>1M+ facts · 134K+ chunks")]
    end

    F --> K
    G --> K
    H --> K
    I --> K
    J --> K

    I --> L["🔀 Cross-Encoder Reranker<br/>ms-marco-MiniLM-L-6-v2"]
    J --> L

    subgraph trust [" 🛡️ Trust Pipeline "]
        M["Guardrails"]
        M --> M2["Contradiction Detection<br/>narrative vs XBRL"]
        M2 --> M3["Confidence Scoring<br/>5 signals → 0-100"]
    end

    K --> M
    L --> M

    M3 --> N["✅ Answer Generation<br/>GPT-4o-mini + sources + cost"]

    classDef frontend fill:#10b981,stroke:#059669,color:#fff,stroke-width:2px
    classDef cache fill:#f59e0b,stroke:#d97706,color:#fff,stroke-width:2px
    classDef router fill:#f59e0b,stroke:#d97706,color:#fff,stroke-width:2px
    classDef db fill:#3b82f6,stroke:#2563eb,color:#fff,stroke-width:2px
    classDef ml fill:#8b5cf6,stroke:#7c3aed,color:#fff,stroke-width:2px
    classDef output fill:#10b981,stroke:#059669,color:#fff,stroke-width:2px

    class A frontend
    class C cache
    class E router
    class K db
    class L ml
    class N output

    style caching fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style classification fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style retrieval fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style data fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
    style trust fill:transparent,stroke:#475569,stroke-width:1px,stroke-dasharray:5 5
```

## Component Details

### Frontend (`frontend/src/`)

- **Framework**: React with Tailwind CSS
- **Communication**: Server-Sent Events (SSE) for streaming responses
- **Features**: Multi-turn chat, live trace of the agent's steps, numbered citations linking to SEC EDGAR, figure-tracing badge, cost tracking
- **Citation highlighting** (`citations.js`): A citation covers the sentence it ends, back to the previous citation. In tables, one in the header covers its column and one in the first cell covers its row. Highlights show what the agent cited, not independent proof that the filing supports it
- **Conversation state**: Held in the browser. Each request sends recent turns as `history`; the server is stateless

### API Server (`api_server.py`)

- **Framework**: FastAPI
- **Endpoints**:
  - `POST /agent/stream` - SSE streaming research agent (used by the frontend)
  - `POST /query/stream` - SSE streaming (classification -> retrieval plan -> result)
  - `POST /query` - Non-streaming (backwards compatible)
  - `GET /companies` - Latest annual figures for the company overview (cached for an hour)
  - `GET /health` - Health check
  - `GET /cache/stats` - Cache statistics
  - `POST /cache/clear` - Clear cache by layer
- **Web page**: Serves the built frontend from `frontend/build`, so production needs no CORS. Only the local dev frontend (`localhost:3000`) is allowed cross-origin
- **DATABASE_URL**: Auto-parsed into individual `PG_*` env vars for hosted databases

### Research Agent (`agent.py`, `agent_tools.py`)

A tool-using loop on the OpenAI Responses API. The model picks tools, reads the results, and repeats until it answers or reaches a limit.

| Tool | Purpose |
|------|---------|
| `get_metrics` | XBRL figures for several tickers, metrics and years, annual or quarterly |
| `get_segments` | A metric by product, business segment and geography |
| `search_filings` | Semantic search plus reranking within one 10-K or 10-Q |
| `get_statement` | A full financial statement |
| `calculate` | Arithmetic on figures the tools returned |

- **Events**: `step`, `tool_start`, `tool_end`, `answer_delta`, `note`, `revising`, `result`, `error`, `done`
- **Verification**: Dollar amounts, percentages and scaled numbers in the answer are matched to tool output, allowing for rounding. Untraceable figures, unknown citations or missing citations trigger one correction; whatever remains is flagged. This checks figures, not reasoning
- **Period matching**: Facts are chosen by period dates, not the stored `fiscal_year`. A filing also stores prior-year and year-to-date comparatives under its own label, and AVGO years ending in early November are labelled a year late
- **Known data gap**: Some tickers (e.g. AAPL, NVDA, AVGO) have only Q1 for quarterly cash flow, because 10-Qs report later quarters as year-to-date and those rows were not ingested
- **Settings**: `AGENT_MODEL` (default `gpt-6-luna`), `AGENT_REASONING_EFFORT` (`medium`), `AGENT_MAX_STEPS` (10), `AGENT_MAX_SECONDS` (120). Add a price to `_PRICING` in `rag_query.py` when changing the model, otherwise cost is not shown
- **Tests**: `python -m unittest discover tests` (no API or database needed)

### Query Engine (`rag_query.py`)

The original fixed pipeline, still served by `/query` and `/query/stream`.

The core pipeline has 4 stages:

**Stage 1: Classification** (`classify_query()`)
- Uses GPT-4o-mini with function calling to extract query metadata
- Determines: route, ticker(s), fiscal year/quarter, XBRL concepts, retrieval intent
- Results cached for 2 hours

**Stage 2: Retrieval** (5 route-specific retrievers)
- Each route fetches data from different sources (see [Retrieval Routes](retrieval-routes.md))
- Results cached for 1 hour

**Stage 3: Guardrails** (`guardrails.py`)
- Filters low-quality retrieval results
- Detects contradictions between narrative claims and XBRL data
- Computes confidence score (0-100) with 5 weighted signals

**Stage 4: Answer Generation**
- GPT-4o-mini synthesizes answer from filtered context
- Includes source attribution and confidence tier
- Token usage and cost tracked per query

### Caching (`cache.py`)

Four-layer Redis cache with graceful degradation (works without Redis):

| Layer | Key | TTL | Contents |
|-------|-----|-----|----------|
| Agent Results | `sec_rag:v3:agent:<hash>` | 1h | Agent answers to standalone questions (not follow-ups) |
| Query Results | `sec_rag:v3:query:<hash>` | 1h | Full `rag_query()` output |
| Classification | `sec_rag:v3:classify:<hash>` | 2h | `classify_query()` output |
| Retrieval | `sec_rag:v3:retrieval:<hash>` | 1h | Route-specific retrieval data |

### Guardrails (`guardrails.py` + `guardrails.yaml`)

All thresholds, weights, and keywords are config-driven via `guardrails.yaml`. No hardcoded logic.

**Retrieval Filtering**:
- Vector: min similarity (0.6), min rerank score (-1.0), max chunks (50)
- Relational: max 5 facts per concept
- Multi-ticker: fair per-ticker allocation

**Contradiction Detection**:
- Compares narrative directional claims ("revenue increased") against XBRL YoY changes
- Detects direction mismatches and magnitude discrepancies
- Severity: high (>10% gap) or medium

**Confidence Scoring** (5 signals):

| Signal | Weight | Description |
|--------|--------|-------------|
| Retrieval Quality | 25-40% | Source reliability (XBRL=90, statements=72, narrative=varies) |
| Source Coverage | 20-25% | How many requested dimensions were covered |
| Cross-Source Agreement | 15-20% | Contradiction penalties (-25 per high, -15 per medium) |
| Citation Density | 10-15% | Citations per sentence vs target (0.5) |
| Data Recency | 10-15% | Staleness penalty (-20 per year gap) |

**Tiers**: High (85+, green), Medium (60-84, yellow), Low (0-59, red)

### Database Connection Pattern

All modules use the same lazy singleton pattern:

```python
_connection_pool = None

def get_connection_pool():
    global _connection_pool
    if _connection_pool is None:
        _connection_pool = pool.ThreadedConnectionPool(
            minconn=1, maxconn=10,
            host=os.getenv("PG_HOST", "localhost"),
            port=os.getenv("PG_PORT", "5432"),
            user=os.getenv("PG_USER"),
            password=os.getenv("PG_PASSWORD"),
            database=os.getenv("PG_DATABASE")
        )
    return _connection_pool
```

## Data Ingestion Pipeline

The `backfill_pipeline.py` orchestrates the full ingestion:

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'primaryColor': '#1e293b', 'primaryBorderColor': '#475569', 'lineColor': '#64748b'}}}%%
graph LR
    A["🌐 SEC EDGAR API"] -->|"rate limited"| B["Fetch Metadata"]

    subgraph parse [" 📊 Parse & Extract "]
        B --> C["Parse XBRL"]
        B --> E["Fetch Statements"]
        B --> G["Extract Sections"]
    end

    subgraph store [" 🗄️ PostgreSQL "]
        C --> D[("annual_facts<br/>quarterly_facts")]
        E --> F[("financial_documents")]
        G --> H[("filing_sections")]
    end

    subgraph embed [" 🔮 Embedding Pipeline "]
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

Rate limited at 0.15s between SEC EDGAR API calls.
