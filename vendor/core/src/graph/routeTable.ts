import { resolveContainment } from "./containment.js";
import { NODE_WIDTH } from "./edgeGeometry.js";
import { createEdgeIdMinter } from "./edgeIds.js";
import { addTo, pushTo } from "./multimap.js";
import { PERMISSION_RESOURCE_TYPES } from "./permissionTypes.js";
import { API_TYPES, protocolLabelFor, STAGE_RESOURCE_TYPES, stageNameOf } from "./stageTypes.js";
import type {
  ArchGraph,
  ResourceEdge,
  ResourceNode,
  RouteAuthorizer,
  RouteEdgeSummary,
  RouteGroup,
  RouteTable,
  RouteTableRow,
} from "./types.js";
import { EdgeType, hasGraphArrays, ResourceType } from "./types.js";

export const ROUTE_TABLE_WIDTH = 320;

/** Header-band typography, read by BOTH renderers — the canvas builders in
 * `packages/frontend/src/lib/routeTableNode.ts` and the thumbnail in
 * `packages/backend/src/lib/base/diagramImage.ts`. The two already shared
 * geometry through this module but each carried its own font sizes, which is
 * exactly where they drift; keeping the sizes here means they cannot. */
export const ROUTE_TABLE_HEADER_PAD_Y = 14;
export const ROUTE_TABLE_NAME_FONT = 17;
export const ROUTE_TABLE_HEADER_GAP = 7;
export const ROUTE_TABLE_CHIP_FONT = 12;
export const ROUTE_TABLE_PILL_FONT = 11;
export const ROUTE_TABLE_PILL_PAD_X = 6;
export const ROUTE_TABLE_ICON_SIZE = 28;
export const ROUTE_TABLE_HEADER_INSET = 14;
export const ROUTE_TABLE_ICON_GAP = 10;

/**
 * Fixed slot the right-anchored group count is laid out in, which the name's truncation
 * budget reserves. Fixed rather than measured because `toggleAllBox` puts the expand-all
 * caret immediately left of it, and core has no font metrics to hit-test a measured one.
 * 76px clears "999 groups" at ROUTE_TABLE_CHIP_FONT.
 */
export const ROUTE_TABLE_COUNT_SLOT_W = 76;

/** The header's expand/collapse-all caret: box width, and the gap between it
 * and the count slot to its right. */
export const ROUTE_TABLE_TOGGLE_ALL_W = 18;
export const ROUTE_TABLE_TOGGLE_ALL_GAP = 8;

/** Derived from the band's own contents rather than hardcoded, so a header
 * that no longer fits its text is a wrong constant here instead of a silent
 * clip at draw time. Everything else — `visibleEntries`, `entryAt`,
 * `expandedTableHeight`, edge anchors, the reserved `size.height` — derives
 * from THIS, so they all follow a change automatically. */
export const ROUTE_TABLE_HEADER_H =
  ROUTE_TABLE_HEADER_PAD_Y * 2 +
  ROUTE_TABLE_NAME_FONT +
  ROUTE_TABLE_HEADER_GAP +
  ROUTE_TABLE_CHIP_FONT;

export const ROUTE_TABLE_ROW_H = 34;
export const ROUTE_TABLE_TARGET_GAP = 120;
/** Horizontal room a table reserves for one λ in its post-layout column.
 * Derived, not restated: a column member is drawn as an ordinary NODE_WIDTH
 * card, so a hardcoded copy here means the reservation stops covering the
 * column the moment the card's width moves — which is exactly what left a
 * placed λ hanging 88px out of its own table's reserved band. */
export const ROUTE_TABLE_TARGET_WIDTH = NODE_WIDTH;
/** Height a route-target λ chip renders/reserves at, in a table's column.
 * Strictly less than ROUTE_TABLE_TARGET_PITCH (the column's slot pitch, which is
 * derived from this) so consecutive chips can never overlap, without needing a
 * dynamic de-overlap pass over the column itself. Still expressed relative to
 * ROUTE_TABLE_ROW_H so a chip keeps reading as row-sized beside the table.
 * See `routeTargetIds`. */
export const ROUTE_TABLE_TARGET_CHIP_H = ROUTE_TABLE_ROW_H - 2;

/**
 * Vertical pitch of a table's post-layout λ column: one slot per distinct placed target
 * (see `placeRouteTargets`), never one per row. The +2 keeps consecutive chips from
 * touching.
 *
 * A per-row pitch makes the column, and the container grown around it, as tall as every
 * route in the API. Per-target is safe because an edge runs to a shared vertical trunk
 * before it turns into its λ, so a λ need not sit level with its row.
 */
export const ROUTE_TABLE_TARGET_PITCH = ROUTE_TABLE_TARGET_CHIP_H + 2;

/** Height of a collapsed prefix-group row. From the mock's 30px group rows —
 * deliberately shorter than ROUTE_TABLE_ROW_H so a grouped table reads as a
 * denser summary than the flat row list it replaces. */
export const ROUTE_GROUP_ROW_H = 30;

