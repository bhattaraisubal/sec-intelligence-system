import { useState, useEffect, useCallback, useRef } from "react";
import "./index.css";

/* ------------------------------------------------------------------ */
/*  Typing animation hook                                              */
/* ------------------------------------------------------------------ */
function useTypewriter(text, speed = 80) {
  const [displayed, setDisplayed] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    setDisplayed("");
    setDone(false);
    let i = 0;
    const timer = setInterval(() => {
      i++;
      setDisplayed(text.slice(0, i));
      if (i >= text.length) { clearInterval(timer); setDone(true); }
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed]);
  return { displayed, done };
}

const BACKEND_URL =
  process.env.REACT_APP_BACKEND_URL || "http://localhost:8000";

// Admin key from URL param (?admin_key=...) — bypasses rate limits
const _urlParams = new URLSearchParams(window.location.search);
const ADMIN_KEY = _urlParams.get("admin_key") || "";
const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "BRK-B", "LLY", "AVGO", "JPM"];

const EXAMPLE_QUERIES = [
  "Why did NVIDIA's revenue grow so much in fiscal 2025?",
  "Compare operating margins for Apple, Microsoft and Alphabet since 2022",
  "What drove Broadcom's drop in net income in fiscal 2024?",
  "Which of Meta's risk factors involve regulation, and what do they cost?",
  "Show JPMorgan's balance sheet for 2023",
];

/* ------------------------------------------------------------------ */
/*  XBRL concept → human-friendly label map                            */
/* ------------------------------------------------------------------ */
const XBRL_LABELS = {
  // Revenue
  "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax": "Revenue",
  "us-gaap:Revenues": "Revenue",
  "us-gaap:SalesRevenueNet": "Net Sales",
  "us-gaap:SalesRevenueGoodsNet": "Net Sales (Goods)",
  // Cost of Revenue
  "us-gaap:CostOfRevenue": "Cost of Revenue",
  "us-gaap:CostOfGoodsAndServicesSold": "COGS",
  "us-gaap:CostOfGoodsSold": "COGS",
  // Gross Profit
  "us-gaap:GrossProfit": "Gross Profit",
  // Operating Expenses
  "us-gaap:OperatingExpenses": "Operating Expenses",
  "us-gaap:ResearchAndDevelopmentExpense": "R&D Expense",
  "us-gaap:SellingGeneralAndAdministrativeExpense": "SG&A Expense",
  "us-gaap:GeneralAndAdministrativeExpense": "G&A Expense",
  // Operating Income
  "us-gaap:OperatingIncomeLoss": "Operating Income",
  // Net Income
  "us-gaap:NetIncomeLoss": "Net Income",
  "us-gaap:ProfitLoss": "Net Income",
  // Pre-tax Income
  "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest": "Pre-Tax Income",
  "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments": "Pre-Tax Income",
  // Tax
  "us-gaap:IncomeTaxExpenseBenefit": "Income Tax Expense",
  // EPS
  "us-gaap:EarningsPerShareDiluted": "EPS (Diluted)",
  "us-gaap:EarningsPerShareBasic": "EPS (Basic)",
  // Assets
  "us-gaap:Assets": "Total Assets",
  "us-gaap:AssetsCurrent": "Current Assets",
  "us-gaap:AssetsNoncurrent": "Non-Current Assets",
  "us-gaap:CashAndCashEquivalentsAtCarryingValue": "Cash & Equivalents",
  "us-gaap:MarketableSecuritiesCurrent": "Marketable Securities",
  "us-gaap:AvailableForSaleSecuritiesDebtSecuritiesCurrent": "Marketable Securities",
  "us-gaap:ShortTermInvestments": "Short-Term Investments",
  "us-gaap:AccountsReceivableNetCurrent": "Accounts Receivable",
  "us-gaap:InventoryNet": "Inventory",
  "us-gaap:Goodwill": "Goodwill",
  "us-gaap:IntangibleAssetsNetExcludingGoodwill": "Intangible Assets",
  "us-gaap:PropertyPlantAndEquipmentNet": "PP&E",
  // Liabilities
  "us-gaap:Liabilities": "Total Liabilities",
  "us-gaap:LiabilitiesCurrent": "Current Liabilities",
  "us-gaap:LiabilitiesNoncurrent": "Non-Current Liabilities",
  "us-gaap:LongTermDebt": "Long-Term Debt",
  "us-gaap:LongTermDebtNoncurrent": "Long-Term Debt",
  "us-gaap:ShortTermBorrowings": "Short-Term Debt",
  "us-gaap:DebtCurrent": "Current Debt",
  "us-gaap:AccountsPayableCurrent": "Accounts Payable",
  "us-gaap:ContractWithCustomerLiabilityCurrent": "Deferred Revenue",
  "us-gaap:DeferredRevenueCurrent": "Deferred Revenue",
  "us-gaap:CommercialPaper": "Commercial Paper",
  // Equity
  "us-gaap:StockholdersEquity": "Stockholders' Equity",
  "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest": "Total Equity",
  "us-gaap:RetainedEarningsAccumulatedDeficit": "Retained Earnings",
  "us-gaap:CommonStockValue": "Common Stock",
  "us-gaap:TreasuryStockValue": "Treasury Stock",
  // Shares
  "us-gaap:CommonStockSharesOutstanding": "Shares Outstanding",
  "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding": "Diluted Shares",
  "us-gaap:WeightedAverageNumberOfShareOutstandingBasicAndDiluted": "Shares Outstanding",
  "us-gaap:WeightedAverageNumberOfSharesOutstandingBasic": "Basic Shares",
  // Cash Flow
  "us-gaap:NetCashProvidedByUsedInOperatingActivities": "Operating Cash Flow",
  "us-gaap:NetCashProvidedByUsedInOperatingActivitiesContinuingOperations": "Operating Cash Flow",
  "us-gaap:NetCashProvidedByUsedInInvestingActivities": "Investing Cash Flow",
  "us-gaap:NetCashProvidedByUsedInInvestingActivitiesContinuingOperations": "Investing Cash Flow",
  "us-gaap:NetCashProvidedByUsedInFinancingActivities": "Financing Cash Flow",
  "us-gaap:NetCashProvidedByUsedInFinancingActivitiesContinuingOperations": "Financing Cash Flow",
  "us-gaap:PaymentsToAcquirePropertyPlantAndEquipment": "Capital Expenditures",
  "us-gaap:PaymentsToAcquireProductiveAssets": "Capital Expenditures",
  "us-gaap:DepreciationDepletionAndAmortization": "D&A",
  "us-gaap:Depreciation": "Depreciation",
  "us-gaap:DepreciationAmortizationAndAccretionNet": "D&A",
  "us-gaap:PaymentsOfDividends": "Dividends Paid",
  "us-gaap:PaymentsForRepurchaseOfCommonStock": "Stock Repurchases",
  // Interest & Other
  "us-gaap:InterestExpense": "Interest Expense",
  "us-gaap:InvestmentIncomeInterest": "Interest Income",
  "us-gaap:InterestIncomeExpenseNet": "Net Interest Income",
  "us-gaap:OtherNonoperatingIncomeExpense": "Other Income",
  "us-gaap:NonoperatingIncomeExpense": "Non-Operating Income",
};

