import { useState, useEffect, useCallback, useRef } from "react";
import About from "./About";
import Answer from "./Answer";

// The hosted page is served by the backend, so it calls its own address.
const BACKEND_URL = process.env.NODE_ENV === "production" ? "" : process.env.REACT_APP_BACKEND_URL || "http://localhost:8000";

// Admin key from URL param (?admin_key=...) bypasses rate limits
const ADMIN_KEY = new URLSearchParams(window.location.search).get("admin_key") || "";

const EXAMPLE_QUERIES = [
  "Why did NVIDIA's revenue grow so much in fiscal 2025?",
  "Compare operating margins for Apple, Microsoft and Alphabet since 2022",
  "What drove Broadcom's drop in net income in fiscal 2024?",
  "Which of Meta's risk factors involve regulation, and what do they cost?",
  "Show JPMorgan's balance sheet for 2023",
];

/* ---------- Formatting ---------- */

function formatCost(cost) {
  return cost < 1 ? `${(cost * 100).toFixed(cost < 0.01 ? 3 : 2)}\u00a2` : `$${cost.toFixed(2)}`;
}

const formatBillions = (v) => `${v < 0 ? "-" : ""}$${(Math.abs(v) / 1e9).toFixed(1)}B`;

function Change({ value }) {
  if (value == null) return <span className="text-bb-gray-400">n/a</span>;
  return <span className={value < 0 ? "text-down" : "text-up"}>{value < 0 ? "\u2212" : "+"}{Math.abs(value).toFixed(1)}%</span>;
}

/* ---------- Company data ---------- */

const summaryPrompt = (c) => `Summarize ${c.name}'s fiscal ${c.fiscal_year}: results, what drove them, and the main risks`;

