import {
  deriveFromCfnRule,
  deriveFromSnsSubscription,
  deriveFromTfRule,
} from "./eventFlows/aws.js";
import { deriveFromEventGridSubscription, deriveFromServiceBusRule } from "./eventFlows/azure.js";
import type { DeriveContext, DerivedEvent, Deriver } from "./eventFlows/context.js";
import {
  buildNeighborIndex,
  buildOutgoingIndex,
  soleNeighborOfType,
} from "./eventFlows/context.js";
import { deriveFromEventarcTrigger, deriveFromPubsubSubscription } from "./eventFlows/gcp.js";
import {
  resolveTfRef,
  scopedIdMatch,
  scopedTfRef,
  scopedTfRefsIn,
  stringValues,
} from "./eventFlows/refs.js";
import { addTo, pushTo } from "./multimap.js";
import type { ArchGraph, IacEngine, ResourceEdge, ResourceNode } from "./types.js";
import { EdgeType, hasGraphArrays, ResourceType } from "./types.js";

const SCHEMA_RESOURCE_TYPES = new Set(["AWS::EventSchemas::Schema", "aws_schemas_schema"]);

function schemaNameTail(name: string): string {
  const idx = Math.max(name.lastIndexOf("/"), name.lastIndexOf("@"));
  return idx === -1 ? name : name.slice(idx + 1);
}