/** Convert raw XBRL concept tag to human-friendly label */
function xbrlLabel(concept) {
  if (!concept) return concept;
  if (XBRL_LABELS[concept]) return XBRL_LABELS[concept];
  // Fallback: strip namespace and convert CamelCase to words
  const local = concept.includes(":") ? concept.split(":")[1] : concept;
  return local.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/* ------------------------------------------------------------------ */
/*  Inline markdown parser                                             */
/* ------------------------------------------------------------------ */
function findSourceUrl(sourceText, sources) {
  if (!sources || sources.length === 0) return null;

  // Handle XBRL format: "us-gaap:NetIncomeLoss | AAPL, FY 2023"
  const xbrlMatch = sourceText.match(/^(.+?)\s*\|\s*(\w+),\s*FY\s*(\d{4})/);
  if (xbrlMatch) {
    const concept = xbrlMatch[1].trim().toLowerCase();
    const ticker = xbrlMatch[2].toLowerCase();
    const year = xbrlMatch[3];
    for (const src of sources) {
      const filing = (src.filing || "").toLowerCase();
      if (filing.includes(ticker) && filing.includes(`fy ${year}`) && filing.includes(concept) && src.filing_url) {
        return src.filing_url;
      }
    }
  }

  // Fallback: fuzzy word-overlap matching
  const lower = sourceText.toLowerCase();
  for (const src of sources) {
    const filing = (src.filing || "").toLowerCase();
    if (!filing) continue;
    const words = lower.split(/\s+/).filter((w) => w.length > 2);
    const matchCount = words.filter((w) => filing.includes(w)).length;
    if (matchCount >= Math.max(1, words.length * 0.5) && src.filing_url) {
      return src.filing_url;
    }
  }
  return null;
}

const UP_ARROW = (
  <svg className="inline h-3.5 w-3.5 -mt-0.5" viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M10 17a.75.75 0 01-.75-.75V5.612L5.29 9.77a.75.75 0 01-1.08-1.04l5.25-5.5a.75.75 0 011.08 0l5.25 5.5a.75.75 0 11-1.08 1.04l-3.96-4.158V16.25A.75.75 0 0110 17z" clipRule="evenodd" />
  </svg>
);
const DOWN_ARROW = (
  <svg className="inline h-3.5 w-3.5 -mt-0.5" viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M10 3a.75.75 0 01.75.75v10.638l3.96-4.158a.75.75 0 111.08 1.04l-5.25 5.5a.75.75 0 01-1.08 0l-5.25-5.5a.75.75 0 111.08-1.04l3.96 4.158V3.75A.75.75 0 0110 3z" clipRule="evenodd" />
  </svg>
);

// Patterns that indicate an increase (green arrow up)
const INCREASE_RE = /\(Increase\b[^)]*\)|↑|\bgrew\b|\bgrowth\b|\bincreas(?:e|ed|ing)\b|\brose\b|\bup\b(?:\s+by\b)/i;
// Patterns that indicate a decrease (red arrow down)
const DECREASE_RE = /\(Decrease\b[^)]*\)|↓|\bdeclin(?:e|ed|ing)\b|\bdecreas(?:e|ed|ing)\b|\bdrop(?:ped)?\b|\bfell\b|\bdown\b(?:\s+by\b)/i;
// Signed percentage or dollar: +6.9%, -2.8%, +$13.64, -$11.04
// Also match unicode arrow patterns: (↑ 26.5%), (↓ 1.1%)
// Match: ↓ -$75.14 billion | ↑ +6.9% | ↓ 1.1% | +6.9% | -2.8% | -$75.14 billion
const SIGNED_CHANGE_RE = /([\u2191\u2193])\s*([+-]?\$?[\d,.]+(?:\s*(?:billion|million|thousand))?\s*(?:USD\s*)?(?:%)?)|([+-])(\$?[\d,.]+(?:\s*(?:billion|million|thousand))?\s*(?:USD\s*)?(?:%)?)/ ;

// First signed change in the text, ignoring hyphens inside ranges and names ("2022-2024", "COVID-19").
function findSignedChange(text) {
  const re = new RegExp(SIGNED_CHANGE_RE.source, "g");
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1] || m.index === 0 || !/[\w)\]]/.test(text[m.index - 1])) return m;
  }
  return null;
}

function Citation({ id, sources }) {
  const src = (sources || []).find((s) => s.id === id);
  const cls = "mx-0.5 inline-flex items-center justify-center rounded bg-bb_blue-bg px-1 text-[10px] font-mono leading-4 text-bb_blue-bright border border-bb_blue/20 align-text-top";
  if (!src?.filing_url) return <span className={cls} title={src?.filing}>{id}</span>;
  return (
    <a href={src.filing_url} target="_blank" rel="noopener noreferrer" title={src.filing}
      className={`${cls} no-underline hover:border-bb_blue/60`}>{id}</a>
  );
}

function renderInline(text, sources) {
  if (!text) return null;
  const parts = [];
  let remaining = text;
  let key = 0;

  while (remaining.length > 0) {
    const boldMatch = remaining.match(/\*\*(.+?)\*\*/);
    const sourceMatch = remaining.match(/\[(?:Source|XBRL):\s*([^\]]+)\]/);
    const citeMatch = remaining.match(/\[(\d+(?:\s*,\s*\d+)*)\]/);
    const changeMatch = findSignedChange(remaining);
    const italicMatch = remaining.match(/(?:^|[\s(])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\*)/);
    const inlineMathMatch = remaining.match(/\\\((.+?)\\\)/);

    const matches = [
      boldMatch && { type: "bold", match: boldMatch },
      italicMatch && { type: "italic", match: italicMatch },
      sourceMatch && { type: "source", match: sourceMatch },
      citeMatch && { type: "cite", match: citeMatch },
      changeMatch && { type: "change", match: changeMatch },
      inlineMathMatch && { type: "inlineMath", match: inlineMathMatch },
    ].filter(Boolean);

    if (matches.length === 0) {
      // No special tokens left — check for word-based increase/decrease in plain text
      parts.push(<span key={key++}>{remaining}</span>);
      break;
    }

    matches.sort((a, b) => a.match.index - b.match.index);
    const earliest = matches[0];
    const m = earliest.match;

    if (m.index > 0) {
      parts.push(<span key={key++}>{remaining.slice(0, m.index)}</span>);
    }

    if (earliest.type === "bold") {
      // Check if bold content is a signed change value like **+6.9%**, **-2.8%**, **↑ 26.5%**, **↓ -$75.14 billion**
      const innerArrow = m[1].match(/^([\u2191\u2193])\s*(.+)$/);
      const innerChange = m[1].match(/^([+-])(.+)$/);
      if (innerArrow) {
        const isUp = innerArrow[1] === "\u2191";
        parts.push(
          <strong key={key++} className={`font-semibold inline-flex items-center gap-0.5 ${isUp ? "text-accent" : "text-bb_red"}`}>
            {isUp ? UP_ARROW : DOWN_ARROW}{innerArrow[2]}
          </strong>
        );
      } else if (innerChange) {
        const isUp = innerChange[1] === "+";
        parts.push(
          <strong key={key++} className={`font-semibold inline-flex items-center gap-0.5 ${isUp ? "text-accent" : "text-bb_red"}`}>
            {isUp ? UP_ARROW : DOWN_ARROW}{innerChange[2]}
          </strong>
        );
      } else {
        parts.push(
          <strong key={key++} className="font-semibold text-bb-gray-100">{m[1]}</strong>
        );
      }
    } else if (earliest.type === "italic") {
      const lead = m[0].slice(0, m[0].indexOf("*"));
      parts.push(<span key={key++}>{lead}<em>{renderInline(m[1], sources)}</em></span>);
    } else if (earliest.type === "cite") {
      for (const id of m[1].split(",")) {
        parts.push(<Citation key={key++} id={parseInt(id, 10)} sources={sources} />);
      }
    } else if (earliest.type === "change") {
      // m[1]=arrow m[2]=value for ↑/↓ patterns; m[3]=sign m[4]=value for +/- patterns
      const isUp = m[1] === "\u2191" || m[3] === "+";
      const displayText = m[1] ? m[2] : m[0];
      parts.push(
        <span key={key++} className={`inline-flex items-center gap-0.5 font-semibold ${isUp ? "text-accent" : "text-bb_red"}`}>
          {isUp ? UP_ARROW : DOWN_ARROW}{displayText}
        </span>
      );
    } else if (earliest.type === "source") {
      const rawLabel = m[1];
      // Format label for display
      const shortLabel = (() => {
        // New XBRL format: "us-gaap:NetIncomeLoss | AAPL, FY 2023"
        const xbrlMatch = rawLabel.match(/^(.+?)\s*\|\s*(\w+),\s*FY\s*(\d{4}.*)/);
        if (xbrlMatch) {
          const concept = xbrlMatch[1].trim();
          const ticker = xbrlMatch[2];
          const period = xbrlMatch[3].trim();
          const friendly = xbrlLabel(concept);
          return `${friendly} · ${ticker} FY${period}`;
        }
        // Legacy Source format: "10-K XBRL, Ticker: AAPL, Year: 2023, Concept: us-gaap:Foo"
        // Also handles LLM-generated: "XBRL, Ticker: AAPL, Year: 2023, Section: us-gaap:Foo"
        const filing = (rawLabel.match(/\b(10-[KQ]|8-K)\b/i) || [""])[0].toUpperCase();
        const ticker = (rawLabel.match(/Ticker:\s*(\w+)/i) || [undefined, ""])[1];
        const year = (rawLabel.match(/Year:\s*(\d{4})/i) || [undefined, ""])[1];
        const concept = (rawLabel.match(/(?:Concept|Section):\s*([\w\-.:]+)/i) || [undefined, ""])[1];
        const friendly = concept ? xbrlLabel(concept) : "";
        if (friendly && ticker && year) return `${friendly} · ${ticker} FY${year}`;
        if (filing && ticker && year) return `${filing} · ${ticker} FY${year}`;
        if (filing && ticker) return `${filing} · ${ticker}`;
        // Fallback: show full text
        return rawLabel;
      })();
      const url = findSourceUrl(rawLabel, sources);
      if (url) {
        parts.push(
          <a key={key++} href={url} target="_blank" rel="noopener noreferrer"
            title={rawLabel}
            className="ml-1 inline-flex items-center gap-0.5 rounded bg-bb_blue-bg px-1.5 py-0.5 text-xxs font-mono text-bb_blue-bright hover:text-bb_blue border border-bb_blue/20 hover:border-bb_blue/40 transition-colors no-underline">
            <svg className="h-2.5 w-2.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
            {shortLabel}
          </a>
        );
      } else {
        parts.push(
          <span key={key++} title={rawLabel} className="ml-1 inline-flex items-center rounded bg-bb_blue-bg px-1.5 py-0.5 text-xxs font-mono text-bb_blue-bright">
            {shortLabel}
          </span>
        );
      }
    } else if (earliest.type === "inlineMath") {
      parts.push(
        <span key={key++} className="inline rounded bg-bb-surface border border-bb-border px-1.5 py-0.5 font-mono text-xs text-bb-gray-200">
          {latexToReadable(m[1])}
        </span>
      );
    }
    remaining = remaining.slice(m.index + m[0].length);
  }
  return parts;
}