// Authorizer resource types across all providers. Matched by exact
// resourceType rather than the REST_RESOURCE_TYPE_PATTERN prefix, because that
// pattern deliberately EXCLUDES authorizers from route-target resolution — an
// authorizer is never a route's invoked backend. Here we want the opposite:
// find it precisely, to fold it into the row as a guard.
const AUTHORIZER_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  "AWS::ApiGatewayV2::Authorizer",
  "AWS::ApiGateway::Authorizer",
  "aws_apigatewayv2_authorizer",
  "aws_api_gateway_authorizer",
  "aws:apigatewayv2/authorizer:Authorizer",
  "aws:apigateway/authorizer:Authorizer",
  "aws-native:apigatewayv2:Authorizer",
  "aws-native:apigateway:Authorizer",
]);

function authTypeOf(node: ResourceNode): string | undefined {
  const raw =
    node.attributes.AuthorizationType ?? // CloudFormation
    node.attributes.authorization_type ?? // Terraform
    node.attributes.authorizationType; // Pulumi
  return typeof raw === "string" ? raw : undefined;
}

/**
 * `extractAuthorizer`'s result: the row-facing `{ name, type }` plus the id of the
 * authorizer node, for the caller to fold into `consumedIds`. The id is absent for the
 * AuthorizationType-only fallback, which has no node.
 */
interface ResolvedAuthorizer extends RouteAuthorizer {
  nodeId?: string;
}

/**
 * The authorizer guarding a route (v2) or method (REST). Prefers the referenced authorizer
 * resource, whose edge every parser resolves, and falls back to the bare AuthorizationType.
 * "NONE" is not an authorizer.
 *
 * Reads only the route's own outbound edges, so a Lambda authorizer's backing function is
 * never folded away.
 */
function extractAuthorizer(
  routeId: string,
  routeNode: ResourceNode,
  nodeById: Map<string, ResourceNode>,
  outBySource: Map<string, ResourceEdge[]>,
): ResolvedAuthorizer | undefined {
  const type = authTypeOf(routeNode);
  for (const edge of outBySource.get(routeId) ?? []) {
    const node = nodeById.get(edge.target);
    if (node && AUTHORIZER_RESOURCE_TYPES.has(node.resourceType)) {
      return { name: node.name, type: type ?? "CUSTOM", nodeId: node.id };
    }
  }
  return type && type !== "NONE" ? { name: type, type } : undefined;
}

// REST (v1) per-status-code response plumbing — folded away like a
// permission, never a row (see buildRestRows' doc comment). Matched by raw
// resourceType, not a ResourceType member: CloudFormation has no standalone
// resource type for either (both nest under AWS::ApiGateway::Method), so
// there is nothing structural these types would ever need to participate in.
const METHOD_RESPONSE_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  "aws_api_gateway_method_response", // Terraform
  "aws:apigateway/methodResponse:MethodResponse", // Pulumi
]);
const INTEGRATION_RESPONSE_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  "aws_api_gateway_integration_response", // Terraform
  "aws:apigateway/integrationResponse:IntegrationResponse", // Pulumi
]);

export function parseRouteKey(routeKey: string): { method: string; path: string } {
  const trimmed = routeKey.trim();
  if (trimmed === "") return { method: "ANY", path: "/" };
  const gap = trimmed.indexOf(" ");
  // A key with no space is a WebSocket route key ($connect/$disconnect/$default
  // or a custom action) — it has no path, and inventing "/" here put a slash
  // that exists nowhere in the source on every WebSocket row of both renderers.
  // Callers must treat "" as "this route has no path", not as a missing value.
  if (gap === -1) return { method: trimmed, path: "" };
  return { method: trimmed.slice(0, gap), path: trimmed.slice(gap + 1).trim() };
}

/** What a row builder hands back: the rows themselves, every node id folded
 * into them (`consumedIds`, which the caller removes from the graph), and —
 * separately, as a subset of that — the ids of the authorizer NODES folded
 * away. The caller needs those on their own to re-point each authorizer's edge
 * to its backing Lambda at the API (see `collapseRouteTables`); a row only
 * carries the authorizer's `{ name, type }`, never its node id. */
interface RowBuild {
  rows: RouteTableRow[];
  consumedIds: Set<string>;
  authorizerNodeIds: Set<string>;
}

/** Builds rows for a v2 (HTTP/WebSocket) API from the shape `collapseIntegrations`
 * pre-wires: the API CONTAINS its routes and λs, and each route has a labeled REFERENCE
 * edge to its λ. */