function parseSchemaContent(raw: unknown): unknown | null {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Map schema-name tail -> parsed payload, for AWS::EventSchemas::Schema / aws_schemas_schema nodes. */
function buildSchemaByTail(nodes: ResourceNode[]): Map<string, unknown> {
  const byTail = new Map<string, unknown>();
  for (const node of nodes) {
    if (!SCHEMA_RESOURCE_TYPES.has(node.resourceType)) continue;
    const isCfn = node.resourceType === "AWS::EventSchemas::Schema";
    const rawName = isCfn ? node.attributes.SchemaName : node.attributes.name;
    const name = typeof rawName === "string" ? rawName : node.name;
    const content = parseSchemaContent(isCfn ? node.attributes.Content : node.attributes.content);
    if (content === null) continue;
    byTail.set(schemaNameTail(name), content);
  }
  return byTail;
}

/**
 * Derived event node id. A multi-stack bus id is `{Stack}/{Logical}`; keep that prefix in
 * front of `event:` so `groupByStack` puts the event in the bus's own stack.
 *
 * The event name is arbitrary user text, so a `/` in it is replaced (in the id only) or it
 * would read as a stack separator.
 */
function eventNodeId(busId: string | null, name: string): string {
  const safeName = name.replaceAll("/", ":");
  if (!busId) return `event:default:${safeName}`;
  const slashIdx = busId.lastIndexOf("/");
  if (slashIdx === -1) return `event:${busId}:${safeName}`;
  const stackPrefix = busId.slice(0, slashIdx);
  const busLeaf = busId.slice(slashIdx + 1);
  return `${stackPrefix}/event:${busLeaf}:${safeName}`;
}

/** Structural mirror of the backend's publish-fact shape (core cannot import backend). */
interface PublishAttr {
  api: string;
  eventName?: string;
  dynamic?: boolean;
  busRef?: string;
  payloadShape?: Record<string, unknown>;
}

interface PublishFact {
  fnId: string;
  eventName: string;
  busRef?: string;
  payloadShape?: Record<string, unknown>;
}

/** Collect valid publish facts (dynamic and nameless facts are unresolvable, skip). Read-only. */
function collectPublishFacts(nodes: ResourceNode[]): PublishFact[] {
  const facts: PublishFact[] = [];
  for (const node of nodes) {
    const publishes = node.attributes?.publishes;
    if (!Array.isArray(publishes)) continue;
    for (const raw of publishes) {
      if (raw == null || typeof raw !== "object") continue;
      const p = raw as Partial<PublishAttr>;
      if (p.dynamic === true) continue;
      if (typeof p.eventName !== "string" || p.eventName === "") continue;
      const payloadShape =
        p.payloadShape != null &&
        typeof p.payloadShape === "object" &&
        !Array.isArray(p.payloadShape)
          ? p.payloadShape
          : undefined;
      facts.push({
        fnId: node.id,
        eventName: p.eventName,
        busRef: typeof p.busRef === "string" ? p.busRef : undefined,
        payloadShape,
      });
    }
  }
  return facts;
}

interface ConsumeAttr {
  eventName?: string;
  payloadShape: Record<string, unknown>;
}

/**
 * One event's reachable consume facts, plus which nodes produced each shape. The owners
 * matter: identical shapes declared by different consumers are different answers, not a
 * tie.
 */
interface CandidateSet {
  candidates: ConsumeAttr[];
  ownersByKey: Map<string, Set<string>>;
}

/**
 * `attributes.consumes` per node id: payload shapes read off the handlers that receive an
 * event. In most codebases an event's fields are declared only there, as a type on the
 * consuming handler.
 */
function collectConsumeFacts(nodes: ResourceNode[]): Map<string, ConsumeAttr[]> {
  const byNode = new Map<string, ConsumeAttr[]>();
  for (const node of nodes) {
    const consumes = node.attributes?.consumes;
    if (!Array.isArray(consumes)) continue;
    const facts: ConsumeAttr[] = [];
    for (const raw of consumes) {
      if (raw == null || typeof raw !== "object") continue;
      const c = raw as Partial<ConsumeAttr>;
      // A fact with no usable shape is not a payload, whatever else it carries.
      if (c.payloadShape == null || typeof c.payloadShape !== "object") continue;
      if (Array.isArray(c.payloadShape)) continue;
      facts.push({
        eventName: typeof c.eventName === "string" ? c.eventName : undefined,
        payloadShape: c.payloadShape,
      });
    }
    if (facts.length > 0) byNode.set(node.id, facts);
  }
  return byNode;
}

/**
 * Every consume fact reachable from one event's targets, then one hop past any target that
 * declares nothing itself. The hop covers EventBridge -> SQS -> Lambda, where the queue is
 * the target.
 *
 * `counted` stops a node's facts being taken twice. `neighbors` is undirected, so a hop can
 * land on a producer of the queue, and the caller still has to check what a fact claims.
 */
function consumerCandidatesFor(
  targets: Set<string>,
  consumeFacts: Map<string, ConsumeAttr[]>,
  neighbors: Map<string, Set<string>>,
): CandidateSet {
  const counted = new Set<string>();
  const out: ConsumeAttr[] = [];
  // Recorded BEFORE the content dedupe below. Two nodes declaring a
  // byte-identical shape collapse to one candidate, and an owner set built
  // after that would forget the one that lost the tie — which is precisely the
  // node that might also be reachable from another event.
  const ownersByKey = new Map<string, Set<string>>();
  const take = (id: string): boolean => {
    if (counted.has(id)) return false;
    const facts = consumeFacts.get(id);
    if (!facts) return false;
    counted.add(id);
    for (const f of facts) {
      const key = consumeKey(f);
      addTo(ownersByKey, key, id);
    }
    out.push(...facts);
    return true;
  };
  for (const target of targets) {
    if (take(target)) continue;
    // Known: whether a fact-declaring target is also expanded depends on its position in
    // `Targets`, because a sibling's hop can count it first. Do not skip the expansion: a
    // handler tagged with this event's name one hop behind such a target would stop being a
    // candidate. Expanding every target makes many events lose their payload.
    for (const hop of neighbors.get(target) ?? []) take(hop);
  }
  // A handler annotated on both its const and its parameter reports one shape
  // twice; counting that as two candidates would refuse a case that is not
  // ambiguous at all. Deduped by CONTENT, which is why everything downstream
  // must count by content too — see `consumeKey`.
  const seenKeys = new Set<string>();
  const candidates = out.filter((c) => {
    const key = consumeKey(c);
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });
  return { candidates, ownersByKey };
}

/**
 * Identity of a consume fact for counting: its content, never the object. Two handlers
 * unpacking the same interface produce equal facts as different objects, and an identity
 * key would make the label depend on edge order.
 */
function consumeKey(c: ConsumeAttr): string {
  return JSON.stringify([c.eventName ?? null, c.payloadShape]);
}

/**
 * Consumer-declared payloads per event node id.
 *
 * Resolved for every event at once: an untagged shape reachable from two events describes
 * at most one of them, so it must label neither, and per-event resolution cannot see that.
 */
function resolveConsumerPayloads(
  entries: Array<{ id: string; name: string; targets: Set<string> }>,
  consumeFacts: Map<string, ConsumeAttr[]>,
  neighbors: Map<string, Set<string>>,
): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  if (consumeFacts.size === 0) return out;

  const found = entries.map((entry) => ({
    ...entry,
    ...consumerCandidatesFor(entry.targets, consumeFacts, neighbors),
  }));
  // How many events each declaring node is reachable from, not how many events reach its
  // shape. Seven handlers that each unpack `{ eventId: string }` behind their own rule are
  // seven clear answers; only one node reachable from two events is ambiguous.
  const eventsPerOwner = new Map<string, number>();
  for (const { ownersByKey } of found) {
    // Dedupe per event, so an owner declaring several shapes counts once. No test can
    // observe this: such an event has at least two candidates and the `sole` check refuses
    // it first.
    const reached = new Set<string>();
    for (const owners of ownersByKey.values()) {
      for (const owner of owners) reached.add(owner);
    }
    for (const owner of reached) {
      eventsPerOwner.set(owner, (eventsPerOwner.get(owner) ?? 0) + 1);
    }
  }

  for (const { id, name, candidates, ownersByKey } of found) {
    const named = candidates.filter((c) => c.eventName === name);
    // A tag naming this event wins outright, with no exclusivity count. Two buses that both
    // carry `OrderPlaced` are two entries, and a handler tagged `OrderPlaced` and reachable
    // from both labels both, since the tag names the event type.
    //
    // Exactly one: two contradictory tags fall through and fail the sole-candidate check
    // below.
    if (named.length === 1) {
      out.set(id, named[0].payloadShape);
      continue;
    }
    const sole = candidates.length === 1 ? candidates[0] : undefined;
    if (!sole) continue;
    // Only an untagged sole shape can stand in; one naming a different event describes
    // something else.
    //
    // That gives up on a rule with a synthetic name ("source: com.acme.orders"), which no
    // handler's tag matches. Do not gate on `attributes.detailType` to recover it: only the
    // EventBridge derivations stamp it, so every other provider would be mislabelled.
    if (sole.eventName !== undefined) continue;
    // And every node that declared this shape for this event has to be reached
    // by THIS event alone. All of them, not just the one that survived the
    // content dedupe: a node whose shape was deduped away still describes
    // whatever else reaches it.
    let exclusive = true;
    // The `?? []` is a type-level fallback that cannot fire: `candidates` is
    // `out` deduped by this very key, so a sole candidate means `ownersByKey`
    // holds exactly this key, non-empty. Kept because the lookup is nullable by
    // type, not because anything reaches the empty arm.
    for (const owner of ownersByKey.get(consumeKey(sole)) ?? []) {
      if (eventsPerOwner.get(owner) !== 1) exclusive = false;
    }
    if (!exclusive) continue;
    // Accepted: the hop can reach a Lambda that writes to the queue and carries a shape for
    // some other event. Narrowing the hop to consumer-directed edges is the fix if it
    // matters.
    out.set(id, sole.payloadShape);
  }
  return out;
}

