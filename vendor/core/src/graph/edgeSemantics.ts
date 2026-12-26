import { classifyLabel, DATA_STORE_TYPES, MESSAGING_TYPES } from "./analyzeAccessPatterns.js";
import { lookupByType } from "./typeLookup.js";
import type { NetworkGlueKind, ResourceEdge, ResourceNode } from "./types.js";
import { EdgeType, ResourceType } from "./types.js";

export { isInferredEdge } from "./inferredEdge.js";

/**
 * What a drawn edge is, as opposed to which way it points.
 *
 * The kinds are mutually exclusive, and each owns a dash pattern, arrowhead shape, stroke
 * weight and whether it may animate. They stay distinguishable without the animation, for
 * reduced motion and thumbnails. `sync` and `data` differ by the arrowhead alone, which
 * matters before adding a fifth kind.
 *
 * `data` and `async` come from `DATA_STORE_TYPES` and `MESSAGING_TYPES`, which are
 * AWS-only, so a GCP or Azure bucket write falls through to `sync`. Widening them also
 * moves arrowheads, because `analyzeAccessPatterns` shares them.
 *
 * `containment` is for exhaustiveness: both renderers skip CONTAINS edges before asking.
 */
export type EdgeSemanticKind = "sync" | "async" | "data" | "grant" | "containment";

/** How an edge terminates. `open` is a stroked chevron, `filled` a solid
 * triangle, `none` draws nothing — a grant has no direction of travel because
 * nothing travels along it. */
export type EdgeArrowStyle = "filled" | "open" | "none";

export interface EdgeKindStyle {
  /** `strokeDashArray`, or `undefined` for a solid line. Scene units at zoom 1,
   * which is also how both renderers already spell their dashes. */
  dash: number[] | undefined;
  /** Round caps turn a short dash into a dot, which is what separates a grant's
   * `0.5 5` from an async edge's `3 7` at small sizes. */
  roundCap: boolean;
  arrow: EdgeArrowStyle;
  /** Multiplier on the renderer's base edge weight. A grant recedes. */
  weight: number;
  /** Only an async edge drifts. Advisory: a renderer that cannot animate (the
   * thumbnail) ignores it, and so does a viewer with reduced motion. */
  animates: boolean;
}

export const EDGE_KIND_STYLE: Record<EdgeSemanticKind, EdgeKindStyle> = {
  sync: { dash: undefined, roundCap: false, arrow: "filled", weight: 1, animates: false },
  async: { dash: [3, 7], roundCap: true, arrow: "filled", weight: 1, animates: true },
  data: { dash: undefined, roundCap: false, arrow: "open", weight: 1, animates: false },
  grant: { dash: [0.5, 5], roundCap: true, arrow: "none", weight: 0.85, animates: false },
  containment: { dash: [3, 3], roundCap: false, arrow: "none", weight: 1, animates: false },
};

/**
 * The open chevron's path, apex up at angle 0, so it shares fabric's `Triangle` orientation
 * and both renderers can aim either head with `angle + 90`.
 */
export function openArrowheadPath(size: number): string {
  const h = size / 2;
  return `M ${-h} ${h} L 0 ${-h} L ${h} ${h}`;
}

/** Where a head is pinned to the edge's end point: its apex, so the tip touches
 * the node border rather than half the head sitting inside the node. Scaling
 * (the zoomed-out widening) grows the head back along the line, away from it. */
export const ARROWHEAD_ANCHOR = { originX: "center", originY: "top" } as const;

/** The filled head's placement. Fabric pads an unstroked shape's box with its
 * default 1px stroke, which would leave the tip half a pixel short. */
export const FILLED_ARROWHEAD = { ...ARROWHEAD_ANCHOR, strokeWidth: 0 } as const;

/** The chevron's stroke weight for a given head size — thin enough to read as
 * an outline against the filled triangle it contrasts with. */
export function openArrowheadWidth(size: number): number {
  return size / 8;
}

/**
 * Where a source-hue to target-hue stroke gradient starts and ends, for an edge drawn along
 * `points`.
 *
 * Coordinates are pixels from the polyline's own bounding-box corner, the box over all
 * points rather than the two endpoints, because that is what fabric measures against.
 * Callers must pass `gradientUnits: "pixels"`: with `"percentage"` fabric draws nothing, so
 * the edge vanishes.
 *
 * On a curve the box comes from the waypoints, so the blend can be a few pixels out of
 * phase.
 *
 * `null` when there is no line to lay a gradient along; the caller falls back to a flat
 * stroke.
 */
export function edgeGradientCoords(
  points: Array<{ x: number; y: number }>,
): { x1: number; y1: number; x2: number; y2: number } | null {
  if (points.length < 2) return null;

  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const first = points[0];
  const last = points[points.length - 1];

  return {
    x1: first.x - minX,
    y1: first.y - minY,
    x2: last.x - minX,
    y2: last.y - minY,
  };
}

