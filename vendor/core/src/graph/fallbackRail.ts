import { NODE_WIDTH } from "./edgeGeometry.js";
import type { FallbackRail, ResourceNode } from "./types.js";

/**
 * The rail strip: its geometry, its type tag, and the keys and shape its producers share.
 *
 * Apart from `foldFallbackNodes` because the Mermaid renderer runs the networking fold, and
 * importing these through that pass would pull all of it into Mermaid's lazy chunk and over
 * its bundle budget. Keep this module's imports to `NODE_WIDTH` and types.
 */

/** Drawn height of one collapsed rail strip. */
export const FALLBACK_RAIL_H = 24;
/** Horizontal inset used at BOTH ends of a strip: the `↳` glyph's offset from
 * the left edge, and the name column's clearance from the right one. */
export const FALLBACK_RAIL_PAD_X = 8;
/** Left edge of the type tag, after the `↳` glyph. */
export const FALLBACK_RAIL_TAG_X = 20;
/** Rail text sizes. 12px because rails draw at the detail tier, which starts
 * at 60%, and nothing may paint under 7px on screen there. */
export const FALLBACK_RAIL_TAG_FONT = 12;
export const FALLBACK_RAIL_NAME_FONT = 12;
export const FALLBACK_RAIL_DETAIL_FONT = 12;
/** Advance width RESERVED per tag character. Must exceed the drawn advance at
 * `FALLBACK_RAIL_TAG_FONT` with `charSpacing: 80` (~8.16px) — that margin, not
 * the gap below, is what keeps a long tag from running into the name column. */
export const FALLBACK_RAIL_TAG_CHAR_W = 9;
/** Gap between the tag and the name that follows it. */
const FALLBACK_RAIL_TAG_GAP = 8;
/** Vertical padding around the expanded policy block (top + bottom combined). */
export const FALLBACK_RAIL_DETAIL_PAD = 14;
/** Line box for one expanded policy line. */
export const FALLBACK_RAIL_DETAIL_LINE_H = 15;

/**
 * Attribute keys that name a CloudWatch log group rather than a queue or a
 * function. A log group is hidden as a node and leaves its name on its owner's
 * rail, so the tag has to say `LOGS` and not `DLQ`.
 */
export const FALLBACK_LOG_KEYS: ReadonlySet<string> = new Set([
  "loggroup",
  "loggroupname",
  "loggingconfig",
  "logconfiguration",
]);

/** Attribute keys are compared case- and separator-insensitively, so one entry
 * covers the CloudFormation, Terraform and Pulumi spellings of a property. */
export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, "");
}

/**
 * Keys whose subtree declares a fallback target, matched against attribute keys and against
 * `ResourceEdge.viaProperty`. Normalized (lowercase, `_`/`-` stripped), so `RedrivePolicy`,
 * `redrive_policy` and `redrivePolicy` are one entry.
 *
 * `redriveallowpolicy` is deliberately absent: it names the queues allowed to redrive into
 * this one, so folding on it would swallow a real source queue.
 */
export const FALLBACK_KEYS: ReadonlySet<string> = new Set([
  "redrivepolicy",
  "deadletterconfig",
  "deadletterqueue",
  "deadlettertarget",
  "deadlettertargetarn",
  "deadletterarn",
  // `OnFailure`, NOT its `DestinationConfig` parent: that block also holds
  // `OnSuccess`, which is a real downstream path and must keep its own node and
  // edge. Scoping on the nested key reaches the same reference either way,
  // because the walk sets the scope at the first fallback key it meets
  // going down, not only at the top level.
  "onfailure",
  // Azure. Both name a separate entity with its own node, not the
  // `<queue>/$DeadLetterQueue` sub-queue, and neither folds (`EDGE_LABEL_KEYS`).
  //
  // `deadletterdestination` reaches the matcher only through `viaProperty`: its value is a
  // `resourceId(...)` expression, which the ARM parser resolves (#807).
  "forwarddeadletteredmessagesto",
  "deadletterdestination",
  ...FALLBACK_LOG_KEYS,
]);

/**
 * Whether a parser should record `property` as an edge's `viaProperty`.
 *
 * The Terraform plan and ARM parsers tag only fallback-keyed properties. The Pulumi plan
 * parser tags every edge (#2936), because its inputs keep no reference at all, so every
 * reader must test a tag with this function. Why the others do not:
 *
 * 1. Callers keep the first property that names a target, so tagging all of them would make
 * the fold depend on JSON key order.
 *
 * 2. The field is persisted, and `writeHistorySnapshot` stores the graph inline against
 * DynamoDB's 400 KB item cap.
 *
 * 3. It reaches anonymous gallery viewers, so it should hold only a handful of known key
 * names.
 */
export function isFallbackProperty(property: string): boolean {
  return FALLBACK_KEYS.has(normalizeKey(property));
}

/** One property by normalized key, so a CloudFormation `MinCapacity` and a
 * Terraform `min_capacity` reach the same reader. The folds' one shared
 * reader: a fix here reaches every fold. */
export function readAttribute(bag: Record<string, unknown> | undefined, wanted: string): unknown {
  return readAttributeEntry(bag, wanted)?.value;
}

/** `readAttribute`, plus the key as the parser spelled it. */
export function readAttributeEntry(
  bag: Record<string, unknown> | undefined,
  wanted: string,
): { key: string; value: unknown } | undefined {
  if (!bag) return undefined;
  for (const [key, value] of Object.entries(bag)) {
    if (normalizeKey(key) === wanted) return { key, value };
  }
  return undefined;
}