/** AWS services that put their own events on the default bus, and the
 * resource that emits them. A rule matching `source: aws.ecs` subscribes to
 * every cluster's task and container state changes, so the cluster is the
 * event's producer even though no IaC names it as one. */
const AWS_SOURCE_EMITTERS: ReadonlyMap<string, ResourceType> = new Map([
  ["aws.ecs", ResourceType.ECS_CLUSTER],
]);

const BUS_NODE_TYPES = new Set<ResourceType>([
  ResourceType.EVENTBRIDGE_BUS,
  ResourceType.SNS_TOPIC,
  ResourceType.GCP_PUBSUB_TOPIC,
]);

/**
 * Provider for a producer-derived event node, mirroring how consumer
 * derivations label DerivedEvents (GCP topics -> "gcp", Azure -> "azure",
 * everything else / no bus -> "aws").
 */
function derivedProviderOf(busNode: ResourceNode | undefined): "aws" | "gcp" | "azure" {
  if (!busNode) return "aws";
  if (busNode.type === ResourceType.GCP_PUBSUB_TOPIC) return "gcp";
  if (busNode.provider === "azurerm" || busNode.provider === "azure") return "azure";
  return "aws";
}

const isBus = (node: ResourceNode) => BUS_NODE_TYPES.has(node.type);