function CompanyTable({ companies, onPick }) {
  const head = "px-3 py-2 font-medium text-right whitespace-nowrap";
  const cell = "px-3 py-2 text-right whitespace-nowrap";
  return (
    <div className="overflow-x-auto border border-bb-border bg-bb-panel">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-bb-border bg-bb-surface text-xs text-bb-gray-300">
            <th scope="col" className="px-3 py-2 text-left font-medium">Company</th>
            <th scope="col" className={head}>Year ended</th>
            <th scope="col" className={head}>Revenue</th>
            <th scope="col" className={head}>Change</th>
            <th scope="col" className={head}>Net income</th>
            <th scope="col" className={head}>Change</th>
            <th scope="col" className={head}>Net margin</th>
            <th scope="col" className={head}>Filing</th>
          </tr>
        </thead>
        <tbody>
          {companies === undefined && Array.from({ length: 10 }, (_, i) => (
            <tr key={i} className="border-b border-bb-border/60 last:border-0"><td colSpan={8} className="px-3 py-2 text-bb-gray-400">{i === 0 ? "Loading company figures..." : "\u00a0"}</td></tr>
          ))}
          {companies?.map((c) => (
            <tr key={c.ticker} className="border-b border-bb-border/60 last:border-0 hover:bg-bb-hover">
              <td className="whitespace-nowrap px-3 py-2">
                <button onClick={() => onPick(summaryPrompt(c))} title={`Draft a question about ${c.name}`} className="flex items-baseline gap-3 text-left hover:text-accent">
                  <span className="w-12 font-mono text-xs font-semibold text-accent">{c.ticker}</span>
                  <span className="text-bb-gray-100">{c.name}</span>
                </button>
              </td>
              <td className={`${cell} text-bb-gray-300`}>{new Date(`${c.period_end}T00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
              <td className={`${cell} text-bb-gray-100`}>{formatBillions(c.revenue)}</td>
              <td className={cell}><Change value={c.revenue_yoy} /></td>
              <td className={`${cell} text-bb-gray-100`}>{formatBillions(c.net_income)}</td>
              <td className={cell}><Change value={c.net_income_yoy} /></td>
              <td className={cell}>{c.net_margin.toFixed(1)}%</td>
              <td className={cell}>
                {c.filing_url && <a href={c.filing_url} target="_blank" rel="noopener noreferrer" className="text-bb_blue-bright hover:underline" aria-label={`${c.name} 10-K`}>10-K</a>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompanyRail({ companies, onPick }) {
  return (
    <nav aria-label="Companies" className="hidden w-60 flex-shrink-0 overflow-y-auto border-r border-bb-border bg-bb-panel xl:block">
      <div className="flex justify-between border-b border-bb-border px-4 py-2.5 text-xs text-bb-gray-300">
        <span>Annual revenue</span><span>Change</span>
      </div>
      {companies.map((c) => (
        <button key={c.ticker} onClick={() => onPick(summaryPrompt(c))} title={`Draft a question about ${c.name}`}
          className="grid w-full grid-cols-[3.25rem_1fr_auto] items-baseline gap-2 border-b border-bb-border/60 px-4 py-2 text-left text-sm tabular-nums hover:bg-bb-hover">
          <span className="font-mono text-xs font-semibold text-accent">{c.ticker}</span>
          <span className="text-bb-gray-100">{formatBillions(c.revenue)}</span>
          <span className="text-xs"><Change value={c.revenue_yoy} /></span>
        </button>
      ))}
      <p className="px-4 py-3 text-xs text-bb-gray-400">Latest fiscal year on file</p>
    </nav>
  );
}

/* ---------- Agent steps ---------- */

const TOOL_LABELS = {
  get_metrics: "Metrics",
  get_segments: "Segments",
  search_filings: "Search",
  get_statement: "Statement",
  calculate: "Calculate",
};

function AgentTrace({ steps, running }) {
  if (steps.length === 0) return null;
  return (
    <ol className="divide-y divide-bb-border/60 border border-bb-border bg-bb-panel text-[13px]" aria-label="Agent steps">
      {steps.map((s) => s.type === "note" ? (
        <li key={s.id} className="px-3 py-1.5 text-bb-gray-300">{s.text}</li>
      ) : (
        <li key={s.id} className="grid grid-cols-[1rem_5rem_minmax(0,1fr)] gap-2 px-3 py-1.5">
          <span className="text-center">
            {s.ok === undefined
              ? <span className={`inline-block h-1.5 w-1.5 bg-accent align-middle ${running ? "animate-pulse-dot" : "opacity-40"}`} />
              : s.ok ? <span className="text-up">&#10003;</span> : <span className="text-down">!</span>}
          </span>
          <span className="text-bb-gray-300">{TOOL_LABELS[s.tool] || s.tool}</span>
          <span className="break-words text-bb-gray-100">
            {s.label}
            {s.summary && s.tool !== "calculate" && <span className={s.ok ? "text-bb-gray-400" : "text-down"}> &middot; {s.summary}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/* ---------- Answer details ---------- */

function SourceList({ sources, active, onInspect }) {
  return (
    <ul className="divide-y divide-bb-border/60">
      {sources.map((s) => {
        const [, type, ticker, period] = s.filing.match(/^\[(.+?)\] (.+?), FY (.+)$/) || [null, "", s.ticker, s.filing];
        const body = (
          <>
            <span className="cite !ml-0 mt-0.5 self-start">{s.id}</span>
            <span className="min-w-0">
              <span className="block text-sm text-bb-gray-100">
                <span className="font-mono text-xs font-semibold text-accent">{ticker}</span> {type} FY{period}
              </span>
              {s.reference && <span className="mt-0.5 block break-words text-xs text-bb-gray-300">{s.reference}</span>}
            </span>
          </>
        );
        const props = {
          className: `grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2 px-3 py-2.5 transition-colors hover:bg-bb-hover ${active?.includes(s.id) ? "bg-accent-bg" : ""}`,
          onMouseEnter: () => onInspect([s.id]), onMouseLeave: () => onInspect(null),
        };
        return (
          <li key={s.id}>
            {s.filing_url
              ? <a {...props} href={s.filing_url} target="_blank" rel="noopener noreferrer" onFocus={() => onInspect([s.id])} onBlur={() => onInspect(null)}>{body}</a>
              : <div {...props}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function FigureCheck({ check }) {
  const missing = check?.unsupported_figures?.length || 0;
  if (!check?.figures_checked) return null;
  if (missing) return <span className="text-accent-bright">{missing} of {check.figures_checked} figures not matched</span>;
  return (
    <span title="Each figure matches a number the agent retrieved or calculated. This does not check the reasoning.">
      <span className="text-up">&#10003;</span> {check.figures_checked} {check.figures_checked === 1 ? "figure" : "figures"} matched to filing data
    </span>
  );
}

function CostSummary({ cost }) {
  const calls = cost.phases.filter((p) => p.phase === "agent").length;
  return (
    <span title={`${cost.total_tokens.toLocaleString()} tokens over ${calls} model ${calls === 1 ? "call" : "calls"}`}>
      {formatCost(cost.total_cost)}
    </span>
  );
}

/* ---------- One question and its answer ---------- */

function Turn({ turn, highlight, onToggleHighlight, onRetry }) {
  const { question, status, steps, draft, revising, result, error } = turn;
  const [active, setActive] = useState(null); // source ids being inspected
  const running = status === "running";
  const answer = result?.answer || draft;
  const lookups = steps.filter((s) => s.type !== "note");
  const untraced = result?.verification?.unsupported_figures || [];
  const sources = result?.sources || [];

  return (
    <article className="scroll-mt-6 border-t border-bb-border pt-6 first:border-0 first:pt-0">
      <h2 className="mb-4 whitespace-pre-wrap break-words text-xl font-semibold leading-snug text-bb-gray-100">{question}</h2>

      {running && (
        <div className="mb-4 space-y-2" aria-live="polite">
          <AgentTrace steps={steps} running />
          {!draft && (
            <p className="text-sm text-accent">
              {revising ? "Correcting the draft..." : !steps.length ? "Planning..."
                : lookups.some((s) => s.ok === undefined) ? "Looking things up..." : "Reading results..."}
            </p>
          )}
        </div>
      )}

      {answer && (
        <div className={sources.length ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_250px]" : ""}>
          <div className="min-w-0">
            <Answer markdown={answer} sources={sources} active={active} onInspect={setActive} highlight={highlight} />
            {untraced.length > 0 && (
              <p className="mt-4 border-l-2 border-accent bg-accent-bg px-3 py-2 text-sm text-accent-bright">
                Check before relying on: {untraced.join(", ")}. These could not be matched to filing data.
              </p>
            )}
            {result && (
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-bb-gray-300">
                <FigureCheck check={result.verification} />
                <span>{result.cache_hit ? "Cached" : `${result.response_time.toFixed(1)}s`}</span>
                {result.cost && !result.cache_hit && <CostSummary cost={result.cost} />}
              </div>
            )}
          </div>
          {sources.length > 0 && (
            <aside className="self-start border border-bb-border bg-bb-panel lg:sticky lg:top-0">
              <div className="border-b border-bb-border px-3 py-2.5">
                <h3 className="text-sm font-semibold text-bb-gray-100">Sources</h3>
                <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-xs text-bb-gray-300">
                  <input type="checkbox" checked={highlight} onChange={onToggleHighlight} className="accent-[#f2a93b]" />
                  <span>Highlight <mark className="claim">cited text</mark></span>
                </label>
              </div>
              <SourceList sources={sources} active={active} onInspect={setActive} />
            </aside>
          )}
        </div>
      )}

      {!running && lookups.length > 0 && (
        <details className="mt-4 text-[13px]">
          <summary className="cursor-pointer text-bb-gray-300 hover:text-bb-gray-100">
            {lookups.length} research {lookups.length === 1 ? "step" : "steps"}{result?.verification?.revised && ", 1 correction"}
          </summary>
          <div className="mt-2"><AgentTrace steps={steps} /></div>
        </details>
      )}

      {status === "stopped" && <p className="mt-3 text-sm text-bb-gray-300">Stopped.</p>}
      {error && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 border-l-2 border-bb_red bg-bb_red-bg px-4 py-3 text-sm text-bb_red">
          <span>{error}</span>
          {onRetry && <button onClick={onRetry} className="flex-shrink-0 border border-bb_red/50 px-2.5 py-1 font-medium hover:bg-bb_red/10">Retry</button>}
        </div>
      )}
    </article>
  );
}

/* Apply one server event to a turn. */
function reduceTurn(turn, event, data) {
  switch (event) {
    case "tool_start":
      return { ...turn, steps: [...turn.steps, data] };
    case "tool_end":
      return turn.steps.some((s) => s.id === data.id)
        ? { ...turn, steps: turn.steps.map((s) => (s.id === data.id ? data : s)) }
        : { ...turn, steps: [...turn.steps, data] };
    case "answer_delta":
      return { ...turn, draft: turn.draft + data.text };
    case "note": // the streamed text was commentary before more tool calls
      return { ...turn, draft: "", steps: [...turn.steps, { type: "note", id: `note-${turn.steps.length}`, text: data.text }] };
    case "revising":
      return { ...turn, draft: "", revising: true };
    case "result":
      return { ...turn, status: "done", draft: "", result: data };
    case "error":
      return { ...turn, status: "error", draft: "", error: data.error || "Something went wrong." };
    default:
      return turn;
  }
}

/* Read a server-sent event stream, calling onEvent(name, data) for each event. */
async function readEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const name = part.match(/^event:\s*(.+)/m);
      const data = part.match(/^data:\s*(.+)/m);
      if (name && data) onEvent(name[1].trim(), JSON.parse(data[1]));
    }
  }
}

/* ---------- App ---------- */

export default function App() {
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState([]);
  const [companies, setCompanies] = useState(undefined); // undefined while loading, null if unavailable
  const [quota, setQuota] = useState(null);
  const [showAbout, setShowAbout] = useState(false);
  const [highlight, setHighlight] = useState(true);
  const abortRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const loading = turns.some((t) => t.status === "running");

  const refreshQuota = useCallback(() => {
    fetch(`${BACKEND_URL}/rate-limit/status`).then((r) => r.json()).then(setQuota).catch(() => {});
  }, []);
  useEffect(refreshQuota, [refreshQuota]);
  useEffect(() => {
    fetch(`${BACKEND_URL}/companies`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then((d) => setCompanies(d.companies))
      .catch(() => setCompanies(null));
  }, []);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Bring each new question into view; leave scrolling alone while it streams.
  const turnCount = turns.length;
  useEffect(() => {
    if (turnCount) listRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [turnCount]);

  const ask = async (text, previous = turns) => {
    const question = text.trim();
    if (!question || abortRef.current) return;
    const id = `${Date.now()}`;
    const update = (fn) => setTurns((all) => all.map((t) => (t.id === id ? fn(t) : t)));
    const controller = new AbortController();
    abortRef.current = controller;
    setInput("");
    setShowAbout(false);
    setTurns([...previous, { id, question, status: "running", steps: [], draft: "" }]);

    try {
      const headers = { "Content-Type": "application/json" };
      if (ADMIN_KEY) headers["x-admin-key"] = ADMIN_KEY;
      const res = await fetch(`${BACKEND_URL}/agent/stream`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          query: question,
          history: previous.filter((t) => t.result).slice(-6)
            .map((t) => ({ question: t.question.slice(0, 2000), answer: t.result.answer.slice(0, 20000) })),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(typeof body.error === "string" ? body.error : `The server responded with an error (${res.status}).`);
      }
      await readEvents(res, (event, data) => update((t) => reduceTurn(t, event, data)));
      update((t) => (t.status === "running"
        ? { ...t, status: "error", draft: "", error: "The connection closed before the answer was finished." } : t));
    } catch (err) {
      const offline = err.message === "Failed to fetch" || err.message === "Load failed";
      update((t) => (controller.signal.aborted
        ? { ...t, status: "stopped", draft: "" }
        : { ...t, status: "error", draft: "", error: offline ? `Cannot reach the server${BACKEND_URL && ` at ${BACKEND_URL}`}. Please try again in a minute.` : err.message }));
    } finally {
      // A new session may already have started another request.
      if (abortRef.current === controller) abortRef.current = null;
      refreshQuota();
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setTurns([]);
    setInput("");
    setShowAbout(false);
  };

  // Put a question in the box without sending it, so browsing companies costs nothing.
  const draftQuestion = (text) => {
    setInput(text);
    setShowAbout(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) ask(q);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!loading) ask(input);
    }
  };

  const composer = (
    <div className="flex border border-bb-border bg-bb-surface focus-within:border-accent">
      <textarea
        ref={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label="Question"
        placeholder={turnCount ? "Ask a follow-up" : "Ask about results, trends, segments or risks"}
        maxLength={1000}
        rows={2}
        className="min-w-0 flex-1 resize-none bg-transparent px-4 py-3 text-[15px] text-bb-gray-100 placeholder-bb-gray-400 outline-none"
      />
      {loading ? (
        <button onClick={() => abortRef.current?.abort()} className="w-20 border-l border-bb-border text-sm font-semibold text-bb-gray-100 hover:bg-bb-hover">Stop</button>
      ) : (
        <button onClick={() => ask(input)} disabled={!input.trim()}
          className="w-20 bg-accent text-sm font-semibold text-bb-black hover:bg-accent-bright disabled:bg-bb-hover disabled:text-bb-gray-400">Ask</button>
      )}
    </div>
  );

  const home = (
    <div className="mx-auto max-w-5xl px-5 py-8 lg:py-12">
      <h1 className="text-2xl font-semibold text-bb-gray-100">Research company filings</h1>
      <p className="mb-5 mt-1.5 text-[15px] text-bb-gray-300">
        Answers come from 10-K and 10-Q reports filed with the SEC, with cited text <mark className="claim">highlighted like this</mark>.
      </p>
      {composer}
      <ul className="mb-9 mt-3 flex flex-wrap gap-2">
        {EXAMPLE_QUERIES.map((q) => (
          <li key={q}>
            <button onClick={() => ask(q)} className="border border-bb-border px-2.5 py-1.5 text-left text-[13px] text-bb-gray-200 hover:border-accent hover:text-bb-gray-100">{q}</button>
          </li>
        ))}
      </ul>
      <h2 className="mb-2.5 text-base font-semibold text-bb-gray-100">Latest annual results</h2>
      {companies === null
        ? <p className="text-sm text-bb-gray-300">Company figures are unavailable right now. You can still ask a question.</p>
        : <CompanyTable companies={companies} onPick={draftQuestion} />}
      <p className="mt-2.5 text-xs text-bb-gray-400">Changes are against the prior fiscal year. Fiscal years end in different months.</p>
    </div>
  );

  const inChat = turnCount > 0 && !showAbout;
  const navButton = "px-2.5 py-1 text-[13px] text-bb-gray-200 hover:bg-bb-hover hover:text-bb-gray-100";
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bb-black font-sans text-bb-gray-200">
      <header className="flex h-12 flex-shrink-0 items-center justify-between border-b border-bb-border bg-bb-panel px-4 sm:px-5">
        <button onClick={() => (loading ? setShowAbout(false) : reset())} className="text-[15px] font-semibold text-bb-gray-100">
          <span className="mr-2.5 inline-block h-3 w-3 bg-accent align-[-1px]" aria-hidden="true" />SEC Filing Intelligence
        </button>
        <div className="flex items-center gap-1">
          {quota?.remaining != null && !ADMIN_KEY && (
            <span className="mr-3 hidden text-[13px] tabular-nums text-bb-gray-300 sm:inline">{quota.remaining} of {quota.limit} questions left today</span>
          )}
          <button onClick={() => setShowAbout((v) => !v)} className={navButton}>{showAbout ? "Back" : "How it works"}</button>
          {turnCount > 0 && <button onClick={reset} className={`${navButton} border border-bb-border`}>New</button>}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {inChat && companies && <CompanyRail companies={companies} onPick={draftQuestion} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <main key={showAbout ? "about" : inChat ? "chat" : "home"} className="min-h-0 flex-1 overflow-y-auto">
            {showAbout ? <About /> : !inChat ? home : (
              // The last follow-up fills the screen, so it can scroll to the top before its answer arrives.
              <div ref={listRef} className={`mx-auto max-w-5xl space-y-10 px-5 py-6 ${turnCount > 1 ? "[&>:last-child]:min-h-[calc(100vh-200px)]" : ""}`}>
                {turns.map((t, i) => (
                  <Turn key={t.id} turn={t} highlight={highlight} onToggleHighlight={() => setHighlight((v) => !v)}
                    onRetry={i === turnCount - 1 && !loading ? () => ask(t.question, turns.slice(0, -1)) : undefined} />
                ))}
              </div>
            )}
          </main>
          {inChat && (
            <div className="flex-shrink-0 border-t border-bb-border bg-bb-panel">
              <div className="mx-auto max-w-5xl px-5 py-3">{composer}</div>
            </div>
          )}
        </div>
      </div>

      <footer className="flex flex-shrink-0 justify-between gap-4 border-t border-bb-border bg-bb-panel px-4 py-1.5 text-xs text-bb-gray-300 sm:px-5">
        <span>Not investment advice. Check the filing before relying on a figure.</span>
        <a href="https://github.com/bhattaraisubal/sec-intelligence-system" target="_blank" rel="noopener noreferrer" className="flex-shrink-0 hover:text-bb-gray-100">Subal Bhattarai</a>
      </footer>
    </div>
  );
}