/* Render table cells with change arrows */
function renderTableCell(cell, sources) {
  if (!cell) return null;
  const trimmed = cell.trim();
  // Handle: ↓ -$75.14 billion, ↑ +6.9%, ↓ 1.1%
  const arrowMatch = trimmed.match(/^([\u2191\u2193])\s*(.+)$/);
  if (arrowMatch) {
    const isUp = arrowMatch[1] === "\u2191";
    return (
      <span className={`inline-flex items-center gap-0.5 font-semibold ${isUp ? "text-accent" : "text-bb_red"}`}>
        {isUp ? UP_ARROW : DOWN_ARROW}{arrowMatch[2]}
      </span>
    );
  }
  const signedMatch = trimmed.match(/^([+-])(.+)$/);
  if (signedMatch) {
    const isUp = signedMatch[1] === "+";
    return (
      <span className={`inline-flex items-center gap-0.5 font-semibold ${isUp ? "text-accent" : "text-bb_red"}`}>
        {isUp ? UP_ARROW : DOWN_ARROW}{trimmed}
      </span>
    );
  }
  // Check for negative values like -2.8% or -11.04 billion
  const negMatch = trimmed.match(/^-[\d,.]+\s*(?:billion|million|thousand)?\s*(?:USD\s*)?%?$/i);
  if (negMatch) {
    return (
      <span className="inline-flex items-center gap-0.5 font-semibold text-bb_red">
        {DOWN_ARROW}{trimmed}
      </span>
    );
  }
  return renderInline(cell, sources);
}

/* ------------------------------------------------------------------ */
/*  LaTeX math to readable text (fallback for inline)                  */
/* ------------------------------------------------------------------ */
function latexToReadable(tex) {
  let s = tex;
  s = s.replace(/\\text\{([^}]*)\}/g, "$1");
  s = s.replace(/\\frac\{([^}]*)}\{([^}]*)}/g, "$1 / $2");
  s = s.replace(/\\left\s*\(/g, "(").replace(/\\right\s*\)/g, ")");
  s = s.replace(/\^\{\\frac\{([^}]*)}\{([^}]*)}\}/g, "^($1/$2)");
  s = s.replace(/\^\{([^}]*)}/g, "^($1)");
  s = s.replace(/\\approx/g, " ≈ ");
  s = s.replace(/\\times/g, " × ");
  s = s.replace(/\\cdot/g, "·");
  s = s.replace(/\\%/g, "%");
  s = s.replace(/\\[a-zA-Z]+/g, "");
  s = s.replace(/[{}]/g, "").replace(/\s{2,}/g, " ").trim();
  return s;
}

/* ------------------------------------------------------------------ */
/*  LaTeX math to React elements (rich rendering for display blocks)   */
/* ------------------------------------------------------------------ */
function renderMath(tex) {
  let s = tex;
  // Normalize: strip \text{}, \left, \right
  s = s.replace(/\\text\{([^}]*)\}/g, "$1");
  s = s.replace(/\\left\s*/g, "").replace(/\\right\s*/g, "");
  s = s.replace(/\\%/g, "%");
  s = s.replace(/\\approx/g, "≈");
  s = s.replace(/\\times/g, "×");
  s = s.replace(/\\cdot/g, "·");
  // Remove remaining backslash commands (but not braces yet)
  s = s.replace(/\\[a-zA-Z]+/g, "");

  let remaining = s;

  while (remaining.length > 0) {
    // Match \frac{...}{...} pattern (already stripped \frac, look for consecutive {a}{b})
    // Since we stripped \frac, look for the pattern in pre-processed form
    // Actually let's re-approach: process from the original tex
    break;
  }

  // Simpler approach: process the full string with regex replacements to build JSX
  // Split on key math constructs and rebuild
  const parts = [];
  let rest = tex;
  let k = 0;

  // Pre-clean
  rest = rest.replace(/\\text\{([^}]*)\}/g, "$1");
  rest = rest.replace(/\\left\s*/g, "").replace(/\\right\s*/g, "");
  rest = rest.replace(/\\%/g, "%");

  while (rest.length > 0) {
    // Look for \frac{...}{...} possibly followed by ^{...}
    const fracExp = rest.match(/\\frac\{([^}]*)}\{([^}]*)}(\s*\^\{([^}]*)})?\s*/);
    // Look for standalone ^{...}
    const supMatch = !fracExp ? rest.match(/\^\{([^}]*)}/) : null;
    // Look for ≈ or \approx
    const approxMatch = !fracExp && !supMatch ? rest.match(/\\approx/) : null;

    const candidates = [
      fracExp && { type: "frac", match: fracExp },
      supMatch && { type: "sup", match: supMatch },
      approxMatch && { type: "approx", match: approxMatch },
    ].filter(Boolean);

    if (candidates.length === 0) {
      // Clean remaining
      let clean = rest.replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").replace(/\s{2,}/g, " ").trim();
      if (clean) parts.push(<span key={k++}>{clean}</span>);
      break;
    }

    candidates.sort((a, b) => a.match.index - b.match.index);
    const first = candidates[0];
    const fm = first.match;

    // Text before match
    if (fm.index > 0) {
      let before = rest.slice(0, fm.index).replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").replace(/\s{2,}/g, " ");
      if (before.trim()) parts.push(<span key={k++}>{before}</span>);
    }

    if (first.type === "frac") {
      const numer = fm[1].replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim();
      const denom = fm[2].replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim();
      const exponent = fm[4] ? fm[4].replace(/\\frac\{([^}]*)}\{([^}]*)}/g, "$1/$2").replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim() : null;

      parts.push(
        <span key={k++} className="inline-flex items-center">
          <span className="inline-flex flex-col items-center mx-0.5 relative" style={{ verticalAlign: "middle" }}>
            <span className="text-xs leading-tight px-1">{numer}</span>
            <span className="w-full border-t border-bb-gray-400" />
            <span className="text-xs leading-tight px-1">{denom}</span>
          </span>
          {exponent && (
            <sup className="text-xxs text-amber -ml-0.5 -translate-y-3 inline-block">{exponent}</sup>
          )}
        </span>
      );
    } else if (first.type === "sup") {
      const exp = fm[1].replace(/\\frac\{([^}]*)}\{([^}]*)}/g, "$1/$2").replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim();
      parts.push(<sup key={k++} className="text-xxs text-amber">{exp}</sup>);
    } else if (first.type === "approx") {
      parts.push(<span key={k++}> ≈ </span>);
    }

    rest = rest.slice(fm.index + fm[0].length);
  }

  return parts.length > 0 ? parts : latexToReadable(tex);
}