function buildV2Rows(
  apiNode: ResourceNode,
  routeIds: string[],
  nodeById: Map<string, ResourceNode>,
  outBySource: Map<string, ResourceEdge[]>,
): RowBuild {
  const rows: RouteTableRow[] = [];
  const consumedIds = new Set<string>();
  const authorizerNodeIds = new Set<string>();
  for (const routeId of routeIds) {
    const routeNode = nodeById.get(routeId);
    if (!routeNode) continue;
    // RouteKey is the CloudFormation spelling; hclParser/pulumiParser store
    // raw provider attributes verbatim, so Terraform and Pulumi need their
    // own casings checked too — see routeTable.test.ts's per-provider cases.
    const rawKey =
      routeNode.attributes.RouteKey ?? // CloudFormation
      routeNode.attributes.route_key ?? // Terraform (aws_apigatewayv2_route)
      routeNode.attributes.routeKey; // Pulumi (aws:apigatewayv2/route:Route)
    const routeKey = typeof rawKey === "string" ? rawKey : routeNode.name;
    const { method, path } = parseRouteKey(routeKey);
    // Excludes an authorizer target: a route's authorizer id produces a REFERENCE edge
    // exactly like its integration's, and if it sorted first it would become the row's
    // targetId. The authorizer node is folded away below, so that id would dangle.
    const candidates = (outBySource.get(routeId) ?? []).filter((e) => {
      if (e.target === apiNode.id) return false;
      const candidate = nodeById.get(e.target);
      return candidate !== undefined && !AUTHORIZER_RESOURCE_TYPES.has(candidate.resourceType);
    });
    // collapseIntegrations appends its labelled route→backend edges after every
    // parser edge, so a depends_on or model reference would otherwise win.
    const targetEdge =
      candidates.find((e) => e.label !== undefined) ??
      candidates.find((e) => !isRestPlumbing(nodeById.get(e.target) as ResourceNode)) ??
      candidates[0];
    const authorizer = extractAuthorizer(routeId, routeNode, nodeById, outBySource);
    if (authorizer?.nodeId) {
      consumedIds.add(authorizer.nodeId);
      authorizerNodeIds.add(authorizer.nodeId);
    }
    rows.push({
      method,
      path,
      targetId: targetEdge?.target,
      integrationName: targetEdge?.label,
      hasInvokePermission: false,
      sourceRouteId: routeId,
      authorizer: authorizer ? { name: authorizer.name, type: authorizer.type } : undefined,
    });
    consumedIds.add(routeId);
  }
  return { rows, consumedIds, authorizerNodeIds };
}

/** A resource's leaf path segment, checked across every provider's casing. */
function restPathPart(node: ResourceNode): string {
  const raw =
    node.attributes.PathPart ?? // CloudFormation
    node.attributes.path_part ?? // Terraform (aws_api_gateway_resource)
    node.attributes.pathPart; // Pulumi (aws:apigateway/resource:Resource)
  return typeof raw === "string" ? raw : node.name;
}

/** A method's HTTP verb, checked across every provider's casing. Falls back
 * to "ANY" — API Gateway's own catch-all verb — when unreadable, mirroring
 * `parseRouteKey`'s fallback for an empty v2 route key. */
function restHttpMethod(node: ResourceNode): string {
  const raw =
    node.attributes.HttpMethod ?? // CloudFormation
    node.attributes.http_method ?? // Terraform (aws_api_gateway_method)
    node.attributes.httpMethod; // Pulumi (aws:apigateway/method:Method)
  return typeof raw === "string" && raw.trim() !== "" ? raw : "ANY";
}

function findNeighborOfType(
  nodeId: string,
  type: ResourceType,
  neighbors: Map<string, Set<string>>,
  nodeById: Map<string, ResourceNode>,
): ResourceNode | undefined {
  for (const id of neighbors.get(nodeId) ?? []) {
    const node = nodeById.get(id);
    if (node?.type === type) return node;
  }
  return undefined;
}

// Any API Gateway (v1 or v2) sub-resource, matched by raw resourceType prefix because most
// have no `ResourceType` member and fall back to `UNKNOWN`. A deployment's `depends_on` or
// a method's `AuthorizerId` makes one a neighbor of the integration, and none is ever a
// route's backend.
const REST_RESOURCE_TYPE_PATTERN =
  /^(aws_api_gateway_|aws_apigatewayv2_|AWS::ApiGateway(?:V2)?::|aws:apigateway\/|aws:apigatewayv2\/|aws-native:apigateway(?:v2)?:)/;

// Any IAM resource, matched by prefix for the same reason: role policies and policy
// attachments fall back to `ResourceType.UNKNOWN`, and an "AWS"-type integration's
// `credentials` chain can bring them in as neighbors.
const IAM_RESOURCE_TYPE_PATTERN = /^(aws_iam_|AWS::IAM::|aws:iam\/|aws-native:iam:)/;

/**
 * REST (v1) API Gateway "plumbing": every node that can be a neighbor of a method or
 * integration without being a row's backend. That is the API Gateway resource tree, IAM,
 * and Lambda-invoke permissions, which `collapseRouteTables` folds separately. Anything
 * else is the backend, whatever its type.
 */
function isRestPlumbing(node: ResourceNode): boolean {
  return (
    REST_RESOURCE_TYPE_PATTERN.test(node.resourceType) ||
    IAM_RESOURCE_TYPE_PATTERN.test(node.resourceType) ||
    PERMISSION_RESOURCE_TYPES.has(node.resourceType)
  );
}

/**
 * Resolves a REST integration's backend: the node `nodeId` references that is not plumbing
 * (`isRestPlumbing`). Outbound edges only, since the reference always starts at the method
 * or integration, which excludes a deployment's `depends_on` pointing in.
 *
 * The backend may be any service, or nothing at all (MOCK). With several candidates the
 * lowest node id wins: arbitrary, but stable.
 */