/** One drift cycle, shared by every animating edge so a chain of async hops
 * reads as a chain rather than a swarm racing each other. */
export const EDGE_DRIFT_PERIOD_MS = 1600;

/** How far the dash pattern travels in one cycle. Equal to the sum of the
 * `async` dash, so a cycle advances the pattern by exactly one period and the
 * loop point is invisible. */
export const EDGE_DRIFT_DISTANCE = 10;

/** A grant is the one kind that does not inherit its endpoints' hue: it is
 * flat, so the eye finds every permission line in a diagram at once. */
export const GRANT_EDGE_COLOR = { light: "#9333ea", dark: "#c084fc" } as const;

/**
 * Resource types that hold a permission rather than take part in a data or control path. An
 * edge touching one is a grant. Security groups count, since an SG→service edge states what
 * the service may accept.
 *
 * `displayFilter`'s `HIDDEN_TYPES` strips the identity types at every display boundary, so
 * grants are drawn only for `EC2_SECURITY_GROUP`, `GCP_COMPUTE_FIREWALL` and `AZURE_NSG`.
 * The others stay because this classifier can also be called on an unfiltered graph.
 */
const GRANT_TYPES = new Set<ResourceType>([
  ResourceType.IAM_ROLE,
  ResourceType.IAM_POLICY,
  ResourceType.EC2_SECURITY_GROUP,
  ResourceType.GCP_IAM_BINDING,
  ResourceType.GCP_IAM_MEMBER,
  ResourceType.GCP_SERVICE_ACCOUNT,
  ResourceType.GCP_COMPUTE_FIREWALL,
  ResourceType.AZURE_ROLE_ASSIGNMENT,
  ResourceType.AZURE_USER_IDENTITY,
  // The Azure twin of `EC2_SECURITY_GROUP`, and here for the same reason: an
  // NSG→VM edge states what the VM is allowed to accept.
  ResourceType.AZURE_NSG,
]);

/**
 * The verb a `foldNetworkGlue`-minted edge carries, by the join it replaced. Here rather
 * than in the fold pass because both renderers import this module on the draw path, and it
 * must not pull that pass in.
 *
 * A route puts its destination on `ResourceEdge.label` (`routes 0.0.0.0/0`); the bare word
 * is for a route without one.
 */
export const FOLD_VERBS: Record<NetworkGlueKind, string> = {
  routeTableAssociation: "routes via",
  route: "routes",
  gatewayAttachment: "attaches",
  securityGroupRule: "connects",
  listener: "forwards",
  networkAclAssociation: "filtered by",
};

/** Sources whose outbound edge has a name the topology alone establishes. */
const SOURCE_VERBS: Partial<Record<ResourceType, string>> = {
  [ResourceType.ROUTE53_RECORD]: "resolves",
  [ResourceType.ROUTE53_ZONE]: "resolves",
  [ResourceType.CLOUDFRONT_DISTRIBUTION]: "forwards",
  [ResourceType.ELB_LOAD_BALANCER]: "routes",
};

/**
 * Targets an edge can be said to invoke. Narrower than the `compute` category: an edge to a
 * cluster is membership, a task definition is configuration, and an `SFN_STATE` is a
 * transition. Keep the three clouds in step.
 */
const INVOCABLE_TYPES = new Set<ResourceType>([
  ResourceType.LAMBDA_FUNCTION,
  ResourceType.ECS_SERVICE,
  ResourceType.EC2_INSTANCE,
  ResourceType.APPSYNC_API,
  ResourceType.SFN_STATE_MACHINE,
  ResourceType.GCP_CLOUD_FUNCTION,
  ResourceType.GCP_CLOUD_RUN_SERVICE,
  ResourceType.GCP_COMPUTE_INSTANCE,
  ResourceType.GCP_APP_ENGINE,
  ResourceType.AZURE_FUNCTION_APP,
  ResourceType.AZURE_APP_SERVICE,
  ResourceType.AZURE_CONTAINER_GROUP,
  // All three VM spellings: `azurerm_virtual_machine` is the generic one, and
  // omitting it while listing the Linux/Windows pair is exactly the "missing
  // entry" the note above says not to leave.
  ResourceType.AZURE_VIRTUAL_MACHINE,
  ResourceType.AZURE_LINUX_VM,
  ResourceType.AZURE_WINDOWS_VM,
]);

/** Stores you query rather than read or write wholesale. Used only as the
 * fallback verb when nothing classified the access. */
const QUERYABLE_TYPES = new Set<ResourceType>([
  ResourceType.RDS_INSTANCE,
  ResourceType.RDS_CLUSTER,
  ResourceType.REDSHIFT_CLUSTER,
  ResourceType.OPENSEARCH_DOMAIN,
]);

/** The label of the line `foldSupportingResources` draws from a watched card to
 * the topic its alarms notify. */
export const ALARM_LINE = "alarms";