/** The one bus a rule means by `ref`: the one its template names so, else the
 * one whose card is titled so. A title may be a declared name instead, so it
 * must not stand in the way of a real name. Null when two would do. */
function busNamed(ref: string, buses: readonly ResourceNode[]): string | null {
  const ownName = ({ attributes }: ResourceNode) => attributes.Name ?? attributes.name;
  const named = buses.filter((bus) => ownName(bus) === ref);
  const found = named.length > 0 ? named : buses.filter((bus) => bus.name === ref);
  return found.length === 1 ? found[0].id : null;
}

/**
 * Resolve a publish fact's busRef to a node id: a scoped id match first, accepted only when
 * that node is a bus or topic, then a unique name match (`busNamed`). Two same-named buses,
 * or no match, resolve to null, and the caller falls back to a name-only join.
 */
function resolveBusRef(
  busRef: string,
  ownerId: string,
  nodeIds: Set<string>,
  nodesById: Map<string, ResourceNode>,
): string | null {
  const idMatch = scopedIdMatch(busRef, ownerId, nodeIds);
  if (idMatch) {
    const idMatchNode = nodesById.get(idMatch);
    if (idMatchNode && BUS_NODE_TYPES.has(idMatchNode.type)) return idMatch;
  }
  return busNamed(busRef, [...nodesById.values()].filter(isBus));
}

interface EventEntry {
  node: ResourceNode;
  targets: Set<string>;
  busId: string | null;
  derivedFrom: string[];
  producerIds: Set<string>;
  /** AWS resources inferred to emit the event from its `aws.*` source. They
   * draw producer edges but vote on the engine only when nothing else does. */
  emitterIds: Set<string>;
  unconsumed: boolean;
}

function newEventEntry(
  id: string,
  name: string,
  provider: ResourceNode["provider"],
  attributes: Record<string, unknown>,
  busId: string | null,
  unconsumed: boolean,
): EventEntry {
  return {
    node: {
      id,
      type: ResourceType.EVENT_TYPE,
      provider,
      name,
      resourceType: "arcsync:event",
      attributes: { ...attributes, derivedFrom: [] as string[] },
    },
    targets: new Set(),
    busId,
    derivedFrom: [],
    producerIds: new Set(),
    emitterIds: new Set(),
    unconsumed,
  };
}

/**
 * Which engine a derived event belongs to: its bus's engine when the bus has one, else the
 * single engine its producers and consumers agree on, else unset.
 *
 * `groupByEngine` only sweeps nodes with an `.engine`. Without one the event sits outside
 * the engine containers, and dagre places it past the container's full width instead of
 * beside its neighbours.
 *
 * The bus outranks the vote because the bus id's stack prefix already puts the event in
 * that stack. A different engine from the vote would make the stack's children disagree,
 * and `groupByEngine` would then leave the whole stack out of every engine box.
 *
 * A neighbour with no `engine` is ignored, not a disagreement. `absorbed` ids are skipped,
 * because this pass deletes them: one could brand the event with a removed node's engine or
 * veto a real one.
 */