/* ------------------------------------------------------------------ */
/*  Answer block with markdown parsing                                 */
/* ------------------------------------------------------------------ */
function AnswerBlock({ answer, sources }) {
  if (!answer) return null;
  const lines = answer.split("\n");
  const isSeparator = (line) => /^\|[\s-:|]+\|$/.test(line.trim());

  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^-{3,}$/.test(line.trim())) {
      blocks.push({ type: "hr", key: i });
      i++;
      continue;
    }

    if (line.trimStart().startsWith("|")) {
      const tableLines = [];
      while (i < lines.length && lines[i].trimStart().startsWith("|")) {
        if (!isSeparator(lines[i])) tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length > 0) {
        const parseCells = (l) => l.split("|").slice(1, -1).map((c) => c.trim());
        blocks.push({
          type: "table", key: blocks.length,
          header: parseCells(tableLines[0]),
          rows: tableLines.slice(1).map(parseCells),
        });
      }
      continue;
    }

    if (line.startsWith("#### ")) { blocks.push({ type: "h4", key: i, text: line.slice(5) }); i++; continue; }
    if (line.startsWith("### ")) { blocks.push({ type: "h3", key: i, text: line.slice(4) }); i++; continue; }
    if (line.startsWith("## ")) { blocks.push({ type: "h2", key: i, text: line.slice(3) }); i++; continue; }
    if (line.startsWith("# ")) { blocks.push({ type: "h1", key: i, text: line.slice(2) }); i++; continue; }
    if (line.trimStart().startsWith("- ")) {
      const indent = line.length - line.trimStart().length;
      const depth = Math.floor(indent / 2);
      blocks.push({ type: "bullet", key: i, text: line.replace(/^\s*-\s/, ""), depth });
      i++; continue;
    }
    if (/^\d+\.\s/.test(line.trimStart())) {
      const indent = line.length - line.trimStart().length;
      const depth = Math.floor(indent / 2);
      blocks.push({ type: "bullet", key: i, text: line.replace(/^\s*\d+\.\s/, ""), depth });
      i++; continue;
    }
    if (line.trim() === "") { blocks.push({ type: "space", key: i }); i++; continue; }

    // LaTeX display math block: \[ ... \] (may span multiple lines)
    if (line.trim().startsWith("\\[")) {
      let mathLines = [line];
      while (i + 1 < lines.length && !mathLines.join("\n").includes("\\]")) {
        i++;
        mathLines.push(lines[i]);
      }
      blocks.push({ type: "math", key: i, text: mathLines.join(" ").replace(/\\\[|\\\]/g, "").trim() });
      i++;
      continue;
    }

    blocks.push({ type: "p", key: i, text: line });
    i++;
  }

  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-bb-gray-200 font-sans">
      {blocks.map((block) => {
        switch (block.type) {
          case "hr": return <hr key={block.key} className="my-3 border-bb-border" />;
          case "h1": return <h2 key={block.key} className="mt-4 mb-2 text-base font-bold text-amber-bright font-mono">{renderInline(block.text, sources)}</h2>;
          case "h2": return <h3 key={block.key} className="mt-3 mb-1 text-sm font-semibold text-amber font-mono">{renderInline(block.text, sources)}</h3>;
          case "h3": return <h4 key={block.key} className="mt-2 mb-1 text-sm font-medium text-amber-dim font-mono">{renderInline(block.text, sources)}</h4>;
          case "h4": return <h5 key={block.key} className="mt-2 mb-1 text-sm font-normal text-bb-gray-200 font-mono">{renderInline(block.text, sources)}</h5>;
          case "bullet": {
            const isUp = INCREASE_RE.test(block.text) && !DECREASE_RE.test(block.text);
            const isDown = DECREASE_RE.test(block.text) && !INCREASE_RE.test(block.text);
            const depth = block.depth || 0;
            const dotColor = isUp ? "bg-accent" : isDown ? "bg-bb_red" : "bg-accent";
            const dotSize = depth === 0 ? "h-1 w-1 rounded-full" : "h-1 w-1 rounded-sm";
            const textOpacity = depth === 0 ? "" : "opacity-85";
            return (
              <div key={block.key} className="flex gap-2" style={{ paddingLeft: `${8 + depth * 16}px` }}>
                <span className={`mt-2 flex-shrink-0 ${dotSize} ${dotColor}`} />
                <span className={textOpacity}>{renderInline(block.text, sources)}</span>
              </div>
            );
          }
          case "table": {
            // Detect which columns are "change" columns for arrow rendering
            const changeColIdx = new Set();
            block.header.forEach((h, idx) => {
              const lc = h.toLowerCase().trim();
              if (lc.includes("change") || lc.includes("growth") || lc.includes("delta") || lc.includes("difference")) changeColIdx.add(idx);
            });
            return (
              <div key={block.key} className="my-3 overflow-x-auto rounded border border-bb-border">
                <table className="w-full text-left text-sm font-mono">
                  <thead>
                    <tr className="border-b border-bb-border bg-bb-surface">
                      {block.header.map((cell, j) => (
                        <th key={j} className="px-3 py-2 text-xxs font-semibold uppercase tracking-wider text-amber">{renderInline(cell, sources)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri} className="border-b border-bb-border/50 bb-row-hover">
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-1.5 text-bb-gray-200">
                            {changeColIdx.has(ci) ? renderTableCell(cell, sources) : renderInline(cell, sources)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          case "math":
            return (
              <div key={block.key} className="my-2 rounded bg-bb-surface border border-bb-border px-4 py-3 font-mono text-sm text-bb-gray-200 overflow-x-auto flex items-center flex-wrap gap-1">
                {renderMath(block.text)}
              </div>
            );
          case "space": return <div key={block.key} className="h-1" />;
          case "p": default: return <p key={block.key}>{renderInline(block.text, sources)}</p>;
        }
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Cost Breakdown — "Trade Ticket" style execution cost panel          */
/* ------------------------------------------------------------------ */
const PHASE_COLORS = {
  classify:  { bar: "bg-bb_blue", dot: "bg-bb_blue-bright", label: "Classify" },
  decompose: { bar: "bg-violet-500", dot: "bg-violet-400", label: "Decompose" },
  agent:     { bar: "bg-bb_blue", dot: "bg-bb_blue-bright", label: "Agent" },
  embed:     { bar: "bg-cyan-500", dot: "bg-cyan-400", label: "Embed" },
  generate:  { bar: "bg-amber", dot: "bg-amber", label: "Generate" },
  full_query:{ bar: "bg-accent", dot: "bg-accent", label: "Full Query" },
  retrieve:  { bar: "bg-accent", dot: "bg-accent", label: "Retrieve" },
};

function formatCost(cost) {
  if (cost === 0) return "0.00¢";
  if (cost < 0.01) return `${(cost * 100).toFixed(3)}¢`;
  if (cost < 1) return `${(cost * 100).toFixed(2)}¢`;
  return `$${cost.toFixed(2)}`;
}

/* costEquivalent removed — no longer displayed */

function CostBreakdown({ cost }) {
  if (!cost || !cost.phases || cost.phases.length === 0) return null;

  // One bar per kind of work: an agent run makes several model and embedding calls.
  const phases = Object.values(cost.phases.reduce((acc, p) => {
    const prev = acc[p.phase];
    acc[p.phase] = prev ? { ...prev, cost: prev.cost + p.cost, calls: prev.calls + 1 } : { ...p, calls: 1 };
    return acc;
  }, {}));
  const llm = cost.phases.find((p) => p.phase === "agent")?.model;
  const { total_cost, total_tokens, wall_time_ms, efficiency } = cost;
  const grade = efficiency?.grade || "B";
  const allCached = phases.every(p => p.cached);

  // For the stacked pipeline bar
  const costPhases = phases.filter(p => !p.cached && p.cost > 0);
  const totalPhaseCost = costPhases.reduce((s, p) => s + p.cost, 0) || 1;

  const gradeColor = grade === "S" || grade === "A+" || grade === "A"
    ? "text-accent" : grade === "B" ? "text-amber" : "text-bb_red";
  const gradeBg = grade === "S" || grade === "A+" || grade === "A"
    ? "bg-accent-bg border-accent/30" : grade === "B"
    ? "bg-amber-bg border-amber/30" : "bg-bb_red-bg border-bb_red/30";

  return (
    <div className="bb-panel-inset rounded bg-bb-panel p-4">
      {/* Header row */}
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-mono font-semibold uppercase tracking-widest text-bb-gray-300">
          Execution Cost
        </span>
        <span className={`rounded px-2 py-0.5 text-xs font-mono font-bold border ${gradeBg} ${gradeColor}`}>
          {grade}
        </span>
      </div>

      {/* Big cost number */}
      <div className="mb-3">
        <span className="text-2xl font-mono font-bold text-white tabular-nums">
          {formatCost(total_cost)}
        </span>
      </div>

      {/* Models used */}
      <div className="flex flex-wrap gap-x-3 gap-y-1 mb-3">
        {[
          ...(llm ? [{ label: "LLM", value: llm }] : []),
          { label: "Embed", value: "text-embedding-3-small" },
          { label: "Reranker", value: "ms-marco-MiniLM-L-6" },
        ].map(m => (
          <span key={m.label} className="text-[10px] font-mono text-bb-gray-400">
            <span className="text-bb-gray-500 uppercase">{m.label}</span>{" "}
            <span className="text-bb-gray-300">{m.value}</span>
          </span>
        ))}
      </div>

      {/* Individual phase bars */}
      {!allCached && costPhases.length > 0 && (
        <div className="mb-3">
          <div className="text-[10px] font-mono text-bb-gray-500 uppercase tracking-widest mb-2">
            Cost Breakdown
          </div>
          <div className="space-y-2">
            {phases.map((p, i) => {
              const phaseStyle = PHASE_COLORS[p.phase] || PHASE_COLORS.generate;
              const pct = !p.cached && totalPhaseCost > 0 ? (p.cost / totalPhaseCost) * 100 : 0;
              return (
                <div key={i}>
                  <div className="flex items-center justify-between mb-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-block h-2 w-2 rounded-full ${p.cached ? "bg-accent" : phaseStyle.dot}`} />
                      <span className="text-xs font-mono text-bb-gray-200 font-medium">
                        {phaseStyle.label}{p.calls > 1 ? ` \u00d7${p.calls}` : ""}
                      </span>
                    </div>
                    {p.cached ? (
                      <span className="text-[10px] font-mono font-bold text-accent tracking-wider">CACHED</span>
                    ) : (
                      <span className="text-xs font-mono tabular-nums">
                        <span className="text-white font-semibold">{formatCost(p.cost)}</span>
                      </span>
                    )}
                  </div>
                  {!p.cached && (
                    <div className="h-1.5 rounded-full overflow-hidden bg-bb-surface">
                      <div
                        className={`${phaseStyle.bar} h-full rounded-full transition-all duration-700 ease-out`}
                        style={{ width: `${Math.max(pct, 3)}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cached state */}
      {allCached && (
        <div className="flex items-center gap-2 mb-3 rounded bg-accent-bg/50 border border-accent/20 px-3 py-2.5">
          <svg className="h-4 w-4 text-accent flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
          </svg>
          <span className="text-xs font-mono text-accent font-medium">
            Instant — served from cache
          </span>
        </div>
      )}

      {/* Stats row */}
      <div className="flex items-center gap-3 text-xs font-mono pt-2 border-t border-bb-border">
        <span className="text-bb-gray-400">
          <span className="text-bb-gray-200 font-semibold tabular-nums">{total_tokens.toLocaleString()}</span> tokens
        </span>
        <span className="text-bb-gray-700">|</span>
        <span className="text-bb-gray-400">
          <span className="text-bb-gray-200 font-semibold tabular-nums">{(wall_time_ms / 1000).toFixed(1)}s</span> wall
        </span>
        {!allCached && total_tokens > 0 && wall_time_ms > 0 && (
          <>
            <span className="text-bb-gray-700">|</span>
            <span className="text-bb-gray-400">
              <span className="text-bb-gray-200 font-semibold tabular-nums">{Math.round(total_tokens / (wall_time_ms / 1000)).toLocaleString()}</span> tok/s
            </span>
          </>
        )}
      </div>
    </div>
  );
}


/* ------------------------------------------------------------------ */
/*  Animated counter component                                         */
/* ------------------------------------------------------------------ */
function AnimatedNumber({ value, duration = 1500 }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    const end = value;
    const startTime = performance.now();
    const tick = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(eased * end));
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [value, duration]);
  return <>{display.toLocaleString()}</>;
}

/* ------------------------------------------------------------------ */
/*  Landing page                                                       */
/* ------------------------------------------------------------------ */
/* Scroll-reveal hook — triggers once when element enters viewport */
function useScrollReveal(threshold = 0.15) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); obs.unobserve(el); } },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return [ref, visible];
}

/* Reusable scroll-reveal wrapper */
function Reveal({ children, delay = 0, className = "" }) {
  const [ref, visible] = useScrollReveal(0.12);
  return (
    <div
      ref={ref}
      className={`transition-all duration-700 ease-out ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function LandingPage() {
  const { displayed, done } = useTypewriter("SEC Filing Research Agent", 65);

  const STATS = [
    { value: 70, suffix: "+", label: "XBRL Metrics" },
    { value: 1, suffix: "M+", label: "Data Points" },
    { value: 10, suffix: "", label: "S&P 500 Companies" },
    { value: 16, suffix: "", label: "Years of Coverage" },
  ];

  const FEATURES = [
    {
      label: "Exact Figures",
      desc: "Reported XBRL figures matched by their actual period dates, so year-to-date and prior-year values are never mixed up. Q4 is derived from annual totals.",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />,
    },
    {
      label: "Trends and Segments",
      desc: "Multi-year and quarterly series with year-over-year change, plus breakdowns by product, business segment and geography.",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />,
    },
    {
      label: "Reads the Filing",
      desc: "Searches the text of a specific 10-K or 10-Q for risks, strategy and management's explanation, then reranks for relevance.",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />,
    },
    {
      label: "Multi-Step Research",
      desc: "Splits a question into steps, runs lookups in parallel, and tries another approach when one comes back empty.",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />,
    },
    {
      label: "Follow-Up Questions",
      desc: "Remembers the conversation, so you can ask \"what drove that?\" or \"how does Apple compare?\"",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />,
    },
    {
      label: "Self-Checking",
      desc: "Figures in the answer are traced back to retrieved data. Anything untraceable is sent back for correction, then flagged if it remains.",
      icon: <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />,
    },
  ];

  return (
    <div className="flex flex-col items-center justify-center py-12 text-center max-w-4xl mx-auto">
      {/* Animated title */}
      <h1 className="font-sans font-bold text-4xl text-bb-gray-100 tracking-tight h-12">
        {displayed}
        {!done && <span className="animate-blink text-accent">|</span>}
      </h1>

      {/* Subtitle */}
      <p className="mt-4 text-base font-sans text-bb-gray-400 leading-relaxed max-w-2xl animate-fade-up" style={{ animationDelay: "2s" }}>
        Ask a question and an agent works through official SEC filings to answer it: pulling
        reported figures, reading management&apos;s explanations, and checking its own numbers.
        Then ask a follow-up.
      </p>

      {/* Coverage pills */}
      <div className="mt-6 flex items-center gap-2 flex-wrap justify-center animate-fade-up" style={{ animationDelay: "2.3s" }}>
        {TICKERS.map((t) => (
          <span key={t} className="rounded-full bg-bb-surface border border-bb-border px-2.5 py-1 text-xs font-mono font-medium text-bb-gray-300">
            {t}
          </span>
        ))}
        <span className="rounded-full bg-bb-surface border border-bb-border px-2.5 py-1 text-xs font-mono text-bb-gray-500">
          2010&ndash;2026
        </span>
      </div>

      {/* Animated stats bar */}
      <div className="mt-8 w-full grid grid-cols-4 gap-3 animate-fade-up" style={{ animationDelay: "2.5s" }}>
        {STATS.map((s) => (
          <div key={s.label} className="rounded-lg border border-bb-border bg-bb-surface px-3 py-4 animate-count-border" style={{ animationDelay: "3s" }}>
            <div className="text-xl font-mono font-bold text-accent text-glow-teal tabular-nums">
              <AnimatedNumber value={s.value} duration={2000} />{s.suffix}
            </div>
            <div className="mt-1 text-sm font-sans text-bb-gray-400">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Feature cards */}
      <div className="mt-8 grid grid-cols-3 gap-3 w-full text-left animate-fade-up" style={{ animationDelay: "3s" }}>
        {FEATURES.map((c, i) => (
          <div
            key={c.label}
            className="group rounded-lg border border-bb-border bg-bb-surface px-4 py-3 transition-all duration-300 hover:border-accent/30 hover:bg-bb-hover"
            style={{ animationDelay: `${3.2 + i * 0.1}s` }}
          >
            <div className="flex items-center gap-2">
              <div className="flex items-center justify-center h-7 w-7 rounded-md bg-accent/10 text-accent">
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  {c.icon}
                </svg>
              </div>
              <span className="text-xs font-sans font-semibold text-bb-gray-200">{c.label}</span>
            </div>
            <p className="mt-2 text-xs font-sans text-bb-gray-400 leading-relaxed">{c.desc}</p>
          </div>
        ))}
      </div>

      {/* Fiscal year note */}
      <div className="mt-8 w-full flex items-center gap-2.5 rounded-lg border border-amber/20 bg-amber-bg/30 px-4 py-3 animate-fade-up" style={{ animationDelay: "3.5s" }}>
        <svg className="h-4 w-4 flex-shrink-0 text-amber" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span className="text-sm font-sans text-amber/80 leading-relaxed">
          All dates reference fiscal years, which may differ from calendar years.
          For example, NVIDIA's FY2023 runs Feb 2022 &ndash; Jan 2023.
        </span>
      </div>

      {/* Developer attribution */}
      <p className="mt-4 text-xs font-sans text-bb-gray-500 animate-fade-up" style={{ animationDelay: "3.8s" }}>
        Developed by Subal Bhattarai
      </p>

      {/* ── Architecture Deep Dive ── */}
      <div className="mt-16 w-full text-left">

        {/* Section divider */}
        <Reveal>
          <div className="flex items-center gap-3 mb-8">
            <div className="h-px flex-1 bg-bb-border" />
            <span className="text-xs font-mono font-semibold uppercase tracking-widest text-bb-gray-400">System Architecture</span>
            <div className="h-px flex-1 bg-bb-border" />
          </div>
        </Reveal>

        {/* Data ingestion pipeline */}
        <Reveal delay={100}>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-3">Data Ingestion Pipeline</h3>
            <p className="text-sm font-mono text-bb-gray-300 leading-relaxed mb-4">
              SEC EDGAR filings are fetched, parsed, and stored across multiple specialized tables.
              A single EDGAR fetch per filing feeds all downstream processors to avoid duplicate requests.
            </p>

            {/* Ingestion flow: Fetch → fan-out → Chunk & Embed */}
            {(() => {
              const StepBox = ({ s, className: cx }) => (
                <div className={`rounded border border-accent/30 bg-bb-panel px-3 py-2 text-center ${cx || ""}`}>
                  <div className={`text-xs font-mono font-bold ${s.color}`}>{s.step}</div>
                  <div className="text-[10px] font-mono text-bb-gray-500 mt-0.5">{s.detail}</div>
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
                      <div className="text-[10px] font-mono text-bb-gray-500 text-center mb-1.5">parallel per filing</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {/* XBRL — goes straight to DB */}
                        <div className="rounded border border-accent/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-[10px] font-mono font-bold text-bb_blue-bright">Parse XBRL</div>
                          <div className="text-[9px] font-mono text-bb-gray-500 mt-0.5">Facts → PostgreSQL</div>
                        </div>
                        {/* Sections — feeds into Chunk & Embed */}
                        <div className="rounded border border-amber/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-[10px] font-mono font-bold text-amber">Extract Sections</div>
                          <div className="text-[9px] font-mono text-bb-gray-500 mt-0.5">Risk Factors, MD&A</div>
                        </div>
                        {/* Statements — goes straight to DB */}
                        <div className="rounded border border-accent/30 bg-bb-panel px-2 py-1.5 text-center">
                          <div className="text-[10px] font-mono font-bold text-bb_blue-bright">Statements</div>
                          <div className="text-[9px] font-mono text-bb-gray-500 mt-0.5">Markdown → PostgreSQL</div>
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
                        <span className="text-[9px] font-mono text-bb-gray-500 -mt-1">only sections</span>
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
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="text-xs font-mono font-semibold text-accent mb-2 uppercase tracking-wider">Structured Data</div>
                <ul className="space-y-1.5">
                  {[
                    "XBRL facts parsed into annual_facts and quarterly_facts tables",
                    "Facts classified by period duration (70\u2013120d quarterly, 330\u2013420d annual)",
                    "Financial statements converted to markdown (Q4 derived automatically)",
                  ].map((text, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-bb_blue-bright/70 flex-shrink-0" />
                      <span className="text-xs font-mono text-bb-gray-400 leading-relaxed">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="text-xs font-mono font-semibold text-amber mb-2 uppercase tracking-wider">Vector Data</div>
                <ul className="space-y-1.5">
                  {[
                    "Section text chunked with sliding window (sentence-boundary snapping)",
                    "Subsection headings prepended to each chunk for context",
                    "Batch embedded via OpenAI text-embedding-3-small (1536 dims)",
                    "Stored in pgvector for cosine similarity search",
                  ].map((text, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber/70 flex-shrink-0" />
                      <span className="text-xs font-mono text-bb-gray-400 leading-relaxed">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Agent loop */}
        <Reveal delay={150}>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-3">How the Agent Works</h3>
            <p className="text-sm font-mono text-bb-gray-300 leading-relaxed mb-4">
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
                  <div className="text-xs font-mono font-bold text-accent">{x.step}</div>
                  <div className="text-[10px] font-mono text-bb-gray-500 mt-0.5">{x.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        {/* Data layer */}
        <Reveal delay={150}>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-4">Data Layer</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded border border-bb-border/50 bg-bb-panel px-4 py-3">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="h-4 w-4 text-bb_blue-bright" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" />
                  </svg>
                  <span className="text-sm font-mono font-semibold text-bb_blue-bright">XBRL Structured Data</span>
                </div>
                <p className="text-sm font-mono text-bb-gray-400 leading-relaxed">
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
                  <span className="text-sm font-mono font-semibold text-amber">Vector Embeddings</span>
                </div>
                <p className="text-sm font-mono text-bb-gray-400 leading-relaxed">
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
                  <span className="text-sm font-mono font-semibold text-accent">Financial Statements</span>
                </div>
                <p className="text-sm font-mono text-bb-gray-400 leading-relaxed">
                  Full income statements, balance sheets, and cash flow statements
                  from SEC EDGAR. Q4 values are auto-calculated by
                  subtracting Q1-Q3 from annual totals when not directly reported.
                </p>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Agent tools */}
        <Reveal delay={150}>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-3">Agent Tools</h3>
            <p className="text-sm font-mono text-bb-gray-300 leading-relaxed mb-4">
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
              ].map((r, i) => (
                <Reveal key={r.route} delay={i * 80}>
                  <div className={`flex gap-4 items-start rounded border ${r.border} bg-bb-panel px-4 py-3`}>
                    <span className={`text-xs font-mono font-bold ${r.color} mt-0.5 w-32 flex-shrink-0`}>{r.label}</span>
                    <span className="text-sm font-mono text-bb-gray-400 leading-relaxed">{r.desc}</span>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </Reveal>

        {/* Quality assurance */}
        <Reveal delay={150}>
          <div className="rounded border border-bb-border bg-bb-surface p-5 mb-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-4">Quality Assurance</h3>
            <p className="text-sm font-mono text-bb-gray-300 leading-relaxed mb-4">
              Automated checks run on every answer. They confirm that figures and citations match
              retrieved data; they do not judge the reasoning, so read the source for important decisions.
            </p>
            <div className="space-y-4">
              <Reveal delay={0}>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-accent" />
                    <span className="text-sm font-mono font-semibold text-bb-gray-200">Figure Tracing</span>
                  </div>
                  <p className="text-sm font-mono text-bb-gray-400 leading-relaxed pl-4">
                    Dollar amounts, percentages and scaled numbers are matched, allowing for rounding,
                    against what the tools returned.
                  </p>
                </div>
              </Reveal>
              <Reveal delay={80}>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-amber" />
                    <span className="text-sm font-mono font-semibold text-bb-gray-200">Self-Correction</span>
                  </div>
                  <p className="text-sm font-mono text-bb-gray-400 leading-relaxed pl-4">
                    An answer with an untraceable figure or missing citation goes back to the agent once.
                    Anything still untraceable is flagged next to the answer.
                  </p>
                </div>
              </Reveal>
              <Reveal delay={160}>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-bb_blue-bright" />
                    <span className="text-sm font-mono font-semibold text-bb-gray-200">Period Matching</span>
                  </div>
                  <p className="text-sm font-mono text-bb-gray-400 leading-relaxed pl-4">
                    Facts are chosen by period dates, which avoids mixing quarters with year-to-date totals
                    and handles fiscal years that end on different dates.
                  </p>
                </div>
              </Reveal>
              <Reveal delay={240}>
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="h-2 w-2 rounded-full bg-bb_red" />
                    <span className="text-sm font-mono font-semibold text-bb-gray-200">Limits</span>
                  </div>
                  <p className="text-sm font-mono text-bb-gray-400 leading-relaxed pl-4">
                    Each question has a cap on steps and time. Questions outside the covered companies and
                    years get a plain explanation instead of a guess.
                  </p>
                </div>
              </Reveal>
            </div>
          </div>
        </Reveal>

        {/* Tech stack */}
        <Reveal delay={150}>
          <div className="rounded border border-bb-border bg-bb-surface p-5">
            <h3 className="text-base font-mono font-semibold text-accent mb-4">Tech Stack</h3>
            <div className="grid grid-cols-3 gap-3">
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
                  <div className="text-xs font-mono text-bb-gray-500">{t.label}</div>
                  <div className="text-sm font-mono font-semibold text-bb-gray-200 mt-0.5">{t.value}</div>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Agent trace: the steps the agent actually took                     */
/* ------------------------------------------------------------------ */
const TOOL_LABELS = {
  get_metrics: "Metrics",
  get_segments: "Segments",
  search_filings: "Filing search",
  get_statement: "Statement",
  calculate: "Calculate",
};

function AgentTrace({ steps, running }) {
  if (steps.length === 0) return null;
  return (
    <ul className="space-y-1.5" aria-label="Agent steps">
      {steps.map((s) => (
        <li key={s.id} className="flex items-start gap-2 text-xs font-mono">
          {s.type === "note" ? (
            <span className="pl-5 text-bb-gray-300 font-sans">{s.text}</span>
          ) : (
            <>
              <span className="w-3 flex-shrink-0 text-center">
                {s.ok === undefined ? (
                  <span className={`inline-block h-2 w-2 rounded-full bg-accent ${running ? "animate-pulse-dot" : "opacity-40"}`} />
                ) : s.ok ? (
                  <span className="text-accent">&#10003;</span>
                ) : (
                  <span className="text-amber">!</span>
                )}
              </span>
              <div className="min-w-0 break-words">
                <span className="text-bb_blue-bright">{TOOL_LABELS[s.tool] || s.tool}</span>{" "}
                <span className="text-bb-gray-200">{s.label}</span>
                {s.summary && s.tool !== "calculate" && (
                  <span className={s.ok ? "text-bb-gray-400" : "text-amber"}> &rarr; {s.summary}</span>
                )}
              </div>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function VerificationBadge({ check }) {
  if (!check) return null;
  const missing = check.unsupported_figures || [];
  if (missing.length > 0) {
    return (
      <span className="rounded-full px-2.5 py-0.5 text-xxs font-mono font-semibold border bg-amber-bg text-amber border-amber/30">
        {missing.length} of {check.figures_checked} figures not traced
      </span>
    );
  }
  if (!check.figures_checked) return null;
  return (
    <span
      title="Each figure matches a number the agent retrieved or calculated. This does not check the reasoning."
      className="rounded-full px-2.5 py-0.5 text-xxs font-mono font-semibold border bg-accent-bg text-accent border-accent/30"
    >
      {check.figures_checked === 1 ? "1 figure" : `${check.figures_checked} figures`} traced to filings
    </span>
  );
}

function SourceList({ sources }) {
  return (
    <ul className="space-y-1">
      {sources.map((s) => {
        const type = s.filing.includes("10-Q") ? "10-Q" : "10-K";
        const period = (s.filing.match(/FY (.+)$/) || [])[1];
        const body = (
          <>
            <span className="text-xxs font-mono text-bb_blue-bright">[{s.id}]</span>
            <span className="text-xxs font-mono font-semibold text-bb-gray-100">{s.ticker}</span>
            <span className={`rounded px-1 text-xxs font-mono border ${FILING_TYPE_COLORS[type]}`}>{type}</span>
            <span className="text-xxs font-mono text-bb-gray-300">FY{period}</span>
          </>
        );
        const cls = "flex items-center gap-1.5 py-1.5 px-2 rounded";
        return (
          <li key={s.id} title={s.reference}>
            {s.filing_url ? (
              <a href={s.filing_url} target="_blank" rel="noopener noreferrer" className={`${cls} no-underline hover:bg-bb-hover transition-colors`}>{body}</a>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const FILING_TYPE_COLORS = {
  "10-K": "bg-bb_blue-bg text-bb_blue-bright border-bb_blue/30",
  "10-Q": "bg-accent-bg text-accent border-accent/30",
};

/* ------------------------------------------------------------------ */
/*  One question and its answer                                        */
/* ------------------------------------------------------------------ */
function Turn({ turn, onRetry }) {
  const { question, status, steps, draft, revising, result, error } = turn;
  const running = status === "running";
  const answer = result?.answer || draft;
  const toolCount = steps.filter((s) => s.type !== "note").length;
  const untraced = result?.verification?.unsupported_figures || [];

  return (
    <article className="space-y-3">
      <div className="flex justify-end">
        <h2 className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-bb-hover px-4 py-2.5 text-sm font-sans text-bb-gray-100">{question}</h2>
      </div>

      {running ? (
        <div className="space-y-2" aria-live="polite">
          <AgentTrace steps={steps} running />
          {!draft && (
            <p className="pl-5 text-xs font-mono text-accent animate-pulse">
              {revising ? "Correcting the draft..." : !steps.length ? "Planning..." : steps.some((s) => s.type !== "note" && s.ok === undefined) ? "Looking things up..." : "Reading results..."}
            </p>
          )}
        </div>
      ) : toolCount > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer items-center gap-2 text-xs font-mono text-bb-gray-300 transition hover:text-bb-gray-100">
            <svg className="h-3 w-3 transition group-open:rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
            {toolCount} research {toolCount === 1 ? "step" : "steps"}
            {result?.verification?.revised && ", 1 correction"}
          </summary>
          <div className="mt-2"><AgentTrace steps={steps} /></div>
        </details>
      )}

      {answer && (
        <div className={`grid grid-cols-1 gap-4 ${result?.sources?.length ? "lg:grid-cols-[minmax(0,1fr)_220px]" : ""}`}>
          <div className="bb-panel-inset min-w-0 rounded-lg bg-bb-panel p-5">
            <AnswerBlock answer={answer} sources={result?.sources} />
            {untraced.length > 0 && (
              <p className="mt-4 rounded border border-amber/30 bg-amber-bg px-3 py-2 text-xs font-sans text-amber">
                Check before relying on: {untraced.join(", ")}. These could not be matched to retrieved data.
              </p>
            )}
            {result && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-bb-border pt-3 text-xxs font-mono text-bb-gray-300">
                <VerificationBadge check={result.verification} />
                <span>{result.cache_hit ? "Cached" : `${result.response_time.toFixed(1)}s`}</span>
                {result.cost && !result.cache_hit && <span>{formatCost(result.cost.total_cost)}</span>}
              </div>
            )}
          </div>
          {result?.sources?.length > 0 && (
            <aside className="bb-panel-inset self-start rounded-lg bg-bb-panel p-3">
              <h3 className="mb-2 px-2 text-xs font-sans font-semibold text-bb-gray-300">Sources</h3>
              <SourceList sources={result.sources} />
            </aside>
          )}
        </div>
      )}

      {result?.cost && !result.cache_hit && (
        <details>
          <summary className="cursor-pointer text-xs font-mono text-bb-gray-300 hover:text-bb-gray-100">Cost details</summary>
          <div className="mt-2 max-w-md"><CostBreakdown cost={result.cost} /></div>
        </details>
      )}

      {status === "stopped" && <p className="text-xs font-mono text-bb-gray-300">Stopped.</p>}
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-bb_red/30 bg-bb_red-bg px-4 py-3 text-xs font-sans text-bb_red">
          <span>{error}</span>
          {onRetry && <button onClick={onRetry} className="flex-shrink-0 rounded border border-bb_red/40 px-2 py-1 font-semibold hover:bg-bb_red/10">Retry</button>}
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

/* ------------------------------------------------------------------ */
/*  Main App                                                           */
/* ------------------------------------------------------------------ */
function App() {
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState([]);
  const [sessionCost, setSessionCost] = useState(0);
  const [quota, setQuota] = useState(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const loading = turns.some((t) => t.status === "running");

  const refreshQuota = useCallback(() => {
    fetch(`${BACKEND_URL}/rate-limit/status`)
      .then((r) => r.json())
      .then(setQuota)
      .catch(() => {});
  }, []);
  useEffect(refreshQuota, [refreshQuota]);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Bring each new question into view; leave scrolling alone while it streams.
  const turnCount = turns.length;
  useEffect(() => {
    if (turnCount) scrollRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [turnCount]);

  const ask = async (text, previous = turns) => {
    const question = text.trim();
    if (!question || abortRef.current) return;
    const id = `${Date.now()}`;
    const update = (fn) => setTurns((all) => all.map((t) => (t.id === id ? fn(t) : t)));
    const controller = new AbortController();
    abortRef.current = controller;
    setInput("");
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
      await readEvents(res, (event, data) => {
        update((t) => reduceTurn(t, event, data));
        if (event === "result" && data.cost && !data.cache_hit) setSessionCost((c) => c + data.cost.total_cost);
      });
      update((t) => (t.status === "running"
        ? { ...t, status: "error", draft: "", error: "The connection closed before the answer was finished." } : t));
    } catch (err) {
      const offline = err.message === "Failed to fetch" || err.message === "Load failed";
      update((t) => (controller.signal.aborted
        ? { ...t, status: "stopped", draft: "" }
        : { ...t, status: "error", draft: "", error: offline ? `Cannot reach the server at ${BACKEND_URL}.` : err.message }));
    } finally {
      // A new chat may already have started another request.
      if (abortRef.current === controller) abortRef.current = null;
      refreshQuota();
    }
  };

  const stop = () => abortRef.current?.abort();
  const newChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setTurns([]);
    setInput("");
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

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-bb-black text-bb-gray-200 font-sans">
      <header className="flex-shrink-0 h-11 flex items-center justify-between px-5 bg-bb-panel border-b border-bb-border">
        <div className="flex items-center gap-2">
          <svg className="h-4 w-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
          </svg>
          <span className="text-sm font-semibold text-bb-gray-100 tracking-tight">SEC Filing Research Agent</span>
        </div>
        {turns.length > 0 && (
          <button onClick={newChat} className="rounded border border-bb-border px-2.5 py-1 text-xs text-bb-gray-200 transition hover:border-accent/40 hover:bg-bb-hover">
            New chat
          </button>
        )}
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-5">
          {turns.length === 0 ? <LandingPage /> : (
            <div ref={scrollRef} className="space-y-8">
              {turns.map((t, i) => (
                <Turn key={t.id} turn={t}
                  onRetry={i === turns.length - 1 && !loading ? () => ask(t.question, turns.slice(0, -1)) : undefined} />
              ))}
            </div>
          )}
        </div>
      </main>

      <div className="flex-shrink-0 border-t border-bb-border bg-bb-panel">
        <div className="max-w-5xl mx-auto px-5 py-3">
          {turns.length === 0 && (
            <div className="mb-2.5 flex gap-2 overflow-x-auto pb-1">
              {EXAMPLE_QUERIES.map((q) => (
                <button key={q} onClick={() => ask(q)}
                  className="flex-shrink-0 rounded-full border border-bb-border bg-bb-surface px-3 py-1 text-xs text-bb-gray-300 transition hover:border-accent/40 hover:text-bb-gray-100">
                  {q}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-end gap-3">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Question"
              placeholder={turns.length ? "Ask a follow-up" : "Ask about a company's SEC filings"}
              maxLength={1000}
              rows={2}
              className="flex-1 rounded-lg bg-bb-surface border border-bb-border px-4 py-2.5 text-sm text-bb-gray-100 placeholder-bb-gray-400 outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/20 resize-none"
            />
            {loading ? (
              <button onClick={stop} className="rounded-lg border border-bb-border bg-bb-surface px-5 py-3 text-sm font-semibold text-bb-gray-100 transition hover:bg-bb-hover">Stop</button>
            ) : (
              <button onClick={() => ask(input)} disabled={!input.trim()}
                className="rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-bb-black transition hover:bg-accent-bright disabled:opacity-30 disabled:cursor-not-allowed">Ask</button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xxs font-mono text-bb-gray-300">
            <span>Not investment advice. Check the linked filing before relying on a figure.</span>
            <span className="flex items-center gap-4">
              {quota?.remaining != null && !ADMIN_KEY && <span>{quota.remaining} of {quota.limit} questions left today</span>}
              {sessionCost > 0 && <span>Session {formatCost(sessionCost)}</span>}
              <a href="https://github.com/bhattaraisubal-eng/sec-intelligence-system" target="_blank" rel="noopener noreferrer" className="hover:text-bb-gray-100">Subal Bhattarai</a>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