function findRestBackend(
  nodeId: string,
  outBySource: Map<string, ResourceEdge[]>,
  nodeById: Map<string, ResourceNode>,
): ResourceNode | undefined {
  let best: ResourceNode | undefined;
  for (const edge of outBySource.get(nodeId) ?? []) {
    const node = nodeById.get(edge.target);
    if (!node || isRestPlumbing(node)) continue;
    if (!best || node.id < best.id) best = node;
  }
  return best;
}

/**
 * Builds rows for a REST (v1) API. `collapseIntegrations` handles only v2, so every child
 * is found here from the raw REFERENCE edges the parsers emit for
 * `rest_api_id`/`RestApiId`/`restApi`.
 *
 * A REST path is spread over a tree of resources, so it is rebuilt by walking `parent_id`
 * edges to the root and joining the `path_part` segments. A method with no resource
 * neighbor is attached to the root ("/").
 *
 * Terraform and Pulumi give the integration its own node. CloudFormation inlines it in the
 * Method, so the backend reference is on the method itself. A MOCK or HTTP-proxy
 * integration has no such reference, and its row keeps `integrationName` with no
 * `targetId`.
 *
 * Two methods on one resource whose integrations hardcode `http_method` have no edge to
 * tell them apart, so their rows get no target rather than a guess.
 */
function buildRestRows(
  apiNode: ResourceNode,
  orderedNodes: ResourceNode[],
  nodeById: Map<string, ResourceNode>,
  neighbors: Map<string, Set<string>>,
  outBySource: Map<string, ResourceEdge[]>,
): RowBuild {
  const apiNeighbors = neighbors.get(apiNode.id) ?? new Set<string>();
  const directedTargets = (id: string): string[] =>
    (outBySource.get(id) ?? []).map((e) => e.target);

  const resourceIds = new Set(
    [...apiNeighbors].filter((id) => nodeById.get(id)?.type === ResourceType.APIGW_REST_RESOURCE),
  );
  const consumedIds = new Set<string>(resourceIds);
  for (const id of apiNeighbors) {
    const node = nodeById.get(id);
    if (!node) continue;
    if (
      node.type === ResourceType.APIGW_REST_METHOD ||
      node.type === ResourceType.APIGW_REST_INTEGRATION ||
      METHOD_RESPONSE_RESOURCE_TYPES.has(node.resourceType) ||
      INTEGRATION_RESPONSE_RESOURCE_TYPES.has(node.resourceType)
    ) {
      consumedIds.add(id);
    }
  }

  // Parent resource id for every discovered resource node; absent means the
  // resource hangs directly off the API root. Must walk the DIRECTED
  // child→parent edge, not `neighbors` — resource↔resource adjacency is
  // symmetric (a parent and its child are each other's undirected neighbor),
  // so an undirected lookup would let a resource "find" its own child as a
  // candidate parent just as readily as its real parent.
  const parentOf = new Map<string, string | undefined>();
  for (const id of resourceIds) {
    const parent = directedTargets(id).find((t) => t !== apiNode.id && resourceIds.has(t));
    parentOf.set(id, parent);
  }

  const pathCache = new Map<string, string>();
  function resolvePath(resourceId: string, visiting: Set<string>): string {
    const cached = pathCache.get(resourceId);
    if (cached !== undefined) return cached;
    if (visiting.has(resourceId)) return ""; // defensive cycle guard
    visiting.add(resourceId);
    const node = nodeById.get(resourceId);
    const segment = node ? restPathPart(node) : "";
    const parentId = parentOf.get(resourceId);
    const parentPath = parentId ? resolvePath(parentId, visiting) : "";
    const full = `${parentPath}/${segment}`;
    pathCache.set(resourceId, full);
    return full;
  }

  const rows: RouteTableRow[] = [];
  const authorizerNodeIds = new Set<string>();
  for (const node of orderedNodes) {
    if (node.type !== ResourceType.APIGW_REST_METHOD || !apiNeighbors.has(node.id)) continue;

    const resourceId = directedTargets(node.id).find((t) => resourceIds.has(t));
    const path = resourceId ? resolvePath(resourceId, new Set()) || "/" : "/";
    const method = restHttpMethod(node);

    const integration = findNeighborOfType(
      node.id,
      ResourceType.APIGW_REST_INTEGRATION,
      neighbors,
      nodeById,
    );
    const target = integration
      ? findRestBackend(integration.id, outBySource, nodeById)
      : findRestBackend(node.id, outBySource, nodeById);

    const authorizer = extractAuthorizer(node.id, node, nodeById, outBySource);
    if (authorizer?.nodeId) {
      consumedIds.add(authorizer.nodeId);
      authorizerNodeIds.add(authorizer.nodeId);
    }
    rows.push({
      method,
      path,
      targetId: target?.id,
      integrationName: integration?.name,
      hasInvokePermission: false,
      sourceRouteId: node.id,
      authorizer: authorizer ? { name: authorizer.name, type: authorizer.type } : undefined,
    });
  }

  return { rows, consumedIds, authorizerNodeIds };
}

