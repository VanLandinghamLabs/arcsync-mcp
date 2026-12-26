import { isSyntheticStateId } from "./syntheticStateId.js";
import type { ArchGraph } from "./types.js";
import { EdgeType } from "./types.js";

/**
 * The one answer, for every pass that reasons about geometry, to "which container does this
 * node belong to".
 *
 * Nothing stops two `CONTAINS` edges naming the same target. The first parent wins, because
 * Mermaid's model allows a node exactly one and `toData4Layout` drops the rest. Passes that
 * disagree on this draw a node in one box and size another around it (#771), or hide it
 * when a box it is not drawn in collapses (#773).
 *
 * A `CONTAINS` edge naming a node the graph does not carry is skipped, so a dangling edge
 * never shadows the real parent behind it.
 *
 * Three readers ask a different question and deliberately do not use this:
 * `placeRouteTargets`' `nestedIds` (is it nested at all), `eventFlows`' `containsParent`
 * (which topic owns a subscription), and `resolveDeletedIds`, where a delete cascades
 * through every CONTAINS edge even when another container still claims the node.
 * `nodeDeletions.test.ts` pins the last.
 */
export interface Containment {
  /** Child id → its single effective container. */
  parentOf: Map<string, string>;
  /**
   * Container id → the children it won, in first-claim order. A container that won none is
   * in `hasChildren` with no entry here, so read `childrenOf.get(id) ?? []`.
   */
  childrenOf: Map<string, string[]>;
  /**
   * Every node sourcing at least one usable `CONTAINS` edge. Separate from having won a
   * child: a group whose only child another container claimed is still drawn as a group,
   * and must not become a pinnable leaf.
   */
  hasChildren: Set<string>;
}

/** Resolves `graph`'s `CONTAINS` edges under the rule documented on
 * {@link Containment}. Edge order is the tie-break, so callers that mint
 * edges control which parent wins by where they append. */
export function resolveContainment(graph: ArchGraph): Containment {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, string[]>();
  const hasChildren = new Set<string>();

  for (const edge of graph.edges) {
    if (edge.type !== EdgeType.CONTAINS) continue;
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    hasChildren.add(edge.source);
    if (parentOf.has(edge.target)) continue;
    parentOf.set(edge.target, edge.source);
    const siblings = childrenOf.get(edge.source);
    if (siblings) siblings.push(edge.target);
    else childrenOf.set(edge.source, [edge.target]);
  }

  return { parentOf, childrenOf, hasChildren };
}

/**
 * `resolveContainment` as the container → children-set map the geometry passes want. Every
 * container has an entry, so `containers.has(id)` means "is a container".
 */
export function containerChildSets(graph: ArchGraph): Map<string, Set<string>> {
  return containerChildSetsOf(resolveContainment(graph));
}

/** The grouping nodes the display pipeline adds (`groupByStack`,
 * `groupByEngine`, `groupByRole`): containers, not resources the diagram declares. */
const SYNTHETIC_GROUP = /^(stack|engine|role|siblings):/;

/**
 * Whether a node is a resource the diagram declares, which is what the legend counts. A
 * container that is a real resource counts; an expanded machine's minted states and the
 * pipeline's `stack:*`, `engine:*`, `role:*` and `siblings:*` groups do not.
 */
export function isDeclaredResource(id: string): boolean {
  return !isSyntheticStateId(id) && !SYNTHETIC_GROUP.test(id);
}

/**
 * When a diagram's only root container holds every other node, how many declared resources
 * are inside it, not counting the root; otherwise null, and null when none are. That root
 * paints no field, since tinting the whole diagram says nothing, and its chip carries the
 * count. `containers` is `containerChildSets`' map.
 */
export function soleRootResourceCount(
  nodeIds: Iterable<string>,
  containers: ReadonlyMap<string, ReadonlySet<string>>,
  roots: readonly string[],
): number | null {
  if (roots.length !== 1) return null;
  const [root] = roots;
  const parentOf = new Map<string, string>();
  for (const [parent, kids] of containers) {
    for (const kid of kids) if (!parentOf.has(kid)) parentOf.set(kid, parent);
  }
  const inside = (id: string) => {
    // CONTAINS edges are unvalidated input, so a chain can cycle.
    const seen = new Set<string>();
    for (let p = parentOf.get(id); p !== undefined && !seen.has(p); p = parentOf.get(p)) {
      if (p === root) return true;
      seen.add(p);
    }
    return false;
  };
  let count = 0;
  for (const id of nodeIds) {
    if (id === root) continue;
    if (!inside(id)) return null;
    if (isDeclaredResource(id)) count++;
  }
  return count > 0 ? count : null;
}

/** `containerChildSets` for a caller that has already resolved the graph and
 * would otherwise pay for a second walk over the same `CONTAINS` edges. */
export function containerChildSetsOf(containment: Containment): Map<string, Set<string>> {
  const containers = new Map<string, Set<string>>();
  for (const id of containment.hasChildren) {
    containers.set(id, new Set(containment.childrenOf.get(id) ?? []));
  }
  return containers;
}
