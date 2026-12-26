import type { ArchGraph } from "./types.js";

/** One sentence about a diagram, and the resources that show it is true. */
export interface BriefingStatement {
  text: string;
  nodeIds: string[];
}

/** A name for a set of resources, drawn in place of the built-in role. */
export interface BriefingGroup {
  name: string;
  nodeIds: string[];
}

/**
 * What a coding agent wrote about a parsed diagram: a summary, and names for
 * its groups. Every part points at resources by id, so all of it can be checked
 * against the parse, and none of it can add a resource or a line.
 */
export interface Briefing {
  summary: BriefingStatement[];
  groups: BriefingGroup[];
}

export const BRIEFING_LIMITS = {
  statements: 8,
  statementChars: 300,
  statementNodes: 12,
  groups: 24,
  groupNameChars: 40,
  /** Serialized, because it is stored on one database row. */
  totalChars: 32_000,
} as const;

/** How many unknown ids an error names. */
const MAX_NAMED = 20;

type Parsed = Pick<ArchGraph, "nodes">;

/**
 * Why `briefing` does not hold for `graph`, one line per fault, for the agent
 * that wrote it to correct. Empty when it does.
 */
export function briefingProblems(briefing: Briefing, graph: Parsed): string[] {
  const known = new Set(graph.nodes.map((n) => n.id));
  const problems: string[] = [];
  const unknown = new Set(
    [...briefing.summary, ...briefing.groups].flatMap((p) =>
      p.nodeIds.filter((i) => !known.has(i)),
    ),
  );
  if (unknown.size > 0) {
    const named = [...unknown].slice(0, MAX_NAMED).join(", ");
    const more = unknown.size > MAX_NAMED ? `, and ${unknown.size - MAX_NAMED} more` : "";
    problems.push(`These ids are not resources of this diagram: ${named}${more}`);
  }
  const groupOf = new Map<string, string>();
  const names = new Set<string>();
  for (const { name, nodeIds } of briefing.groups) {
    if (names.has(name)) problems.push(`Two groups are named "${name}"`);
    names.add(name);
    for (const id of new Set(nodeIds)) {
      const other = groupOf.get(id);
      if (other !== undefined && other !== name)
        problems.push(`${id} is in both "${other}" and "${name}"`);
      groupOf.set(id, name);
    }
  }
  return problems;
}

/** What of `briefing` still holds for `graph`, which a later parse may have
 * changed: a sentence or group is dropped once nothing it points at is left.
 * Null when nothing holds. */
export function currentBriefing(briefing: Briefing, graph: Parsed): Briefing | null {
  const known = new Set(graph.nodes.map((n) => n.id));
  const current = <T extends { nodeIds: string[] }>(parts: T[]): T[] =>
    parts
      .map((p) => ({ ...p, nodeIds: p.nodeIds.filter((id) => known.has(id)) }))
      .filter((p) => p.nodeIds.length > 0);
  const summary = current(briefing.summary);
  const groups = current(briefing.groups);
  return summary.length + groups.length > 0 ? { summary, groups } : null;
}