// Cognito resource types across every provider spelling — what a
// COGNITO_USER_POOLS authorizer names in `ProviderARNs`/`provider_arns`, and
// what a v2 JWT authorizer's issuer/audience resolves to. Prefix-matched for
// the same reason REST_RESOURCE_TYPE_PATTERN is: most of these fall back to
// `ResourceType.UNKNOWN` and have no enum member to check.
const COGNITO_RESOURCE_TYPE_PATTERN =
  /^(aws_cognito_|AWS::Cognito::|aws:cognito\/|aws-native:cognito:)/;

// The attributes that actually name what an authorizer is backed BY, across
// every provider spelling: the invoked Lambda's URI, and a Cognito authorizer's
// user-pool ARNs. An edge is only "authorizer" if the target is named in one of
// these — see `namedInFunctionalAttribute`.
const AUTHORIZER_BACKING_ATTRIBUTES = [
  "AuthorizerUri", // CloudFormation
  "authorizer_uri", // Terraform
  "authorizerUri", // Pulumi
  "ProviderARNs", // CloudFormation, Cognito
  "provider_arns", // Terraform, Cognito
  "providerArns", // Pulumi, Cognito
] as const;

/** Whether `ch` continues an identifier, so cannot border a reference token. */
const isIdentifierChar = (ch: string) => /[A-Za-z0-9_-]/.test(ch);

/**
 * Whether `token` appears in `haystack` as a whole reference token rather than as part of a
 * longer identifier.
 *
 * A bare `includes` would match an unrelated λ named `auth` inside
 * `${aws_lambda_function.auth_fn.invoke_arn}` (#653). The neighbours must be non-identifier
 * characters, which every reference syntax's delimiters are.
 */
export function containsReferenceToken(haystack: string, token: string): boolean {
  if (token === "") return false;
  let from = 0;
  while (true) {
    const at = haystack.indexOf(token, from);
    if (at === -1) return false;
    const before = at === 0 ? "" : haystack[at - 1];
    const after = haystack[at + token.length] ?? "";
    if (!isIdentifierChar(before) && !isIdentifierChar(after)) return true;
    from = at + 1;
  }
}

/** Longer ids resolve by exact equality only, longer names not at all, and a
 * longer field only by exact id, so `referenceTokenLookup`'s work stays bounded. */
const TOKEN_CAP = 256;
const FIELD_CAP = 4096;
/** The trie holds at most this many nodes, so a graph of many long ids cannot
 * make it hundreds of megabytes. Once full it takes nothing more: later ids
 * resolve by exact equality only, and no name resolves at all, since a name
 * looks unique only when every node that shares it was counted. */
export const TRIE_CAP = 65536;

interface TokenTrie {
  next: Map<string, TokenTrie>;
  /** Graph index of the first candidate with this id. */
  id?: number;
  /** Graph indices of the candidates with this name. */
  names?: number[];
}

/**
 * Resolves a Task field's logical id (see `decodeStateMachine`) to a node other than
 * `selfId`: an exact id, then the first node in graph order whose id is a reference token
 * in the field, then the one node whose name is. Names come last because a Terraform node's
 * name is its bare block label, so `aws_dynamodb_table.orders` would claim
 * `${aws_lambda_function.orders.arn}` (#2106).
 *
 * Ids and names go into a trie once per decode, so a field costs at most its length times
 * TOKEN_CAP, however many nodes the graph has.
 */
export function referenceTokenLookup(
  nodes: readonly Pick<ResourceNode, "id" | "name">[],
  selfId: string,
): (logicalId: string) => string | undefined {
  const ids: string[] = [];
  const exact = new Set<string>();
  const root: TokenTrie = { next: new Map() };
  let room = TRIE_CAP;
  let full = false;
  const insert = (token: string): TokenTrie | undefined => {
    if (full || token.length > TOKEN_CAP) return undefined;
    let at = root;
    for (let k = 0; k < token.length; k++) {
      let child = at.next.get(token[k]);
      if (!child) {
        if (room === 0) {
          full = true;
          return undefined;
        }
        room--;
        child = { next: new Map() };
        at.next.set(token[k], child);
      }
      at = child;
    }
    return at;
  };
  for (const { id, name } of nodes) {
    if (id === selfId) continue;
    const idAt = insert(id);
    if (idAt) idAt.id ??= ids.length;
    const named = insert(name);
    if (named) {
      named.names ??= [];
      named.names.push(ids.length);
    }
    ids.push(id);
    exact.add(id);
  }
  return (field) => {
    if (exact.has(field)) return field;
    if (field.length > FIELD_CAP) return undefined;
    const bounded = (k: number) => !isIdentifierChar(field[k] ?? "");
    let first = ids.length;
    const named = new Set<number[]>();
    let nameHits = 0;
    for (let start = 0; start < field.length; start++) {
      if (!bounded(start - 1)) continue;
      let at = root.next.get(field[start]);
      for (let end = start + 1; at; at = at.next.get(field[end++])) {
        if (!bounded(end)) continue;
        first = Math.min(first, at.id ?? first);
        if (at.names && !named.has(at.names)) {
          named.add(at.names);
          nameHits += at.names.length;
        }
      }
    }
    if (first < ids.length) return ids[first];
    return nameHits === 1 && !full ? ids[[...named][0][0]] : undefined;
  };
}

