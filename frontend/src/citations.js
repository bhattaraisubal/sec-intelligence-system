/*
 * Turns answer markdown into blocks, and works out which text each citation covers.
 *
 * A citation such as [1] or [1, 3] covers the sentence it ends, back to the
 * previous citation. In a table, a citation in the header covers its column, one
 * in the first cell covers its row, and one in any other cell covers that cell.
 */

const CITE = /\[(\d+(?:\s*,\s*\d+)*)\]/y;
const ABBREVIATION = /(?:\b(?:Inc|Corp|Co|Ltd|vs|No|approx|e\.g|i\.e|St|Mr|Ms|Dr)|\b[A-Z](?:\.[A-Z])*)\.$/;

const parseIds = (list) => list.split(",").map((n) => parseInt(n, 10));

/** Parse emphasis and citations into styled runs plus citation positions. */
export function parseInline(source) {
  const runs = [];
  const cites = [];
  let text = "", bold = false, italic = false, i = 0;
  const push = (ch) => {
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic) last.text += ch;
    else runs.push({ text: ch, bold, italic });
    text += ch;
  };
  const trimEnd = () => {
    while (text.endsWith(" ")) {
      text = text.slice(0, -1);
      const last = runs[runs.length - 1];
      last.text = last.text.slice(0, -1);
      if (!last.text) runs.pop();
    }
  };
  while (i < source.length) {
    CITE.lastIndex = i;
    const cite = CITE.exec(source);
    if (cite) {
      trimEnd();
      cites.push({ pos: text.length, ids: parseIds(cite[1]) });
      i += cite[0].length;
    } else if (source[i] === "\\" && /[*_$\\|]/.test(source[i + 1] || "")) {
      push(source[i + 1]);
      i += 2;
    } else if (source.startsWith("**", i) && (bold || source.indexOf("**", i + 2) > 0)) {
      bold = !bold;
      i += 2;
    } else if (source[i] === "*" && (italic || (/\S/.test(source[i + 1] || " ")
        && !/\w/.test(source[i - 1] || " ") && source.indexOf("*", i + 1) > 0))) {
      italic = !italic;
      i += 1;
    } else {
      push(source[i]);
      i += 1;
    }
  }
  return { text, runs, cites };
}

/** Index where the sentence that ends at `end` begins. */
function sentenceStart(text, end) {
  const body = text.slice(0, end);
  const boundary = /[.!?]["'\u201d\u2019)]*\s+(?=["'\u201c(]?[A-Z0-9$])/g;
  let start = 0, m;
  while ((m = boundary.exec(body)) !== null) {
    if (!ABBREVIATION.test(body.slice(0, m.index + 1))) start = m.index + m[0].length;
  }
  return start;
}

function sliceRuns(runs, from, to) {
  const out = [];
  let pos = 0;
  for (const run of runs) {
    const a = Math.max(from, pos), b = Math.min(to, pos + run.text.length);
    if (a < b) out.push({ ...run, text: run.text.slice(a - pos, b - pos) });
    pos += run.text.length;
  }
  return out;
}

/**
 * Split inline markdown into {type: "text" | "claim" | "cite"} segments.
 * With `label`, citations are kept but nothing is marked as a claim.
 */
export function segment(source, { label = false } = {}) {
  const { text, runs, cites } = parseInline(source);
  const claims = [];
  let previous = 0;
  for (const { pos, ids } of cites) {
    let start = Math.max(previous, sentenceStart(text, pos));
    while (start < pos && /[\s.,;:)\]]/.test(text[start])) start += 1;
    const last = claims[claims.length - 1];
    if (last && start >= pos) last.ids = [...new Set([...last.ids, ...ids])]; // "[1] [2]"
    else claims.push({ start, end: pos, ids });
    previous = pos;
  }
  const out = [];
  let at = 0;
  const text_ = (from, to, extra) => {
    if (from < to) out.push({ type: "text", ...extra, runs: sliceRuns(runs, from, to) });
  };
  for (const { start, end, ids } of claims) {
    text_(at, start);
    text_(start, end, label ? undefined : { type: "claim", ids });
    out.push({ type: "cite", ids });
    at = end;
  }
  text_(at, text.length);
  return out;
}

const citedIds = (cell) => [...new Set(parseInline(cell).cites.flatMap((c) => c.ids))];

function parseTable(lines) {
  const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const rows = lines.filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l)).map(cells);
  if (rows.length === 0) return null;
  const [header, ...body] = rows;
  const columnIds = header.map(citedIds);
  return {
    type: "table",
    header,
    rows: body.map((row) => {
      const rowIds = citedIds(row[0] || "");
      return row.map((cell, j) => {
        const own = citedIds(cell);
        const inherited = own.length ? own : rowIds.length ? rowIds : columnIds[j] || [];
        const covered = j > 0 && /[\w$]/.test(cell) && !/^n\/?a$/i.test(cell);
        return { source: cell, ids: covered ? inherited : [] };
      });
    }),
  };
}

/** Parse answer markdown into blocks. */
export function parseBlocks(markdown) {
  const lines = markdown.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{1,4})\s+(.*)/);
    const item = line.match(/^(\s*)(?:[-*\u2022]|(\d+)[.)])\s+(.*)/);
    if (!line.trim()) continue;
    if (line.trimStart().startsWith("|")) {
      const table = [];
      while (i < lines.length && lines[i].trimStart().startsWith("|")) table.push(lines[i++]);
      i -= 1;
      const parsed = parseTable(table);
      if (parsed) blocks.push(parsed);
    } else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) blocks.push({ type: "rule" });
    else if (heading) blocks.push({ type: "heading", level: heading[1].length, source: heading[2] });
    else if (item) blocks.push({ type: "item", depth: Math.floor(item[1].length / 2), number: item[2], source: item[3] });
    else blocks.push({ type: "paragraph", source: line.trim() });
  }
  return blocks;
}