export function readString(
  bag: Record<string, unknown> | undefined,
  wanted: string,
): string | undefined {
  const value = readAttribute(bag, wanted);
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** A number, accepting the string form both `jsonencode` and `!Sub` produce.
 * An unresolved interpolation (`${local.env_vars.ecs_desired}`) is NOT a
 * number and comes back undefined rather than `NaN`. */
export function readNumber(
  bag: Record<string, unknown> | undefined,
  wanted: string,
): number | undefined {
  const value = readAttribute(bag, wanted);
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return undefined;
}

/**
 * The rail's short type tag, keyed off the normalized attribute key that declared a
 * fallback fold, or off the join resource's name for `foldNetworkGlue`. One switch for
 * both, because the tag drives `fallbackRailNameLeft`.
 */
export function railLabelFor(key: string): string {
  if (FALLBACK_LOG_KEYS.has(key)) return "LOGS";
  if (key === "onfailure") return "ON FAIL";
  if (key === "route") return "ROUTE";
  if (key === "instanceprofile") return "PROFILE";
  if (key === "subscription") return "SUB";
  if (key === "target") return "TARGET";
  if (key === "ingress") return "INGRESS";
  if (key === "egress") return "EGRESS";
  if (key === "listener") return "LISTENER";
  if (key === "invokeconfig") return "ASYNC";
  return "DLQ";
}

/**
 * One rail, from the node it folds. Every producer builds the shape here, so their contents
 * cannot disagree. `policy` is the caller's: a dead-letter rail expands to a redrive policy
 * and a route's to its destination.
 */
export function fallbackRailFor(
  folded: Pick<ResourceNode, "id" | "name">,
  label: string,
  policy: string[],
  /** Name to draw INSTEAD of the folded node's own. A route's rail reads
   * `0.0.0.0/0 -> IGW`, which says what the route IS where its synthesised
   * logical id says nothing. `nodeId` is untouched either way, so a viewer's
   * rename and a search match still key off the real resource. */
  name?: string,
): FallbackRail {
  return { nodeId: folded.id, name: name ?? folded.name, label, policy };
}

/**
 * The nodes a fold leaves behind: the folded ones dropped, and each survivor's new rails
 * appended to what it already carries. Never replace them: `filterGraphForDisplay` stamps a
 * LOGS rail before the folds run.
 */
export function nodesAfterFold(
  nodes: ResourceNode[],
  foldedIds: ReadonlySet<string>,
  railsByParent: ReadonlyMap<string, FallbackRail[]>,
): ResourceNode[] {
  return nodes
    .filter((n) => !foldedIds.has(n.id))
    .map((n) => {
      const rails = railsByParent.get(n.id);
      return rails ? { ...n, fallbackRails: [...(n.fallbackRails ?? []), ...rails] } : n;
    });
}

/**
 * Left edge of a rail's name, in the group-local space both renderers draw in (x=0 is the
 * node box's centre), after the `↳` glyph and the type tag. In core because the canvas and
 * the thumbnail must use the same column.
 */
export function fallbackRailNameLeft(label: string, cardWidth = NODE_WIDTH): number {
  return (
    -cardWidth / 2 +
    FALLBACK_RAIL_TAG_X +
    label.length * FALLBACK_RAIL_TAG_CHAR_W +
    FALLBACK_RAIL_TAG_GAP
  );
}

const MAX_COUNTED_LINES = 12;

/** One line per rail a counted strip stands for, each under the name the
 * viewer gave it, then a count of those past the last line. */
export function countedStripLines(
  rails: readonly FallbackRail[],
  nameOf: (rail: FallbackRail) => string = (rail) => rail.name,
): string[] {
  const lines = rails.map((rail) => [nameOf(rail), ...rail.policy].join("  "));
  return lines.length > MAX_COUNTED_LINES
    ? [...lines.slice(0, MAX_COUNTED_LINES - 1), `+${lines.length - MAX_COUNTED_LINES + 1} more`]
    : lines;
}

/** Drawn height a node's rails add to its box, collapsed or expanded. */
export function fallbackRailHeight(node: Pick<ResourceNode, "fallbackRails">, expanded = false) {
  const rails = node.fallbackRails;
  if (!rails || rails.length === 0) return 0;
  const strips = rails.length * FALLBACK_RAIL_H;
  if (!expanded) return strips;
  const lines = rails.reduce((sum, rail) => sum + rail.policy.length, 0);
  if (lines === 0) return strips;
  return strips + FALLBACK_RAIL_DETAIL_PAD + lines * FALLBACK_RAIL_DETAIL_LINE_H;
}

/** The logical id a reference names: `{ Ref: X }`, `{ "Fn::GetAtt": [X, ...] }`,
 * `${aws_sqs_queue.x.arn}`, or a literal id. */
export function referenceToken(value: unknown): string | undefined {
  if (typeof value === "string") {
    if (!value.startsWith("${")) return value || undefined;
    return value
      .slice(2, -1)
      .replace(/\[[^\]]*\]/g, "")
      .replace(/\.(id|arn)$/, "");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const ref = (value as Record<string, unknown>).Ref;
  if (typeof ref === "string") return ref;
  const getAtt = (value as Record<string, unknown>)["Fn::GetAtt"];
  if (Array.isArray(getAtt) && typeof getAtt[0] === "string") return getAtt[0];
  if (typeof getAtt === "string") return getAtt.split(".")[0];
  return undefined;
}

export function namesNode(token: string, node: ResourceNode): boolean {
  return (
    node.id === token ||
    node.id.endsWith(`/${token}`) ||
    node.id.endsWith(`.${token}`) ||
    node.name === token
  );
}