export interface EdgeSemantics {
  kind: EdgeSemanticKind;
  /**
   * The relationship, named: `allows`, `publishes`, `writes`. Absent when the graph does
   * not establish one; never a filler such as "references".
   */
  verb?: string;
}

function isGrant(node: ResourceNode | undefined): boolean {
  return node != null && GRANT_TYPES.has(node.type);
}

function accessVerb(edge: ResourceEdge, target: ResourceNode | undefined): string | undefined {
  // The model's own label, where a parser or `analyzeAccessPatterns` derived
  // one from IAM actions or handler source. Rendered with the interpunct the
  // grammar uses for a compound verb.
  const classified = edge.label ? classifyLabel(edge.label) : null;
  if (classified === "read") return "reads";
  if (classified === "write") return "writes";
  if (classified === "read_write") return "reads · writes";
  if (target && QUERYABLE_TYPES.has(target.type)) return "queries";
  return undefined;
}

/** Whether a broker sits on this end of the edge. There is one set, not two:
 * "delivers to a consumer" and "is published into" are the same resources seen
 * from opposite ends, and which end is what decides the verb. */
function isBroker(node: ResourceNode | undefined): boolean {
  return node != null && MESSAGING_TYPES.has(node.type);
}

function asyncVerb(
  edge: ResourceEdge,
  source: ResourceNode | undefined,
  target: ResourceNode | undefined,
): string | undefined {
  // A topic feeding a queue is the fanout itself, not a plain publish.
  if (source?.type === ResourceType.SNS_TOPIC && target?.type === ResourceType.SQS_QUEUE) {
    return "fans out";
  }

  if (isBroker(target)) {
    // `analyzeAccessPatterns` flips a consumer to `reverse`: a λ that calls ReceiveMessage
    // does not publish. The verb's subject is `edge.source` (the λ), not the tail of the
    // drawn arrow, as in `accessVerb`.
    return edge.direction === "reverse" ? "consumes" : "publishes";
  }
  if (isBroker(source)) return "triggers";
  return undefined;
}

function syncVerb(
  edge: ResourceEdge,
  source: ResourceNode | undefined,
  target: ResourceNode | undefined,
): string | undefined {
  // FIRST, above `SOURCE_VERBS`: a dependency is a deployment ordering
  // constraint, not a call — the ARM parser mints one for every `dependsOn`,
  // and a NIC does not invoke the VM it is ordered before. Below the table it
  // would still have named a Route53/CloudFront/ELB-sourced dependency, which
  // no parser emits today but which contradicts the rule either way.
  if (edge.type === EdgeType.DEPENDENCY) return undefined;
  // Above `SOURCE_VERBS`: a distribution's CSP `connect-src` edge is the pages
  // it serves calling the target, not the distribution forwarding to it.
  if (edge.viaProperty === "connect-src") return "calls";
  if (edge.mayInvoke === false) return undefined;
  if (source) {
    const named = lookupByType(SOURCE_VERBS, source.type);
    if (named) return named;
  }
  return target && INVOCABLE_TYPES.has(target.type) ? "invokes" : undefined;
}

/**
 * Classify one edge into the drawn grammar.
 *
 * Endpoints are optional; a missing one falls back to `sync` with no verb.
 *
 * Grants are recognised from their endpoints, never from `EdgeType.IAM`: `cfnParser` mints
 * that type for the data-access edges it derives from IAM statements (a λ→DynamoDB edge
 * labelled `reads`), which belong to the data branch below.
 */
export function classifyEdgeSemantics(
  edge: ResourceEdge,
  source?: ResourceNode,
  target?: ResourceNode,
): EdgeSemantics {
  if (edge.type === EdgeType.CONTAINS) return { kind: "containment" };

  // First, above every other branch: `foldNetworkGlue` read this relationship from the
  // template, and the endpoint heuristics below would get it wrong.
  //
  // The kind stays `sync`, because the grammar has no structural kind. If one is added, it
  // should differ by dash, not by head.
  if (edge.viaFold) {
    return { kind: "sync", verb: edge.label ?? FOLD_VERBS[edge.viaFold] };
  }

  if (isGrant(source) || isGrant(target)) {
    return { kind: "grant", verb: "allows" };
  }

  const touchesBroker = isBroker(source) || isBroker(target);
  if (edge.type === EdgeType.EVENT_FLOW || touchesBroker) {
    return { kind: "async", verb: asyncVerb(edge, source, target) };
  }

  // Direction is what says which end is the store: `analyzeAccessPatterns`
  // flips a pure read to `reverse`, so a read from a table is still an edge
  // between a consumer and a store whichever way it was authored.
  const store = target != null && DATA_STORE_TYPES.has(target.type) ? target : undefined;
  const reverseStore = source != null && DATA_STORE_TYPES.has(source.type) ? source : undefined;
  if (store || reverseStore) {
    return { kind: "data", verb: accessVerb(edge, store ?? reverseStore) };
  }

  return { kind: "sync", verb: syncVerb(edge, source, target) };
}
