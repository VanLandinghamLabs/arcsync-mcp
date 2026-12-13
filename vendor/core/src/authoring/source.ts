import type { Diagnostics } from "./diagnostics.js";

export const MAX_SOURCE_CHARS = 200_000;

export interface SourceLine {
  text: string;
  line: number;
}

export interface SourceBlock {
  index: number;
  kind: "flow" | "state" | "er" | "unknown";
  id: string | undefined;
  title: string | undefined;
  lines: SourceLine[];
}

/** The name a diagnostic carries for a block. */
export const blockName = (block: Pick<SourceBlock, "id" | "index">) =>
  block.id ?? `block-${block.index + 1}`;

const FENCE_OPEN = /^\s*```+\s*([A-Za-z0-9_-]*)/;
const FENCE_CLOSE = /^\s*```+\s*$/;
const FLOW_START = /^(?:flowchart|graph)\b/;
const STATE_START = /^stateDiagram(?:-v2)?\b/;
const ER_START = /^erDiagram\b/;
const ID_COMMENT = /^\s*%%\s*diagram:\s*(\S.*)$/;
const TITLE_COMMENT = /^\s*%%\s*title:\s*(\S.*)$/;
const FRONT_MATTER_TITLE = /^title:\s*(\S.*)$/;

export const normaliseSource = (source: string): string =>
  source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ");

const normalise = (source: string): string[] => normaliseSource(source).split("\n");

const frontMatterEnd = (lines: SourceLine[]): number => {
  const first = lines.findIndex((l) => l.text.trim() !== "");
  if (first < 0 || lines[first]?.text.trim() !== "---") return -1;
  return lines.findIndex((l, i) => i > first && l.text.trim() === "---");
};

const describeBlock = (
  index: number,
  lines: SourceLine[],
  openLine: number,
  diags: Diagnostics,
): SourceBlock => {
  let id: string | undefined;
  let title: string | undefined;
  for (const { text } of lines) {
    id ??= ID_COMMENT.exec(text)?.[1]?.trimEnd();
    title ??= TITLE_COMMENT.exec(text)?.[1]?.trimEnd();
  }

  const fmEnd = frontMatterEnd(lines);
  let bodyStart = 0;
  if (fmEnd >= 0) {
    const fmStart = lines.findIndex((l) => l.text.trim() !== "");
    title ??= lines
      .slice(fmStart + 1, fmEnd)
      .map((l) => FRONT_MATTER_TITLE.exec(l.text.trim())?.[1]?.trimEnd())
      .find((t) => t !== undefined);
    bodyStart = fmEnd + 1;
  }

  const head = lines
    .slice(bodyStart)
    .find((l) => l.text.trim() !== "" && !l.text.trim().startsWith("%%"));
  const text = head?.text.trim() ?? "";
  const kind = FLOW_START.test(text)
    ? "flow"
    : STATE_START.test(text)
      ? "state"
      : ER_START.test(text)
        ? "er"
        : "unknown";

  if (kind === "unknown") {
    diags.add({
      level: "error",
      block: blockName({ id, index }),
      line: head?.line ?? openLine,
      column: head ? head.text.length - head.text.trimStart().length + 1 : 1,
      message: "a block must start with flowchart, graph, stateDiagram-v2 or erDiagram",
    });
  }
  return { index, kind, id, title, lines };
};

interface RawBlock {
  lines: SourceLine[];
  openLine: number;
}

interface FenceScan {
  blocks: RawBlock[];
  unclosed: { lang: string; openLine: number } | undefined;
  sawOtherFence: boolean;
}

const collectFences = (all: SourceLine[], accept: string): FenceScan => {
  const blocks: RawBlock[] = [];
  let current: RawBlock | undefined;
  let inOther = false;
  let sawOtherFence = false;

  for (const entry of all) {
    if (current) {
      if (FENCE_CLOSE.test(entry.text)) {
        blocks.push(current);
        current = undefined;
      } else current.lines.push(entry);
    } else if (inOther) {
      if (FENCE_CLOSE.test(entry.text)) inOther = false;
    } else {
      const lang = FENCE_OPEN.exec(entry.text)?.[1];
      if (lang === accept) current = { lines: [], openLine: entry.line };
      else if (lang !== undefined) {
        inOther = true;
        sawOtherFence = true;
      }
    }
  }
  if (current) blocks.push(current);
  return {
    blocks,
    unclosed: current && { lang: accept, openLine: current.openLine },
    sawOtherFence,
  };
};

export const splitSource = (source: string, diags: Diagnostics): SourceBlock[] => {
  if (source.length > MAX_SOURCE_CHARS) {
    diags.add({
      level: "error",
      block: "source",
      line: 1,
      column: 1,
      message: "source is larger than 200,000 characters",
    });
    return [];
  }

  const all = normalise(source).map((text, i) => ({ text, line: i + 1 }));
  let found = collectFences(all, "arcsync");
  // A spec may carry a mermaid summary beside its arcsync blocks. It repeats
  // them, so mermaid fences only count in a source with no arcsync fence.
  if (found.blocks.length === 0 && found.sawOtherFence) {
    const mermaid = collectFences(all, "mermaid");
    if (mermaid.blocks.length > 0) found = mermaid;
  }
  const raw = found.blocks;
  if (found.unclosed) {
    diags.add({
      level: "warning",
      block: `block-${raw.length}`,
      line: found.unclosed.openLine,
      column: 1,
      message: `${found.unclosed.lang} fence is never closed`,
    });
  }

  if (raw.length === 0) {
    if (found.sawOtherFence || all.every((l) => l.text.trim() === "")) {
      diags.add({
        level: "error",
        block: "source",
        line: 1,
        column: 1,
        message: "no arcsync or mermaid diagram found",
      });
      return [];
    }
    raw.push({ lines: all, openLine: 1 });
  }

  return raw.map((b, i) => describeBlock(i, b.lines, b.openLine, diags));
};
