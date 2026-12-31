import { Fragment } from "react";
import { parseBlocks, segment } from "./citations";

function Runs({ runs }) {
  return runs.map((r, i) => {
    const text = r.italic ? <em>{r.text}</em> : r.text;
    return r.bold ? <strong key={i} className="font-semibold text-bb-gray-100">{text}</strong> : <Fragment key={i}>{text}</Fragment>;
  });
}

/*
 * `active` is the list of source ids being inspected (hovered or focused), or null.
 * Claims backed by one of them stand out and the rest fade back.
 */
function claimState(ids, active) {
  if (!active) return undefined;
  return ids.some((id) => active.includes(id)) ? "active" : "muted";
}

function Cites({ ids, sources, onInspect }) {
  return (
    <span className="whitespace-nowrap">
      {ids.map((id) => {
        const src = sources?.find((s) => s.id === id);
        const props = {
          className: "cite", title: src ? src.filing : undefined,
          onMouseEnter: () => onInspect([id]), onMouseLeave: () => onInspect(null),
        };
        return src?.filing_url ? (
          <a key={id} {...props} href={src.filing_url} target="_blank" rel="noopener noreferrer"
            aria-label={`Source ${id}: ${src.filing}`}
            onFocus={() => onInspect([id])} onBlur={() => onInspect(null)}>{id}</a>
        ) : <span key={id} {...props}>{id}</span>;
      })}
    </span>
  );
}

function Inline({ source, label, ...ctx }) {
  return segment(source, { label }).map((s, i) => {
    if (s.type === "cite") return <Cites key={i} ids={s.ids} {...ctx} />;
    if (s.type === "text") return <Runs key={i} runs={s.runs} />;
    return (
      <mark key={i} className="claim" data-state={claimState(s.ids, ctx.active)}
        onMouseEnter={() => ctx.onInspect(s.ids)} onMouseLeave={() => ctx.onInspect(null)}>
        <Runs runs={s.runs} />
      </mark>
    );
  });
}

const NUMERIC = /^[*\s]*[+\-\u2212(~]*\$?[\d,.]+/;

function Table({ block, ...ctx }) {
  const numeric = block.header.map((_, j) => j > 0 && block.rows.some((r) => NUMERIC.test(r[j]?.source || "")));
  return (
    <div className="my-4 overflow-x-auto border-y border-bb-border">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-bb-border bg-bb-surface text-xs text-bb-gray-300">
            {block.header.map((h, j) => (
              <th key={j} scope="col" className={`px-3 py-2 font-medium ${numeric[j] ? "text-right" : "text-left"}`}>
                <Inline source={h} label {...ctx} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, i) => (
            <tr key={i} className="border-b border-bb-border/60 last:border-0">
              {row.map((cell, j) => {
                const plain = cell.source.replace(/\*/g, "").trim();
                const tone = /^\+[\d$.]/.test(plain) ? "text-up" : /^[-\u2212][\d$.]/.test(plain) ? "text-down" : "";
                const content = <Inline source={cell.source} label {...ctx} />;
                return (
                  <td key={j} className={`px-3 py-1.5 align-top ${numeric[j] ? "text-right whitespace-nowrap" : ""} ${tone}`}>
                    {cell.ids.length ? (
                      <mark className="claim" data-state={claimState(cell.ids, ctx.active)}
                        onMouseEnter={() => ctx.onInspect(cell.ids)} onMouseLeave={() => ctx.onInspect(null)}>{content}</mark>
                    ) : content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Render an answer with every cited passage highlighted. */
export default function Answer({ markdown, sources, active, onInspect, highlight }) {
  const ctx = { sources, active, onInspect };
  return (
    <div className={`text-[15px] leading-7 text-bb-gray-200 ${highlight ? "" : "no-highlight"}`}>
      {parseBlocks(markdown).map((b, i) => {
        switch (b.type) {
          case "table": return <Table key={i} block={b} {...ctx} />;
          case "rule": return <hr key={i} className="my-4 border-bb-border" />;
          case "heading": return <h3 key={i} className={`mb-1 mt-5 font-semibold text-bb-gray-100 first:mt-0 ${b.level <= 2 ? "text-base" : "text-[15px]"}`}><Inline source={b.source} label {...ctx} /></h3>;
          case "item": return (
            <div key={i} className="my-1.5 flex gap-2.5" style={{ paddingLeft: b.depth * 20 }}>
              <span aria-hidden="true" className="flex-shrink-0 text-bb-gray-400 tabular-nums">{b.number ? `${b.number}.` : "\u2022"}</span>
              <div className="min-w-0"><Inline source={b.source} {...ctx} /></div>
            </div>
          );
          default: return <p key={i} className="my-3 first:mt-0"><Inline source={b.source} {...ctx} /></p>;
        }
      })}
    </div>
  );
}
