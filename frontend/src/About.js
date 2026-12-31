/* How the system works: data, agent, tools and checks. */
export default function About() {
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <h1 className="mb-6 text-xl font-semibold text-bb-gray-100">How it works</h1>
        {/* Data ingestion pipeline */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-semibold text-accent mb-3">Data Ingestion Pipeline</h3>
            <p className="text-sm text-bb-gray-300 leading-relaxed mb-4">
              SEC EDGAR filings are fetched, parsed, and stored across multiple specialized tables.
              A single EDGAR fetch per filing feeds all downstream processors to avoid duplicate requests.
            </p>

            {/* Ingestion flow: Fetch → fan-out → Chunk & Embed */}
            {(() => {
              const StepBox = ({ s, className: cx }) => (
                <div className={`rounded border border-accent/30 bg-bb-panel px-3 py-2 text-center ${cx || ""}`}>
                  <div className={`text-xs font-bold ${s.color}`}>{s.step}</div>
                  <div className="text-xs text-bb-gray-400 mt-0.5">{s.detail}</div>
                </div>
              );
              const HArrow = ({ direction }) => (
                <svg className="h-3 w-4 text-accent/50 flex-shrink-0" fill="none" viewBox="0 0 16 12" stroke="currentColor" strokeWidth={1.5}>
                  {direction === "left" ? (
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 6H3m0 0l3-3M3 6l3 3" />
                  ) : (
                    <path strokeLinecap="round" strokeLinejoin="round" d="M1 6h12m0 0l-3-3m3 3l-3 3" />
                  )}
                </svg>
              );
              const VArrow = () => (
                <svg className="h-4 w-3 text-accent/50" fill="none" viewBox="0 0 12 16" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 1v12m0 0l-3-3m3 3l3-3" />
                </svg>
              );
              return (
                <div className="py-2">
                  {/* Row 1: Fetch → fan-out */}
                  <div className="flex items-center gap-0">
                    <div className="flex-1 min-w-0">
                      <StepBox s={{ step: "Fetch", detail: "SEC EDGAR filings", color: "text-accent" }} className="flex-1" />
                    </div>
                    <HArrow direction="right" />
                    <div className="flex-[3] min-w-0 rounded border border-bb-border/30 bg-bb-panel/30 px-2 py-1.5">
                      <div className="text-xs text-bb-gray-400 text-center mb-1.5">parallel per filing</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {/* XBRL — goes straight to DB */}
                        <div className="rounded border border-accent/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-xs font-bold text-bb_blue-bright">Parse XBRL</div>
                          <div className="text-[11px] text-bb-gray-400 mt-0.5">Facts → PostgreSQL</div>
                        </div>
                        {/* Sections — feeds into Chunk & Embed */}
                        <div className="rounded border border-amber/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-xs font-bold text-amber">Extract Sections</div>
                          <div className="text-[11px] text-bb-gray-400 mt-0.5">Risk Factors, MD&A</div>
                        </div>
                        {/* Statements — goes straight to DB */}
                        <div className="rounded border border-accent/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-xs font-bold text-bb_blue-bright">Statements</div>
                          <div className="text-[11px] text-bb-gray-400 mt-0.5">Markdown → PostgreSQL</div>
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Down arrow from Extract Sections only */}
                  <div className="flex">
                    <div className="flex-1" />
                    <div className="flex-[3] flex justify-center">
                      <div className="flex flex-col items-center">
                        <VArrow />
                        <span className="text-[11px] text-bb-gray-400 -mt-1">only sections</span>
                      </div>
                    </div>
                  </div>
                  {/* Row 2: Chunk & Embed — only section text */}
                  <div className="flex">
                    <div className="flex-1" />
                    <div className="flex-[3] flex justify-center">
                      <StepBox s={{ step: "Chunk & Embed", detail: "Sliding window → OpenAI embeddings → pgvector", color: "text-amber" }} className="min-w-[220px]" />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Ingestion details: two-column */}
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="text-xs font-semibold text-accent mb-2 ">Structured Data</div>
                <ul className="space-y-1.5">
                  {[
                    "XBRL facts parsed into annual_facts and quarterly_facts tables",
                    "Facts classified by period duration (70\u2013120d quarterly, 330\u2013420d annual)",
                    "Financial statements converted to markdown (Q4 derived automatically)",
                  ].map((text, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-bb_blue-bright/70 flex-shrink-0" />
                      <span className="text-xs text-bb-gray-400 leading-relaxed">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="text-xs font-semibold text-amber mb-2 ">Vector Data</div>
                <ul className="space-y-1.5">
                  {[
                    "Section text chunked with sliding window (sentence-boundary snapping)",
                    "Subsection headings prepended to each chunk for context",
                    "Batch embedded via OpenAI text-embedding-3-small (1536 dims)",
                    "Stored in pgvector for cosine similarity search",
                  ].map((text, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber/70 flex-shrink-0" />
                      <span className="text-xs text-bb-gray-400 leading-relaxed">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Agent loop */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-semibold text-accent mb-3">How the Agent Works</h3>
            <p className="text-sm text-bb-gray-300 leading-relaxed mb-4">
              There is no fixed pipeline. The model decides what to look up, reads the results, and
              repeats until it can answer. Every step is shown as it happens.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {[
                { step: "1. Plan", detail: "Break the question into lookups" },
                { step: "2. Look up", detail: "Run tools in parallel" },
                { step: "3. Read and repeat", detail: "Dig deeper or change approach" },
                { step: "4. Verify", detail: "Trace figures, then answer" },
              ].map((x) => (
                <div key={x.step} className="rounded border border-accent/30 bg-bb-panel px-3 py-2 text-center">
                  <div className="text-xs font-bold text-accent">{x.step}</div>
                  <div className="text-xs text-bb-gray-400 mt-0.5">{x.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Data layer */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-semibold text-accent mb-4">Data Layer</h3>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="h-4 w-4 text-bb_blue-bright" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" />
                  </svg>
                  <span className="text-sm font-semibold text-bb_blue-bright">XBRL Structured Data</span>
                </div>
                <p className="text-sm text-bb-gray-400 leading-relaxed">
                  Machine-readable financial facts filed directly with the SEC.
                  Revenue, net income, EPS, total assets, and 70+ concepts parsed
                  from 10-K and 10-Q filings into <span className="text-bb-gray-300">annual_facts</span> and <span className="text-bb-gray-300">quarterly_facts</span> tables.
                </p>
              </div>
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="h-4 w-4 text-amber" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                  <span className="text-sm font-semibold text-amber">Vector Embeddings</span>
                </div>
                <p className="text-sm text-bb-gray-400 leading-relaxed">
                  Narrative sections (Risk Factors, MD&A) chunked and embedded
                  using OpenAI <span className="text-bb-gray-300">text-embedding-3-small</span> (1536 dims).
                  Stored in PostgreSQL with <span className="text-bb-gray-300">pgvector</span>, then reranked with a cross-encoder.
                </p>
              </div>
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="h-4 w-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5h1.5m-1.5 3h1.5m-7.5 3h7.5m-7.5 3h7.5m3-9h3.375c.621 0 1.125.504 1.125 1.125V18a2.25 2.25 0 01-2.25 2.25M16.5 7.5V18a2.25 2.25 0 002.25 2.25M16.5 7.5V4.875c0-.621-.504-1.125-1.125-1.125H4.125C3.504 3.75 3 4.254 3 4.875V18a2.25 2.25 0 002.25 2.25h13.5" />
                  </svg>
                  <span className="text-sm font-semibold text-accent">Financial Statements</span>
                </div>
                <p className="text-sm text-bb-gray-400 leading-relaxed">
                  Full income statements, balance sheets, and cash flow statements
                  from SEC EDGAR. Q4 values are auto-calculated by
                  subtracting Q1-Q3 from annual totals when not directly reported.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Agent tools */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-semibold text-accent mb-3">Agent Tools</h3>
            <p className="text-sm text-bb-gray-300 leading-relaxed mb-4">
              Five tools cover the range from exact figures to open-ended reading. The agent combines
              them as each question requires.
            </p>
            <div className="space-y-2.5">
              {[
                { route: "get_metrics", color: "text-bb_blue-bright", border: "border-bb_blue/20",
                  label: "Metrics", desc: "Reported figures for several companies and years at once, annual or quarterly, with year-over-year change." },
                { route: "get_segments", color: "text-accent", border: "border-accent/20",
                  label: "Segments", desc: "Breaks a metric down by product, business segment and geography to show what drove a change." },
                { route: "search_filings", color: "text-amber", border: "border-amber/20",
                  label: "Filing Search", desc: "Semantic search with cross-encoder reranking inside one 10-K or 10-Q: Risk Factors, MD&A and Business." },
                { route: "get_statement", color: "text-bb-gray-300", border: "border-bb-gray-400/20",
                  label: "Statements", desc: "Complete income statement, balance sheet or cash flow statement." },
                { route: "calculate", color: "text-bb-gray-200", border: "border-bb-gray-400/20",
                  label: "Calculator", desc: "Margins, growth rates and ratios are computed exactly, and only from figures the agent has looked up." },
              ].map((r) => (
                <div key={r.route}>
                  <div className={`flex gap-4 items-start rounded border ${r.border} bg-bb-panel px-4 py-3`}>
                    <span className={`text-xs font-bold ${r.color} mt-0.5 w-32 flex-shrink-0`}>{r.label}</span>
                    <span className="text-sm text-bb-gray-400 leading-relaxed">{r.desc}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Quality assurance */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-semibold text-accent mb-4">Quality Assurance</h3>
            <p className="text-sm text-bb-gray-300 leading-relaxed mb-4">
              Automated checks run on every answer. They confirm that figures and citations match
              retrieved data; they do not judge the reasoning, so read the source for important decisions.
            </p>
            <div className="space-y-4">
              <div>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-accent" />
                    <span className="text-sm font-semibold text-bb-gray-200">Figure Tracing</span>
                  </div>
                  <p className="text-sm text-bb-gray-400 leading-relaxed pl-4">
                    Dollar amounts, percentages and scaled numbers are matched, allowing for rounding,
                    against what the tools returned.
                  </p>
                </div>
              </div>
              <div>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-amber" />
                    <span className="text-sm font-semibold text-bb-gray-200">Self-Correction</span>
                  </div>
                  <p className="text-sm text-bb-gray-400 leading-relaxed pl-4">
                    An answer with an untraceable figure or missing citation goes back to the agent once.
                    Anything still untraceable is flagged next to the answer.
                  </p>
                </div>
              </div>
              <div>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-bb_blue-bright" />
                    <span className="text-sm font-semibold text-bb-gray-200">Period Matching</span>
                  </div>
                  <p className="text-sm text-bb-gray-400 leading-relaxed pl-4">
                    Facts are chosen by period dates, which avoids mixing quarters with year-to-date totals
                    and handles fiscal years that end on different dates.
                  </p>
                </div>
              </div>
              <div>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-bb_red" />
                    <span className="text-sm font-semibold text-bb-gray-200">Limits</span>
                  </div>
                  <p className="text-sm text-bb-gray-400 leading-relaxed pl-4">
                    Each question has a cap on steps and time. Questions outside the covered companies and
                    years get a plain explanation instead of a guess.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Tech stack */}
        <div>
          <div className="rounded border border-bb-border bg-bb-surface p-5">
            <h3 className="text-base font-semibold text-accent mb-4">Tech Stack</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {[
                { label: "LLM", value: "GPT-6 Luna" },
                { label: "Embeddings", value: "text-embedding-3-small" },
                { label: "Reranker", value: "MiniLM-L-6-v2" },
                { label: "Database", value: "PostgreSQL + pgvector" },
                { label: "Cache", value: "Redis (LRU)" },
                { label: "Data Source", value: "SEC EDGAR / XBRL" },
                { label: "Backend", value: "Python / FastAPI" },
                { label: "Frontend", value: "React" },
                { label: "Streaming", value: "Server-Sent Events" },
              ].map((t) => (
                <div key={t.label} className="rounded border border-bb-border/50 bg-bb-panel px-3 py-2.5 text-center">
                  <div className="text-xs text-bb-gray-400">{t.label}</div>
                  <div className="text-sm font-semibold text-bb-gray-200 mt-0.5">{t.value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

      <p className="mt-6 text-sm text-bb-gray-300">Developed by Subal Bhattarai</p>
    </div>
  );
}