function resolveEventEngine(
  entry: EventEntry,
  nodesById: Map<string, ResourceNode>,
  absorbed: ReadonlySet<string>,
): IacEngine | undefined {
  const busEngine = entry.busId ? nodesById.get(entry.busId)?.engine : undefined;
  if (busEngine) return busEngine;
  const voted = voteEngine([...entry.targets, ...entry.producerIds], nodesById, absorbed);
  if (voted !== null) return voted;
  return voteEngine(entry.emitterIds, nodesById, absorbed) ?? undefined;
}

/** The engine the voters agree on; `undefined` when they disagree, `null`
 * when none of them carries one. */
function voteEngine(
  ids: Iterable<string>,
  nodesById: Map<string, ResourceNode>,
  absorbed: ReadonlySet<string>,
): IacEngine | undefined | null {
  let engine: IacEngine | null = null;
  for (const id of ids) {
    if (absorbed.has(id)) continue;
    const candidate = nodesById.get(id)?.engine;
    if (!candidate) continue;
    if (engine === null) engine = candidate;
    else if (engine !== candidate) return undefined;
  }
  return engine;
}

/** Which deriver reads a consumer node, by the resource type each parser emits. */
const DERIVER_BY_TYPE: ReadonlyMap<string, Deriver> = new Map<string, Deriver>([
  ["AWS::Events::Rule", deriveFromCfnRule],
  ["aws_cloudwatch_event_rule", deriveFromTfRule],
  ["aws:cloudwatch/eventRule:EventRule", deriveFromTfRule],
  ["AWS::SNS::Subscription", deriveFromSnsSubscription],
  ["aws_sns_topic_subscription", deriveFromSnsSubscription],
  ["aws:sns/topicSubscription:TopicSubscription", deriveFromSnsSubscription],
  ["google_pubsub_subscription", deriveFromPubsubSubscription],
  ["google_eventarc_trigger", deriveFromEventarcTrigger],
  ["azurerm_eventgrid_event_subscription", deriveFromEventGridSubscription],
  ["azurerm_servicebus_subscription_rule", deriveFromServiceBusRule],
  ["Microsoft.ServiceBus/namespaces/topics/subscriptions/rules", deriveFromServiceBusRule],
]);

/** ARM nests an Event Grid subscription under its scope, so its type is a family.
 * `unknown` because a stored graph can predate the parser guard that keeps a
 * Type-less CloudFormation resource out (#1434). */
function deriverFor(resourceType: unknown): Deriver | undefined {
  if (typeof resourceType !== "string") return undefined;
  const exact = DERIVER_BY_TYPE.get(resourceType);
  if (exact) return exact;
  return resourceType.startsWith("Microsoft.EventGrid/") &&
    resourceType.endsWith("/eventSubscriptions")
    ? deriveFromEventGridSubscription
    : undefined;
}

/** Resource types an `aws_cloudwatch_event_target` references that are never what it invokes. */
const NON_TARGET_TYPES = new Set([ResourceType.IAM_ROLE, ResourceType.EVENTBRIDGE_RULE]);