/**
 * Whether `target` is named inside one of the authorizer's backing attributes.
 *
 * Parsers keep raw properties, so the URI that names the function is an unresolved fragment
 * in each provider's own syntax. Rather than parse each one, serialize the attribute and
 * look for the target's id or name as a whole token (`containsReferenceToken`).
 */
function namedInFunctionalAttribute(authorizer: ResourceNode, target: ResourceNode): boolean {
  for (const key of AUTHORIZER_BACKING_ATTRIBUTES) {
    const raw = authorizer.attributes[key];
    if (raw === undefined) continue;
    const serialized = typeof raw === "string" ? raw : JSON.stringify(raw);
    if (
      containsReferenceToken(serialized, target.id) ||
      containsReferenceToken(serialized, target.name)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Every node a folded authorizer references, other than plumbing, paired with the label the
 * re-pointed edge should carry.
 *
 * All of them, because folding the authorizer drops every edge leaving it and any reference
 * omitted here is stranded.
 *
 * Only the Lambda it invokes or the Cognito pool it validates against is labelled
 * `"authorizer"`. The parsers also emit REFERENCE edges for `depends_on` and Pulumi's
 * `goal.dependencies`, so everything else keeps its original label.
 *
 * `isRestPlumbing` drops the authorizer's edge back to the API, which would otherwise
 * become a self-edge. A JWT authorizer references nothing and yields an empty list.
 */
function authorizerBackings(
  authorizer: ResourceNode,
  outBySource: Map<string, ResourceEdge[]>,
  nodeById: Map<string, ResourceNode>,
): { node: ResourceNode; label?: string }[] {
  // Whether this authorizer declares its backing at all. When it does, the
  // attribute is authoritative and a reference NOT named in it is incidental
  // (the `depends_on` case, #653). When it does not — a hand-authored fixture,
  // or a provider spelling we have not enumerated — fall back to the resource
  // type, which is what shipped before and is right far more often than not.
  const declaresBacking = AUTHORIZER_BACKING_ATTRIBUTES.some(
    (key) => authorizer.attributes[key] !== undefined,
  );
  const backings: { node: ResourceNode; label?: string }[] = [];
  for (const edge of outBySource.get(authorizer.id) ?? []) {
    const node = nodeById.get(edge.target);
    if (!node || isRestPlumbing(node)) continue;
    const couldGuard =
      node.type === ResourceType.LAMBDA_FUNCTION ||
      COGNITO_RESOURCE_TYPE_PATTERN.test(node.resourceType);
    const guardsTheApi =
      couldGuard && (declaresBacking ? namedInFunctionalAttribute(authorizer, node) : true);
    backings.push({ node, label: guardsTheApi ? "authorizer" : edge.label });
  }
  return backings;
}

/**
 * Collapses each API Gateway container into a single sized leaf node carrying a
 * `routeTable`. Display-time only, never persisted. Runs after `collapseIntegrations`,
 * whose v2 output shape it consumes; REST (v1) rows come from raw REFERENCE edges
 * (`buildRestRows`).
 */
export function collapseRouteTables(graph: ArchGraph): ArchGraph {
  if (!hasGraphArrays(graph)) return graph;
  const apiNodes = graph.nodes.filter((n) => API_TYPES.has(n.type));
  if (apiNodes.length === 0) return graph;

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const containsBySource = new Map<string, ResourceEdge[]>();
  const outBySource = new Map<string, ResourceEdge[]>();
  for (const edge of graph.edges) {
    if (edge.type === EdgeType.CONTAINS) {
      pushTo(containsBySource, edge.source, edge);
      continue;
    }
    pushTo(outBySource, edge.source, edge);
  }

  const neighbors = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.type === EdgeType.CONTAINS) continue;
    addTo(neighbors, edge.source, edge.target);
    addTo(neighbors, edge.target, edge.source);
  }
  const noNeighbors: ReadonlySet<string> = new Set();
  const neighborsOf = (id: string): ReadonlySet<string> => neighbors.get(id) ?? noNeighbors;
  const permissionIds = graph.nodes
    .filter((n) => PERMISSION_RESOURCE_TYPES.has(n.resourceType))
    .map((n) => n.id);

  // A node's effective container is the source of the first CONTAINS edge
  // naming it, so that is the only one whose removal can leave it parentless.
  const containerOf = resolveContainment(graph).parentOf;

  const removedNodes = new Set<string>();
  const removedEdges = new Set<string>();
  const tableByApiId = new Map<string, RouteTable>();
  const newEdges: ResourceEdge[] = [];
  /** Children of a dissolved API container, queued for promotion to its parent. */
  const pendingPromotions: Array<{ parentId: string; childId: string }> = [];
  const nextEdgeId = createEdgeIdMinter(graph.edges);

  for (const apiNode of apiNodes) {
    const containsEdges = containsBySource.get(apiNode.id) ?? [];
    let rows: RouteTableRow[];
    let consumedIds: Set<string>;
    let authorizerNodeIds: Set<string>;

    if (apiNode.type === ResourceType.APIGW_REST_API) {
      ({ rows, consumedIds, authorizerNodeIds } = buildRestRows(
        apiNode,
        graph.nodes,
        nodeById,
        neighbors,
        outBySource,
      ));
      if (rows.length === 0) continue;
    } else {
      const routeIds = containsEdges
        .map((e) => e.target)
        .filter((id) => nodeById.get(id)?.type === ResourceType.APIGW_V2_ROUTE);
      if (routeIds.length === 0) continue;
      ({ rows, consumedIds, authorizerNodeIds } = buildV2Rows(
        apiNode,
        routeIds,
        nodeById,
        outBySource,
      ));
    }
    for (const id of consumedIds) removedNodes.add(id);

    // In the display pipeline `filterGraphForDisplay` has already hidden the permission
    // nodes and stamped the API with the ids it was granted invoke on. The node-walking
    // loop below covers an unfiltered graph; both must stay.
    const granted = new Set(apiNode.invokePermissionPeers ?? []);
    for (const row of rows) {
      if (row.targetId && granted.has(row.targetId)) row.hasInvokePermission = true;
    }

    // Re-point what the authorizer references at the API, since the edge filter below drops
    // every edge touching a removed node and would strand it. A node that is also a row
    // target already has its own row edge with a `rowIndex`; a second one would draw a
    // stray line into the same chip.
    const rowTargetIds = new Set(rows.flatMap((row) => (row.targetId ? [row.targetId] : [])));
    const authorizerBackingIds = new Set<string>();
    for (const authorizerId of authorizerNodeIds) {
      const authorizer = nodeById.get(authorizerId);
      if (!authorizer) continue;
      for (const { node, label } of authorizerBackings(authorizer, outBySource, nodeById)) {
        if (authorizerBackingIds.has(node.id) || rowTargetIds.has(node.id)) continue;
        authorizerBackingIds.add(node.id);
        newEdges.push({
          id: nextEdgeId(),
          source: apiNode.id,
          target: node.id,
          type: EdgeType.REFERENCE,
          label,
          viaAuthorizer: true,
        });
      }
    }

    // A permission folds into a row when it references both this API and the
    // row's λ. Permissions wired to a λ but not this API belong elsewhere and
    // are left as nodes. Attribution is per-(API, Lambda) pair: if two routes
    // share one target Lambda, a single permission to that Lambda flags both
    // rows, since the graph does not model SourceArn method/path scoping.
    for (const permissionId of permissionIds) {
      const nb = neighbors.get(permissionId);
      if (!nb?.has(apiNode.id)) continue;
      let folded = false;
      for (const row of rows) {
        if (row.targetId && nb.has(row.targetId)) {
          row.hasInvokePermission = true;
          folded = true;
        }
      }
      if (folded) removedNodes.add(permissionId);
    }

    // Domain chip first, then stage: "api.example.com · prod".
    const chips: string[] = [];
    for (const containsEdge of containsEdges) {
      const child = nodeById.get(containsEdge.target);
      if (child?.type !== ResourceType.ROUTE53_RECORD) continue;
      chips.push(child.name);
      removedNodes.add(child.id);
    }

    // Stages resolve two ways, and both have to exist (#673). In an unfiltered graph the
    // stage references its API (`stage → api`), which `neighbors` indexes; no parser emits
    // a CONTAINS edge. In the display pipeline `filterGraphForDisplay` has already hidden
    // the stage and left `apiStageNames` behind.
    const stageChips = new Set(apiNode.apiStageNames ?? []);
    for (const neighborId of neighborsOf(apiNode.id)) {
      const neighbor = nodeById.get(neighborId);
      if (!neighbor || !STAGE_RESOURCE_TYPES.has(neighbor.resourceType)) continue;
      stageChips.add(stageNameOf(neighbor));

      // Fold the node away only when the chip is all it carried: removal drops its edges,
      // which would strand anything else it references, such as an access-log group.
      //
      // Do not re-point those edges at the API as the authorizer fold does. Stages often
      // share a target, so that mints duplicate edges, and an unmarked one into another
      // table's row target costs it its λ-column slot in `routeTargetIds`.
      //
      // The test asks whether the stage references anything else that exists, not whether
      // folding strands it. Consulting `removedNodes` would make the answer depend on which
      // API is visited first.
      const foldable = [...neighborsOf(neighbor.id)].every(
        (id) => id === apiNode.id || !nodeById.has(id),
      );
      if (foldable) removedNodes.add(neighbor.id);
    }
    chips.push(...[...stageChips].filter((name) => !name.includes("${")).sort());

    tableByApiId.set(apiNode.id, {
      rows,
      chips,
      protocolLabel: protocolLabelFor(apiNode),
      groups: groupRoutesByPrefix(rows),
      authorizers: [...new Set(rows.flatMap((r) => (r.authorizer ? [r.authorizer.name] : [])))],
    });

    // Promote the API's surviving children to the API's own parent. `groupByStack` skips a
    // node that is already contained, so an integration λ has no stack edge of its own and
    // would otherwise be laid out at the root, outside its stack.
    const apiParentId = containerOf.get(apiNode.id);
    for (const containsEdge of containsEdges) {
      removedEdges.add(containsEdge.id);
      // Only the child whose EFFECTIVE parent is this API is losing its
      // container here; one that resolves to a different first parent keeps
      // that one and needs no promotion.
      if (apiParentId !== undefined && containerOf.get(containsEdge.target) === apiNode.id) {
        pendingPromotions.push({ parentId: apiParentId, childId: containsEdge.target });
      }
    }

    rows.forEach((row, rowIndex) => {
      if (!row.targetId) return;
      newEdges.push({
        id: nextEdgeId(),
        source: apiNode.id,
        target: row.targetId,
        type: EdgeType.REFERENCE,
        label: row.integrationName,
        rowIndex,
      });
    });
  }

  if (tableByApiId.size === 0) return graph;

  const nodes = graph.nodes
    .filter((n) => !removedNodes.has(n.id))
    .map((n) => {
      const table = tableByApiId.get(n.id);
      if (!table) return n;
      return {
        ...n,
        routeTable: table,
        // The reserved layout footprint, not the drawn size: Dagre must budget room for the
        // table plus its post-layout λ column, or a neighboring stack lands on it. The
        // column can still leave this footprint when `clearColumn` steers it. Every
        // renderer and anchor must use ROUTE_TABLE_WIDTH, the drawn width.
        size: {
          width: ROUTE_TABLE_WIDTH + ROUTE_TABLE_TARGET_GAP + ROUTE_TABLE_TARGET_WIDTH,
          // The COLLAPSED height — one row per prefix group, every group shut.
          // Reserving the fully-expanded row height instead is what made this
          // node ~1,400px tall and unable to coexist on screen with the λs it
          // points at. Expanding a group re-runs layout (canvas-view.ts) rather
          // than being budgeted for here.
          height: ROUTE_TABLE_HEADER_H + table.groups.length * ROUTE_GROUP_ROW_H,
        },
      };
    });

  const edges = graph.edges.filter(
    (e) => !removedEdges.has(e.id) && !removedNodes.has(e.source) && !removedNodes.has(e.target),
  );

  const collapsed: ArchGraph = {
    nodes,
    edges: [...edges, ...newEdges],
    metadata: graph.metadata,
  };
  if (pendingPromotions.length === 0) return collapsed;

  // Computed here because `stillContained` reads the surviving CONTAINS edges, which only
  // the collapsed graph has.
  //
  // Promotes every surviving child whose effective parent was the dissolved API, including
  // one `placeRouteTargets` will move into the λ column. That one costs no rank space,
  // because `LayoutOptions.unranked` withholds it from the layout engine; promotion gives
  // it a container in the output graph, so canvas grouping and collapse never see a λ
  // without a parent.
  //
  // A child two APIs both claimed keeps the surviving claim when only one dissolves, and
  // gains no promoted edge.
  const stillContained = new Set(
    collapsed.edges.filter((e) => e.type === EdgeType.CONTAINS).map((e) => e.target),
  );
  const promotions = pendingPromotions
    .filter(
      ({ parentId, childId }) =>
        !removedNodes.has(childId) &&
        // Symmetric to the child guard, and reachable only from a graph shape
        // no shipping parser produces: it needs some node this pass folds away
        // to be the CONTAINS SOURCE of an API. Kept because the failure it
        // prevents — a CONTAINS edge sourced from a node no longer in `nodes`
        // — is the same unattached-edge defect as the child side, not because
        // a test can reach it: no fixture here exercises its true branch.
        !removedNodes.has(parentId) &&
        !stillContained.has(childId),
    )
    .map(({ parentId, childId }) => ({
      id: nextEdgeId(),
      source: parentId,
      target: childId,
      type: EdgeType.CONTAINS,
      // Marked, because a promoted edge and an authored one mean different
      // things to `placeRouteTargets` — see `ResourceEdge.viaPromotion` and
      // that pass's `nestedIds`.
      viaPromotion: true,
    }));

  return { ...collapsed, edges: [...collapsed.edges, ...promotions] };
}

/** First static path segment, skipping path parameters (`{id}`, `{proxy+}`).
 * Paths with no static segment bucket under "/". */
function routePrefix(path: string): string {
  const segment = path
    .split("/")
    .filter(Boolean)
    .find((s) => !s.startsWith("{"));
  return segment ? `/${segment}` : "/";
}

/** Buckets rows by `routePrefix`. Every prefix becomes a group, including
 * single-route ones — uniform and predictable, at the cost of one expander row
 * on small APIs. Insertion-ordered, so groups appear in first-appearance order
 * and row order within a group is preserved. */
export function groupRoutesByPrefix(rows: RouteTableRow[]): RouteGroup[] {
  const byPrefix = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const prefix = routePrefix(row.path);
    pushTo(byPrefix, prefix, index);
  });
  return [...byPrefix].map(([prefix, rowIndices]) => ({ prefix, rowIndices }));
}

/** Collapses a table's per-row edges into one weighted edge per λ target.
 * Insertion-ordered by first appearance, so edge order is stable across
 * renders. */
export function summarizeRouteEdges(table: RouteTable): RouteEdgeSummary[] {
  const counts = new Map<string, number>();
  for (const row of table.rows) {
    if (!row.targetId) continue;
    counts.set(row.targetId, (counts.get(row.targetId) ?? 0) + 1);
  }
  return [...counts].map(([targetId, routeCount]) => ({ targetId, routeCount }));
}
