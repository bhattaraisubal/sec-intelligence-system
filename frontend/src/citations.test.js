import { parseBlocks, segment } from "./citations";

const flat = (s) => segment(s).map((x) => [x.type, x.type === "cite" ? x.ids : x.runs.map((r) => r.text).join("")]);

test("a citation covers only the sentence it ends", () => {
  expect(flat("Margins improved. Revenue was $5.2B in 2024 [1]. We could not find guidance.")).toEqual([
    ["text", "Margins improved. "], ["claim", "Revenue was $5.2B in 2024"], ["cite", [1]], ["text", ". We could not find guidance."],
  ]);
});

test("a citation after the full stop covers the sentence before it", () => {
  expect(flat("Plain. Sales rose 3%. [2] More.")).toEqual([
    ["text", "Plain. "], ["claim", "Sales rose 3%."], ["cite", [2]], ["text", " More."],
  ]);
});

test("two citations in one sentence split it", () => {
  expect(flat("Apple made $97B [1], while Microsoft made $72B [2]").filter(([t]) => t === "claim")).toEqual([
    ["claim", "Apple made $97B"], ["claim", "while Microsoft made $72B"],
  ]);
});

test("adjacent citations merge onto one claim", () => {
  expect(segment("Both grew [1] [2].")[0]).toMatchObject({ type: "claim", ids: [1, 2] });
});

test("abbreviations do not end a sentence", () => {
  expect(flat("The U.S. Department of Justice sued Apple Inc. In March [1]")[0][1]).toBe("The U.S. Department of Justice sued Apple Inc. In March");
});

test("emphasis survives across a claim, and stray asterisks stay literal", () => {
  const [claim] = segment("**Revenue** was *up* [1]");
  expect(claim.runs.map((r) => [r.text, r.bold, r.italic])).toEqual([["Revenue", true, false], [" was ", false, false], ["up", false, true]]);
  expect(flat("5 * 3 = 15")).toEqual([["text", "5 * 3 = 15"]]);
});

test("uncited text is never a claim", () => {
  expect(flat("Nothing here is cited.").map(([t]) => t)).toEqual(["text"]);
});

test("table citations cover their column or row, not labels", () => {
  const ids = (md) => parseBlocks(md)[0].rows.map((r) => r.map((c) => c.ids));
  expect(ids("| Year | AAPL [1] | MSFT [2] |\n|---|---:|---|\n| 2024 | $1 | — |")).toEqual([[[], [1], []]]);
  expect(ids("| Co | Rev |\n|---|---|\n| Apple [1] | $1 |\n| Meta | $2 |")).toEqual([[[], [1]], [[], []]]);
});

test("blocks", () => {
  expect(parseBlocks("## H\n\ntext\n- a\n  - b\n1. c\n---").map((b) => b.type)).toEqual(["heading", "paragraph", "item", "item", "item", "rule"]);
});