/** An `arn` the parser may have followed into another module: a `var.*` or `module.*` reference. */
const THROUGH_MODULE = /\$\{\s*(?:var|module)\./;

/** A reference this pass cannot follow but the parser did: a variable, module output or local. */
const INDIRECT = /\$\{\s*(?:var|module|local)\./;

/**
 * Target attributes whose indirect values do not stop the fallback: the rule, role and bus
 * are taken out below, and the rest are not resources. Any other attribute (`depends_on`, a
 * DLQ, an input) can reach another resource through a module just as `arn` does.
 */
const ACCOUNTED_FOR = new Set([
  "rule",
  "role_arn",
  "event_bus_name",
  "count",
  "for_each",
  "target_id",
  "input_path",
  "retry_policy",
  "region",
  "force_destroy",
]);

/**
 * What a Terraform `aws_cloudwatch_event_target` invokes: its `arn` when that names a node
 * directly. When it is a `var.*` or a `module.*` output, the references the target itself
 * makes, minus the rule, its bus, the role and whatever its other attributes name directly.
 * One left is the target. Two left, or another indirect attribute (`ACCOUNTED_FOR`), and
 * nothing is guessed. A literal ARN names something outside the upload.
 */
function tfTargetIds(
  target: ResourceNode,
  ruleId: string,
  nodeIds: Set<string>,
  outRefs: Map<string, Set<string>>,
  nodesById: Map<string, ResourceNode>,
): string[] {
  const { arn, ...rest } = target.attributes;
  const direct = scopedTfRef(arn, target.id, nodeIds);
  if (direct) return [direct];
  if (typeof arn !== "string" || !THROUGH_MODULE.test(arn)) return [];
  const others = Object.entries(rest).filter(([key]) => !ACCOUNTED_FOR.has(key));
  if (INDIRECT.test(JSON.stringify(others))) return [];
  const excluded = scopedTfRefsIn(rest, target.id, nodeIds);
  excluded.add(ruleId);
  // A bus a module passes in reaches the rule too, through the same variable.
  for (const id of outRefs.get(ruleId) ?? []) {
    if (nodesById.get(id)?.type === ResourceType.EVENTBRIDGE_BUS) excluded.add(id);
  }
  const left = [...(outRefs.get(target.id) ?? [])].filter((id) => {
    const type = nodesById.get(id)?.type;
    return !excluded.has(id) && !(type && NON_TARGET_TYPES.has(type));
  });
  return left.length === 1 ? left : [];
}

/**
 * Display-time pass: lift EventBridge patterns, SNS filter policies, Pub/Sub filters,
 * Eventarc criteria, Event Grid event types and Service Bus rule filters into event nodes,
 * one per event type per bus or topic. The rule or subscription node is absorbed, and its
 * edges become bus -> event -> consumer EVENT_FLOW edges. Pure; returns the input unchanged
 * when nothing is derivable.
 */
export function extractEventFlows(graph: ArchGraph): ArchGraph {
  if (!hasGraphArrays(graph)) return graph;
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const neighbors = buildNeighborIndex(graph.edges);
  const outRefs = buildOutgoingIndex(graph.edges);
  const containsParent = new Map<string, string>();
  for (const e of graph.edges) {
    if (e.type === EdgeType.CONTAINS) containsParent.set(e.target, e.source);
  }
  const nodesById = new Map<string, ResourceNode>();
  for (const node of graph.nodes) nodesById.set(node.id, node);
  const subTopicOf = (subId: string): string | null => {
    const subNode = nodesById.get(subId);
    if (subNode && subNode.resourceType === "azurerm_servicebus_subscription") {
      return resolveTfRef(subNode.attributes.topic_id);
    }
    return containsParent.get(subId) ?? null;
  };
  const pubsubTopics = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.type === ResourceType.GCP_PUBSUB_TOPIC) {
      pubsubTopics.set(node.name, node.id);
      pubsubTopics.set(node.id, node.id);
    }
  }
  const eventBuses = graph.nodes.filter((n) => n.type === ResourceType.EVENTBRIDGE_BUS);
  const derived: DerivedEvent[] = [];

  const targetsByRule = new Map<string, { targetIds: string[]; absorbedIds: string[] }>();
  const ruleEntry = (ruleId: string) => {
    let entry = targetsByRule.get(ruleId);
    if (!entry) {
      entry = { targetIds: [], absorbedIds: [] };
      targetsByRule.set(ruleId, entry);
    }
    return entry;
  };
  for (const node of graph.nodes) {
    if (node.resourceType === "aws_cloudwatch_event_target") {
      const ruleId =
        scopedTfRef(node.attributes.rule, node.id, nodeIds) ??
        soleNeighborOfType(node.id, ResourceType.EVENTBRIDGE_RULE, neighbors, nodesById);
      if (!ruleId) continue;
      const entry = ruleEntry(ruleId);
      entry.absorbedIds.push(node.id);
      entry.targetIds.push(...tfTargetIds(node, ruleId, nodeIds, outRefs, nodesById));
    }
    if (node.resourceType === "aws:cloudwatch/eventTarget:EventTarget") {
      const ruleId = soleNeighborOfType(
        node.id,
        ResourceType.EVENTBRIDGE_RULE,
        neighbors,
        nodesById,
      );
      if (!ruleId) continue;
      const entry = ruleEntry(ruleId);
      entry.absorbedIds.push(node.id);
      const arnRef = typeof node.attributes.arn === "string" ? node.attributes.arn : null;
      if (arnRef && nodeIds.has(arnRef)) entry.targetIds.push(arnRef);
      else {
        for (const nb of neighbors.get(node.id) ?? []) {
          if (nb !== ruleId) entry.targetIds.push(nb);
        }
      }
    }
  }

  const ctx: DeriveContext = {
    nodeIds,
    neighbors,
    nodesById,
    targetsByRule,
    eventBusNamed: (name) => busNamed(name, eventBuses),
    pubsubTopics,
    containsParent,
    subTopicOf,
  };
  for (const node of graph.nodes) {
    const derive = deriverFor(node.resourceType);
    if (derive) derived.push(...derive(node, ctx));
  }

  const publishFacts = collectPublishFacts(graph.nodes);
  if (derived.length === 0 && publishFacts.length === 0) return graph;

  const schemaByTail = buildSchemaByTail(graph.nodes);
  const consumeFacts = collectConsumeFacts(graph.nodes);

  const emittersByType = new Map<ResourceType, string[]>();
  const emittersOf = (type: ResourceType): string[] => {
    let ids = emittersByType.get(type);
    if (!ids) {
      ids = graph.nodes.filter((n) => n.type === type).map((n) => n.id);
      emittersByType.set(type, ids);
    }
    return ids;
  };

  // Merge by event node id; absorb plumbing nodes.
  const events = new Map<string, EventEntry>();
  const absorbed = new Set<string>();
  for (const d of derived) {
    for (const id of d.absorbedIds) absorbed.add(id);
    const eventId = eventNodeId(d.busId, d.idName ?? d.name);
    let entry = events.get(eventId);
    if (!entry) {
      // First derivation for this event id decides the provider.
      entry = newEventEntry(eventId, d.name, d.provider, d.attributes, d.busId, false);
      events.set(eventId, entry);
    }
    for (const t of d.targets) entry.targets.add(t);
    entry.derivedFrom.push(d.derivedFrom);
    // Per derivation, not per merged entry: only the first derivation's
    // attributes survive the merge. A source-named event reads its own source,
    // since each sibling split off a multi-source rule keeps the whole pattern.
    const own = d.attributes.source;
    const pattern = d.attributes.pattern as Record<string, unknown> | undefined;
    const sources = typeof own === "string" ? [own] : (stringValues(pattern?.source) ?? []);
    for (const source of sources) {
      const emitterType = AWS_SOURCE_EMITTERS.get(source);
      if (!emitterType) continue;
      for (const id of emittersOf(emitterType)) entry.emitterIds.add(id);
    }
  }

  // Same-named events for the busless single-candidate scan below, kept in
  // step as producer facts add entries, so each fact does not rescan the map.
  const sameName = new Map<string, EventEntry[]>();
  const indexByName = (e: EventEntry) => pushTo(sameName, e.node.name, e);
  for (const e of events.values()) indexByName(e);

  // Producer pass: join publish facts to existing events by bus and name, or by name alone
  // when the busRef is absent or unresolved and exactly one event has that name. No match
  // creates an "unconsumed" event; an ambiguous name derives nothing.
  //
  // Bus-resolved facts go first, so a busless fact with the same name finds the bus-keyed
  // entry instead of creating a second "event:default:" one.
  const withResolvedBus = publishFacts.map((fact) => ({
    fact,
    resolvedBusId: fact.busRef ? resolveBusRef(fact.busRef, fact.fnId, nodeIds, nodesById) : null,
  }));
  const orderedFacts = [
    ...withResolvedBus.filter((f) => f.resolvedBusId),
    ...withResolvedBus.filter((f) => !f.resolvedBusId),
  ];

  for (const { fact, resolvedBusId } of orderedFacts) {
    let entry: EventEntry | undefined;
    let joinBusId: string | null = resolvedBusId;
    if (resolvedBusId) {
      entry = events.get(eventNodeId(resolvedBusId, fact.eventName));
    } else {
      const candidates = sameName.get(fact.eventName) ?? [];
      if (candidates.length > 1) continue;
      if (candidates.length === 1) {
        entry = candidates[0];
        joinBusId = entry.busId;
      } else {
        joinBusId = null;
      }
    }

    if (!entry) {
      const eventId = eventNodeId(joinBusId, fact.eventName);
      entry = newEventEntry(
        eventId,
        fact.eventName,
        derivedProviderOf(joinBusId ? nodesById.get(joinBusId) : undefined),
        { eventType: fact.eventName, unconsumed: true },
        joinBusId,
        true,
      );
      events.set(eventId, entry);
      indexByName(entry);
    }

    entry.producerIds.add(fact.fnId);
    if (fact.payloadShape) {
      const detailType = entry.node.attributes.detailType;
      const schemaWins = typeof detailType === "string" && schemaByTail.has(detailType);
      if (!schemaWins) entry.node.attributes.payload = fact.payloadShape;
    }
  }

  const nodes = graph.nodes.filter((n) => !absorbed.has(n.id));
  const edges: ResourceEdge[] = graph.edges.filter(
    (e) => !absorbed.has(e.source) && !absorbed.has(e.target),
  );
  // Resolved for every event before the loop: whether an untagged shape may
  // label THIS event depends on how many OTHER events also reach it.
  const consumerPayloads = resolveConsumerPayloads(
    [...events.values()].map((e) => ({ id: e.node.id, name: e.node.name, targets: e.targets })),
    consumeFacts,
    neighbors,
  );
  let counter = 0;
  const flow = (source: string, target: string) => {
    counter++;
    edges.push({ id: `event-flow-${counter}`, source, target, type: EdgeType.EVENT_FLOW });
  };
  for (const entry of events.values()) {
    entry.node.attributes.derivedFrom = entry.derivedFrom;
    const detailType = entry.node.attributes.detailType;
    if (typeof detailType === "string" && schemaByTail.has(detailType)) {
      entry.node.attributes.schema = schemaByTail.get(detailType);
    }
    // Last resort, and deliberately so. A registry schema is declared; a
    // producer's shape is what actually gets sent; a consumer's type is only
    // what one reader expects to receive. It is also, for most codebases, the
    // only one of the three that exists.
    if (entry.node.attributes.payload === undefined && entry.node.attributes.schema === undefined) {
      const consumed = consumerPayloads.get(entry.node.id);
      if (consumed) entry.node.attributes.payload = consumed;
    }
    const engine = resolveEventEngine(entry, nodesById, absorbed);
    if (engine) entry.node.engine = engine;
    nodes.push(entry.node);
    if (entry.busId) {
      if (entry.unconsumed) flow(entry.node.id, entry.busId);
      else flow(entry.busId, entry.node.id);
    }
    for (const target of entry.targets) {
      if (!absorbed.has(target)) flow(entry.node.id, target);
    }
    for (const producerId of new Set([...entry.producerIds, ...entry.emitterIds])) {
      if (!absorbed.has(producerId)) flow(producerId, entry.node.id);
    }
  }

  return { ...graph, nodes, edges };
}
