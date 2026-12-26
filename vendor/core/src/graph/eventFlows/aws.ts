/**
 * AWS event derivations: EventBridge rules (CloudFormation and Terraform
 * spellings) and SNS subscription filter policies.
 */

import type { ResourceNode } from "../types.js";
import { ResourceType } from "../types.js";
import type { DeriveContext, DerivedEvent } from "./context.js";
import { consumersOf, soleNeighborOfType } from "./context.js";
import { parsePattern, scopedCfnRef, scopedTfRef, scopedTfRefsIn, stringValues } from "./refs.js";

type RuleEventBase = Omit<DerivedEvent, "name" | "attributes">;

/**
 * A pattern value Terraform leaves as an unevaluated expression
 * (`${each.value.detail_type}`, `${var.event_source}`): it names no event, so
 * the node takes the rule's name instead of showing the expression.
 */
function isUnresolved(value: string): boolean {
  return value.includes("${");
}

function eventsFromRulePattern(
  pattern: Record<string, unknown>,
  base: RuleEventBase,
  ruleName: string,
): DerivedEvent[] {
  // Keyed by the rule's id, not its label: two folders' `each` rules on the
  // default bus would otherwise share `event:default:each (dynamic)`.
  const dynamic = { name: `${ruleName} (dynamic)`, idName: `${base.derivedFrom} (dynamic)` };
  const detailTypes = stringValues(pattern["detail-type"]);
  if (detailTypes) {
    return detailTypes.map((dt) => ({
      ...base,
      ...(isUnresolved(dt) ? dynamic : { name: dt }),
      attributes: { detailType: dt, pattern },
    }));
  }
  const sources = stringValues(pattern.source);
  if (sources) {
    return sources.map((s) => ({
      ...base,
      ...(isUnresolved(s) ? dynamic : { name: `source: ${s}` }),
      attributes: { source: s, pattern },
    }));
  }
  return [{ ...base, name: `${ruleName} pattern`, attributes: { pattern } }];
}

export function deriveFromCfnRule(
  rule: ResourceNode,
  { nodeIds, eventBusNamed }: DeriveContext,
): DerivedEvent[] {
  const attrs = rule.attributes;
  const pattern = parsePattern(attrs.EventPattern);
  if (!pattern) return [];
  const busId =
    scopedCfnRef(attrs.EventBusName, rule.id, nodeIds) ??
    (typeof attrs.EventBusName === "string" ? eventBusNamed(attrs.EventBusName) : null);
  const targets: string[] = [];
  if (Array.isArray(attrs.Targets)) {
    for (const t of attrs.Targets) {
      const id = scopedCfnRef((t as Record<string, unknown>)?.Arn, rule.id, nodeIds);
      if (id) targets.push(id);
    }
  }
  return eventsFromRulePattern(
    pattern,
    { busId, targets, absorbedIds: [rule.id], derivedFrom: rule.id, provider: "aws" },
    rule.name,
  );
}

export function deriveFromTfRule(
  rule: ResourceNode,
  { nodeIds, targetsByRule, eventBusNamed, neighbors, nodesById }: DeriveContext,
): DerivedEvent[] {
  const pattern = parsePattern(rule.attributes.event_pattern ?? rule.attributes.eventPattern);
  if (!pattern) return [];
  const busAttr = rule.attributes.event_bus_name ?? rule.attributes.eventBusName;
  const isPulumi = rule.resourceType === "aws:cloudwatch/eventRule:EventRule";
  let busId = scopedTfRef(busAttr, rule.id, nodeIds);
  if (!busId && typeof busAttr === "string") busId = eventBusNamed(busAttr);
  // A Pulumi rule's bus is an edge, not text. A Terraform rule's is text that
  // may run through a module input; with no `event_bus_name` it is the
  // default bus, so its edges are only read when the attribute is there.
  if (!busId && (isPulumi || busAttr !== undefined)) {
    busId = soleNeighborOfType(rule.id, ResourceType.EVENTBRIDGE_BUS, neighbors, nodesById);
  }
  const linked = targetsByRule.get(rule.id) ?? { targetIds: [], absorbedIds: [] };
  return eventsFromRulePattern(
    pattern,
    {
      busId,
      targets: linked.targetIds,
      absorbedIds: [rule.id, ...linked.absorbedIds],
      derivedFrom: rule.id,
      provider: "aws",
    },
    rule.name,
  );
}

const SNS_ENDPOINT_TYPES: ReadonlySet<ResourceType | undefined> = new Set([
  ResourceType.SQS_QUEUE,
  ResourceType.LAMBDA_FUNCTION,
]);

export function deriveFromSnsSubscription(
  sub: ResourceNode,
  { nodeIds, neighbors, nodesById }: DeriveContext,
): DerivedEvent[] {
  const isCfn = sub.resourceType === "AWS::SNS::Subscription";
  const isPulumi = sub.resourceType === "aws:sns/topicSubscription:TopicSubscription";
  const rawPolicy = isCfn
    ? sub.attributes.FilterPolicy
    : (sub.attributes.filter_policy ?? sub.attributes.filterPolicy);
  const policy = parsePattern(rawPolicy);
  if (!policy || Object.keys(policy).length === 0) return [];
  const { attributes } = sub;
  // Pulumi's topic and endpoint are edges, not text. Terraform's may be: a
  // reference through a module output, an input or `each.value` names nothing
  // here, and the parser has already drawn what it leads to.
  const busId = isCfn
    ? scopedCfnRef(attributes.TopicArn, sub.id, nodeIds)
    : (scopedTfRef(attributes.topic_arn ?? attributes.topic, sub.id, nodeIds) ??
      soleNeighborOfType(sub.id, ResourceType.SNS_TOPIC, neighbors, nodesById));
  const endpoint = isCfn
    ? scopedCfnRef(attributes.Endpoint, sub.id, nodeIds)
    : scopedTfRef(attributes.endpoint, sub.id, nodeIds);
  const linkedEndpoints = () => {
    if (isCfn) return [];
    const { endpoint: written, redrive_policy: redrive } = attributes;
    if (!isPulumi && typeof written === "string" && !written.includes("${")) return [];
    const deadLetters = scopedTfRefsIn(redrive, sub.id, nodeIds);
    // A dead-letter queue named through a module or variable is one of the
    // linked queues, but nothing says which.
    if (redrive != null && deadLetters.size === 0) return [];
    const others = consumersOf(sub.id, new Set([sub.id, busId, ...deadLetters]), neighbors);
    // One block with `for_each` is one subscription per key, each its own endpoint.
    return others.length === 1 || attributes.for_each !== undefined
      ? others.filter((id) => isPulumi || SNS_ENDPOINT_TYPES.has(nodesById.get(id)?.type))
      : [];
  };
  const targets = endpoint ? [endpoint] : linkedEndpoints();
  const base = {
    busId,
    targets,
    absorbedIds: [sub.id],
    derivedFrom: sub.id,
    provider: "aws" as const,
  };

  const keys = Object.keys(policy);
  const soleValues = keys.length === 1 ? stringValues(policy[keys[0]]) : null;
  if (soleValues) {
    return soleValues.map((v) => ({ ...base, name: v, attributes: { filterPolicy: policy } }));
  }
  return [{ ...base, name: `${sub.name} filter`, attributes: { filterPolicy: policy } }];
}
