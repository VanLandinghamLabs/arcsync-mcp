import {
  AUTHORED_CONTRACT_KEYS,
  authoredHeaderLabel,
  isAuthored,
  stringAttr,
} from "../../graph/authored.js";
import { authoredColors } from "../../graph/authoredDepth.js";
import { containerChildSets } from "../../graph/containment.js";
import { isInferredEdge } from "../../graph/edgeSemantics.js";
import { foldNetworkGlue } from "../../graph/foldNetworkGlue.js";
import type { GraphDelta } from "../../graph/graphDelta.js";
import { prepare } from "../../graph/preparePipeline.js";
import { CATEGORY_BY_TYPE } from "../../graph/resourceCategory.js";
import { CATEGORY_COLORS, type NodeColors } from "../../graph/resourceColors.js";
import { apiGatewayTypeLabel } from "../../graph/stageTypes.js";
import { lookupByType } from "../../graph/typeLookup.js";
import type { ArchGraph, ResourceEdge, ResourceNode } from "../../graph/types.js";
import { EdgeType, ResourceType } from "../../graph/types.js";
import { iconSubpathForNode } from "../../icons/iconAssets.js";

export interface MermaidRenderOptions {
  /** When set, embeds <img> icon tags in node labels (needs Mermaid's HTML labels).
   * The root the `aws/`, `gcp/` and `azure/` icon directories sit under. */
  iconBaseUrl?: string;
  /** Extract event-type nodes from IaC event semantics. Default true. */
  eventFlows?: boolean;
  /** Infra delta to highlight: added and changed nodes get a second class.
   * Removed nodes are not in this graph and are not drawn. */
  delta?: Pick<GraphDelta, "added" | "changed">;
  /**
   * `arcsync` emits ArcSync diagram syntax: the same structure, with each node's icon, kind
   * and properties in an `@{ … }` block that `parseArcsync` reads back, and no classDefs,
   * icon tags or delta classes. The parser types a node by its icon, so `kind` keeps types
   * that share one apart (a subnet and its VPC).
   */
  syntax?: "mermaid" | "arcsync";
}

/** Exported for the infra-delta summary; the renderer's own use is unchanged. */
export const RESOURCE_DISPLAY_NAMES: Record<ResourceType, string> = {
  [ResourceType.EC2_INSTANCE]: "EC2 Instance",
  [ResourceType.LAMBDA_FUNCTION]: "Lambda",
  [ResourceType.ECS_SERVICE]: "ECS Service",
  [ResourceType.S3_BUCKET]: "S3 Bucket",
  [ResourceType.DYNAMODB_TABLE]: "DynamoDB",
  [ResourceType.RDS_INSTANCE]: "RDS",
  [ResourceType.EC2_VPC]: "VPC",
  [ResourceType.EC2_SUBNET]: "Subnet",
  [ResourceType.EC2_SECURITY_GROUP]: "Security Group",
  [ResourceType.ELB_LOAD_BALANCER]: "Load Balancer",
  [ResourceType.IAM_ROLE]: "IAM Role",
  [ResourceType.IAM_POLICY]: "IAM Policy",
  [ResourceType.IAM_INSTANCE_PROFILE]: "Instance Profile",
  [ResourceType.APIGW_REST_API]: "API Gateway",
  [ResourceType.APIGW_V2_API]: "API Gateway",
  [ResourceType.SQS_QUEUE]: "SQS Queue",
  [ResourceType.CLOUDFRONT_DISTRIBUTION]: "CloudFront",
  [ResourceType.CLOUDFRONT_FUNCTION]: "CloudFront Function",
  [ResourceType.ROUTE53_ZONE]: "Route53 Zone",
  [ResourceType.ROUTE53_RECORD]: "Route53 Record",
  [ResourceType.ACM_CERTIFICATE]: "ACM Certificate",
  [ResourceType.EVENTBRIDGE_RULE]: "EventBridge Rule",
  [ResourceType.SNS_TOPIC]: "SNS Topic",
  [ResourceType.APIGW_V2_ROUTE]: "Route",
  [ResourceType.APIGW_V2_INTEGRATION]: "Integration",
  // Mermaid never runs `collapseRouteTables`, so a REST API's parts render as raw nodes
  // here.
  [ResourceType.APIGW_REST_RESOURCE]: "API Resource",
  [ResourceType.APIGW_REST_METHOD]: "API Method",
  [ResourceType.APIGW_REST_INTEGRATION]: "Integration",
  [ResourceType.EC2_NAT_GATEWAY]: "NAT Gateway",
  [ResourceType.EC2_INTERNET_GATEWAY]: "Internet Gateway",
  [ResourceType.EC2_VPC_ENDPOINT]: "VPC Endpoint",
  [ResourceType.EC2_TRANSIT_GATEWAY]: "Transit Gateway",
  [ResourceType.EC2_EIP]: "Elastic IP",
  [ResourceType.EC2_ROUTE_TABLE]: "Route Table",
  [ResourceType.EC2_NETWORK_ACL]: "Network ACL",
  [ResourceType.EC2_ROUTE_TABLE_ASSOCIATION]: "Route Table Association",
  [ResourceType.EC2_ROUTE]: "Route",
  [ResourceType.EC2_INTERNET_GATEWAY_ATTACHMENT]: "Gateway Attachment",
  [ResourceType.ECS_CLUSTER]: "ECS Cluster",
  [ResourceType.ECS_TASK_DEFINITION]: "ECS Task Definition",
  [ResourceType.EKS_CLUSTER]: "EKS Cluster",
  [ResourceType.SFN_STATE_MACHINE]: "Step Functions",
  [ResourceType.SFN_STATE]: "State",
  [ResourceType.DATA_ENTITY]: "Entity",
  [ResourceType.AUTOSCALING_GROUP]: "Auto Scaling Group",
  [ResourceType.RDS_CLUSTER]: "Aurora Cluster",
  [ResourceType.ELASTICACHE_CLUSTER]: "ElastiCache",
  [ResourceType.OPENSEARCH_DOMAIN]: "OpenSearch",
  [ResourceType.EFS_FILE_SYSTEM]: "EFS",
  [ResourceType.REDSHIFT_CLUSTER]: "Redshift",
  [ResourceType.COGNITO_USER_POOL]: "Cognito",
  [ResourceType.WAF_WEB_ACL]: "WAF",
  [ResourceType.KMS_KEY]: "KMS Key",
  [ResourceType.SECRETSMANAGER_SECRET]: "Secrets Manager",
  [ResourceType.EVENTBRIDGE_BUS]: "EventBridge Bus",
  [ResourceType.KINESIS_STREAM]: "Kinesis Stream",
  [ResourceType.KINESIS_FIREHOSE]: "Kinesis Firehose",
  [ResourceType.MSK_CLUSTER]: "MSK (Kafka)",
  [ResourceType.ECR_REPOSITORY]: "ECR Repository",
  [ResourceType.CODEPIPELINE_PIPELINE]: "CodePipeline",
  [ResourceType.CODEBUILD_PROJECT]: "CodeBuild",
  [ResourceType.APPSYNC_API]: "AppSync",
  [ResourceType.CLOUDFORMATION_STACK]: "Stack",
  [ResourceType.SSM_PARAMETER]: "SSM Parameter",
  [ResourceType.SSM_DOCUMENT]: "SSM Document",
  [ResourceType.CLOUDWATCH_ALARM]: "CloudWatch Alarm",
  [ResourceType.CLOUDWATCH_DASHBOARD]: "CloudWatch Dashboard",
  [ResourceType.CLOUDWATCH_LOG_METRIC_FILTER]: "Metric Filter",
  [ResourceType.CLOUDTRAIL_TRAIL]: "CloudTrail",
  [ResourceType.GUARDDUTY_DETECTOR]: "GuardDuty",
  [ResourceType.BUDGETS_BUDGET]: "Budget",
  [ResourceType.GLUE_DATABASE]: "Glue Database",
  [ResourceType.GLUE_TABLE]: "Glue Table",
  [ResourceType.GLUE_JOB]: "Glue Job",
  [ResourceType.GLUE_CRAWLER]: "Glue Crawler",
  [ResourceType.ATHENA_WORKGROUP]: "Athena Workgroup",
  [ResourceType.OPENSEARCH_SERVERLESS_COLLECTION]: "OpenSearch Serverless",
  [ResourceType.BEDROCK_AGENT]: "Bedrock Agent",
  [ResourceType.BEDROCK_KNOWLEDGE_BASE]: "Knowledge Base",
  [ResourceType.BEDROCK_DATA_SOURCE]: "Bedrock Data Source",
  [ResourceType.SCHEDULER_SCHEDULE]: "Schedule",
  [ResourceType.BATCH_COMPUTE_ENVIRONMENT]: "Batch Compute Env",
  [ResourceType.BATCH_JOB_QUEUE]: "Batch Job Queue",
  [ResourceType.BATCH_JOB_DEFINITION]: "Batch Job Definition",
  [ResourceType.BACKUP_PLAN]: "Backup Plan",
  [ResourceType.BACKUP_VAULT]: "Backup Vault",

  // GCP Compute
  [ResourceType.GCP_COMPUTE_INSTANCE]: "GCE Instance",
  [ResourceType.GCP_CONTAINER_CLUSTER]: "GKE Cluster",
  [ResourceType.GCP_CLOUD_RUN_SERVICE]: "Cloud Run",
  [ResourceType.GCP_CLOUD_FUNCTION]: "Cloud Function",
  [ResourceType.GCP_APP_ENGINE]: "App Engine",
  [ResourceType.GCP_CLOUD_RUN_JOB]: "Cloud Run Job",
  [ResourceType.GCP_WORKFLOW]: "Workflow",

  // GCP Storage
  [ResourceType.GCP_STORAGE_BUCKET]: "GCS Bucket",
  [ResourceType.GCP_BIGQUERY_DATASET]: "BigQuery",
  [ResourceType.GCP_SQL_INSTANCE]: "Cloud SQL",
  [ResourceType.GCP_SPANNER_INSTANCE]: "Spanner",
  [ResourceType.GCP_FIRESTORE_DATABASE]: "Firestore",
  [ResourceType.GCP_REDIS_INSTANCE]: "Memorystore",
  [ResourceType.GCP_BIGTABLE_INSTANCE]: "Bigtable",
  [ResourceType.GCP_BIGQUERY_TABLE]: "BigQuery Table",

  // GCP Networking
  [ResourceType.GCP_COMPUTE_NETWORK]: "VPC Network",
  [ResourceType.GCP_COMPUTE_SUBNETWORK]: "Subnet",
  [ResourceType.GCP_FORWARDING_RULE]: "Forwarding Rule",
  [ResourceType.GCP_DNS_ZONE]: "Cloud DNS",
  [ResourceType.GCP_SECURITY_POLICY]: "Cloud Armor",
  [ResourceType.GCP_COMPUTE_ROUTER]: "Cloud Router",
  [ResourceType.GCP_COMPUTE_FIREWALL]: "Firewall Rule",
  [ResourceType.GCP_COMPUTE_ADDRESS]: "IP Address",
  [ResourceType.GCP_DNS_RECORD_SET]: "DNS Record",
  [ResourceType.GCP_ROUTER_NAT]: "Cloud NAT",
  [ResourceType.GCP_VPC_ACCESS_CONNECTOR]: "VPC Connector",
  [ResourceType.GCP_BACKEND_SERVICE]: "Backend Service",

  // GCP Messaging
  [ResourceType.GCP_PUBSUB_TOPIC]: "Pub/Sub Topic",
  [ResourceType.GCP_PUBSUB_SUBSCRIPTION]: "Pub/Sub Sub",
  [ResourceType.GCP_EVENTARC_TRIGGER]: "Eventarc Trigger",
  [ResourceType.GCP_CLOUD_SCHEDULER_JOB]: "Scheduler Job",
  [ResourceType.GCP_CLOUD_TASKS_QUEUE]: "Tasks Queue",

  // GCP Security
  [ResourceType.GCP_IAM_BINDING]: "IAM Binding",
  [ResourceType.GCP_IAM_MEMBER]: "IAM Member",
  [ResourceType.GCP_SERVICE_ACCOUNT]: "Service Account",
  [ResourceType.GCP_KMS_KEY]: "KMS Key",
  [ResourceType.GCP_SECRET_MANAGER_SECRET]: "Secret",

  // GCP API
  [ResourceType.GCP_API_GATEWAY]: "API Gateway",
  [ResourceType.GCP_ENDPOINTS_SERVICE]: "Endpoints",

  // GCP DevOps & operations
  [ResourceType.GCP_ARTIFACT_REGISTRY_REPOSITORY]: "Artifact Registry",
  [ResourceType.GCP_CLOUD_BUILD_TRIGGER]: "Cloud Build Trigger",
  [ResourceType.GCP_LOGGING_SINK]: "Log Sink",

  // Azure Compute
  [ResourceType.AZURE_VIRTUAL_MACHINE]: "Azure VM",
  [ResourceType.AZURE_LINUX_VM]: "Linux VM",
  [ResourceType.AZURE_WINDOWS_VM]: "Windows VM",
  [ResourceType.AZURE_FUNCTION_APP]: "Azure Function",
  [ResourceType.AZURE_KUBERNETES_CLUSTER]: "AKS",
  [ResourceType.AZURE_CONTAINER_GROUP]: "Container Group",
  [ResourceType.AZURE_APP_SERVICE]: "App Service",
  [ResourceType.AZURE_APP_SERVICE_PLAN]: "App Service Plan",
  [ResourceType.AZURE_AVAILABILITY_SET]: "Availability Set",
  [ResourceType.AZURE_CONTAINER_REGISTRY]: "Container Registry",

  // Azure Storage
  [ResourceType.AZURE_STORAGE_ACCOUNT]: "Storage Account",
  [ResourceType.AZURE_COSMOSDB_ACCOUNT]: "Cosmos DB",
  [ResourceType.AZURE_SQL_DATABASE]: "SQL Database",
  [ResourceType.AZURE_SQL_SERVER]: "SQL Server",
  [ResourceType.AZURE_REDIS_CACHE]: "Redis Cache",
  [ResourceType.AZURE_STORAGE_CONTAINER]: "Blob Container",
  [ResourceType.AZURE_POSTGRESQL_FLEXIBLE_SERVER]: "PostgreSQL",

  // Azure Networking
  [ResourceType.AZURE_VIRTUAL_NETWORK]: "VNet",
  [ResourceType.AZURE_SUBNET]: "Subnet",
  [ResourceType.AZURE_LOAD_BALANCER]: "Load Balancer",
  [ResourceType.AZURE_APP_GATEWAY]: "App Gateway",
  [ResourceType.AZURE_DNS_ZONE]: "DNS Zone",
  [ResourceType.AZURE_FRONTDOOR]: "Front Door",
  [ResourceType.AZURE_NSG]: "NSG",
  [ResourceType.AZURE_PUBLIC_IP]: "Public IP",
  [ResourceType.AZURE_NETWORK_INTERFACE]: "NIC",
  [ResourceType.AZURE_PRIVATE_ENDPOINT]: "Private Endpoint",
  [ResourceType.AZURE_PRIVATE_DNS_ZONE]: "Private DNS Zone",
  [ResourceType.AZURE_ROUTE_TABLE]: "Route Table",
  [ResourceType.AZURE_NAT_GATEWAY]: "NAT Gateway",
  [ResourceType.AZURE_BASTION_HOST]: "Bastion",
  [ResourceType.AZURE_VNET_GATEWAY]: "VNet Gateway",

  // Azure Security
  [ResourceType.AZURE_KEY_VAULT]: "Key Vault",
  [ResourceType.AZURE_ROLE_ASSIGNMENT]: "Role Assignment",
  [ResourceType.AZURE_USER_IDENTITY]: "Managed Identity",

  // Azure Messaging
  [ResourceType.AZURE_SERVICEBUS_NAMESPACE]: "Service Bus",
  [ResourceType.AZURE_SERVICEBUS_QUEUE]: "Service Bus Queue",
  [ResourceType.AZURE_SERVICEBUS_TOPIC]: "Service Bus Topic",
  [ResourceType.AZURE_EVENTGRID_TOPIC]: "Event Grid",
  [ResourceType.AZURE_EVENTHUB_NAMESPACE]: "Event Hub",
  [ResourceType.AZURE_EVENTGRID_SYSTEM_TOPIC]: "System Topic",

  // Azure Monitoring
  [ResourceType.AZURE_LOG_ANALYTICS_WORKSPACE]: "Log Analytics",
  [ResourceType.AZURE_APPLICATION_INSIGHTS]: "App Insights",
  [ResourceType.AZURE_MONITOR_ACTION_GROUP]: "Action Group",
  [ResourceType.AZURE_MONITOR_ALERT]: "Alert Rule",

  // Azure API
  [ResourceType.AZURE_API_MANAGEMENT]: "API Management",

  // Azure Grouping
  [ResourceType.AZURE_RESOURCE_GROUP]: "Resource Group",
  [ResourceType.AZURE_DEPLOYMENT]: "Deployment",

  [ResourceType.EVENT_TYPE]: "Event",
  [ResourceType.AUTHORED]: "Node",
  [ResourceType.UNKNOWN]: "Resource",
};

const displayNameOf = (type: ResourceType): string =>
  lookupByType(RESOURCE_DISPLAY_NAMES, type) ?? "Resource";

/**
 * Every lowercase word Mermaid's flowchart lexer rejects as a node or subgraph id, probed
 * against the real parser (11.17), which is case-sensitive here: `End` and `Default` parse
 * fine. A Serverless function key or CFN logical id can be any of them, and one bare
 * keyword fails the whole diagram.
 */
const MERMAID_RESERVED_IDS = new Set([
  "end",
  "style",
  "default",
  "graph",
  "flowchart",
  "subgraph",
  "class",
  "classDef",
  "click",
  "linkStyle",
  "interpolate",
  "href",
  "call",
  "_self",
  "_blank",
  "_parent",
  "_top",
]);

/** ArcSync's parser also reads a bare `direction` as its keyword. */
const ARCSYNC_RESERVED_IDS = new Set([...MERMAID_RESERVED_IDS, "direction"]);

/**
 * Raw node id → Mermaid id, injective over `ids`. Replacing every character outside
 * `[A-Za-z0-9_]` with `_` makes `a-b` and `a.b` collide, so ids that are already valid keep
 * their name and the rest take a `_2`, `_3`… suffix on collision, in sorted raw-id order.
 * Never emits `-`: the layout harnesses split Mermaid's `flowchart-<id>-<n>` element ids on
 * it.
 */
export function mermaidNodeIds(
  ids: Iterable<string>,
  reserved: ReadonlySet<string> = MERMAID_RESERVED_IDS,
): Map<string, string> {
  const result = new Map<string, string>();
  const taken = new Set<string>();
  const rewritten: string[] = [];
  for (const raw of [...new Set(ids)].sort()) {
    if (/^[a-zA-Z0-9_]+$/.test(raw) && !reserved.has(raw)) {
      taken.add(raw);
      result.set(raw, raw);
    } else {
      rewritten.push(raw);
    }
  }
  for (const raw of rewritten) {
    const sanitized = raw.replace(/[^a-zA-Z0-9_]/g, "_");
    const base = reserved.has(sanitized) || !sanitized ? `${sanitized}_` : sanitized;
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
    taken.add(id);
    result.set(raw, id);
  }
  return result;
}

const CATEGORY_TEXT: Readonly<Record<keyof typeof CATEGORY_COLORS, string>> = {
  networking: "#9a3412",
  compute: "#075985",
  storage: "#166534",
  security: "#6b21a8",
  messaging: "#713f12",
  events: "#9d174d",
  infra: "#44403c",
};

const CLASS_DEF_LINES = (
  Object.entries(CATEGORY_COLORS) as [keyof typeof CATEGORY_COLORS, NodeColors][]
).map(([cat, c]) => `classDef ${cat} fill:${c.bg},stroke:${c.border},color:${CATEGORY_TEXT[cat]}`);

const DELTA_CLASS_DEF_LINES = [
  "classDef arcAdded stroke:#16a34a,stroke-width:3px",
  "classDef arcChanged stroke:#d97706,stroke-width:3px,stroke-dasharray:6 3",
];

/** `class a,b cls` statements for the delta ids the rendered graph carries.
 * A separate statement rather than the `:::` suffix, which takes one class
 * and is already spent on the resource category. */
function deltaClassLines(delta: MermaidRenderOptions["delta"], ids: Map<string, string>): string[] {
  if (!delta) return [];
  const lines: string[] = [];
  for (const [cls, nodes] of [
    ["arcAdded", delta.added],
    ["arcChanged", delta.changed],
  ] as const) {
    const classed = nodes.flatMap((n) => ids.get(n.id) ?? []);
    if (classed.length > 0) lines.push(`  class ${classed.join(",")} ${cls}`);
  }
  return lines;
}

function getStyleSuffix(type: ResourceType): string {
  const cls = lookupByType(CATEGORY_BY_TYPE, type);
  return cls ? `:::${cls}` : "";
}

/**
 * Neutralise text destined for a quoted Mermaid label. Names come from arbitrary user IaC
 * and the frontend renders Mermaid with HTML labels, so an unescaped `"` breaks out of the
 * label and `<`/`>` are an HTML-injection vector.
 *
 * Mermaid strips directives before it lexes, so quotes do not protect a `%%{`. A lone `%`
 * stays as written.
 *
 * No `#` may reach Mermaid, so these entities stay named: it reads `#12;` as an entity,
 * turns `&#96;` into a stray `&`, and drops the last `;` of any line that has a `style`
 * attribute and a `#`.
 */
function escapeMermaidLabel(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/#/g, "&num;")
    .replace(/`/g, "&grave;")
    .replace(/%(?=%)/g, "&percnt;");
}

const META_KEY = /^[A-Za-z_$][A-Za-z0-9_$-]*$/;
const MAX_ARCSYNC_PROP_CHARS = 200;
const NON_PROP_KEYS: ReadonlySet<string> = new Set([...AUTHORED_CONTRACT_KEYS, "link"]);

// parseMeta reads `\n`, `\t`, `\r` but not `\uXXXX`, so JSON.stringify's
// escapes for other control characters would come back as literal text.
const metaString = (value: string): string => JSON.stringify(value.replace(/\p{Cc}/gu, " "));
const metaKey = (key: string): string => (META_KEY.test(key) ? key : metaString(key));

function arcsyncIcon(node: ResourceNode): string | undefined {
  if (isAuthored(node)) return stringAttr(node, "icon");
  // Every engine's per-directory grouping is a CLOUDFORMATION_STACK node, so
  // its CloudFormation icon would mislabel a Terraform or Pulumi stack.
  // An unknown node's icon is a display guess from its raw type; written here it
  // would reimport as that service's type and classify the node.
  if (node.type === ResourceType.CLOUDFORMATION_STACK || node.type === ResourceType.UNKNOWN)
    return undefined;
  return iconSubpathForNode(node)
    ?.replace("/", ":")
    .replace(/\.svg$/, "");
}

function arcsyncKind(node: ResourceNode): string | undefined {
  if (isAuthored(node)) return stringAttr(node, "kind");
  const known = lookupByType(RESOURCE_DISPLAY_NAMES, node.type);
  return known && node.type !== ResourceType.UNKNOWN ? known : node.resourceType || known;
}

function scalarEntries(
  attributes: Record<string, unknown> | undefined,
  skip: ReadonlySet<string>,
): string[] {
  const props: string[] = [];
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (skip.has(key)) continue;
    if ((typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean")
      props.push(`${metaKey(key)}: ${value}`);
    else if (typeof value === "string" && value.length <= MAX_ARCSYNC_PROP_CHARS)
      props.push(`${metaKey(key)}: ${metaString(value)}`);
  }
  return props;
}

const arcsyncProps = (node: ResourceNode): string[] =>
  scalarEntries(node.attributes, NON_PROP_KEYS);

/** `["name"]@{ … }`. The bracket label is read up to the next `"` and never
 * entity-decoded, so a name it cannot carry verbatim also goes in the
 * metadata `label`, which the parser takes over the bracket. */
function arcsyncShape(node: ResourceNode): string {
  const name = node.name.replace(/\p{Cc}/gu, " ");
  const bracket = name.replace(/"/g, "'");
  const verbatim = bracket === name && !(name.length >= 2 && /^`.*`$/s.test(name));
  return `["${bracket}"]${arcsyncMeta(node, verbatim ? undefined : name)}`;
}

/** An edge label sits between `|` delimiters the parser closes at the first
 * `|`, quoted or not, and has no metadata fallback, so what it would misread
 * (a `|`, a `"`, wrapping backticks it strips as Markdown) is swapped. */
const arcsyncEdgeLabel = (label: string): string =>
  label
    .replace(/\p{Cc}/gu, " ")
    .replace(/"/g, "'")
    .replace(/\|/g, "¦")
    .replace(/^`(.*)`$/s, "'$1'");

function arcsyncMeta(node: ResourceNode, label?: string): string {
  const entries: string[] = [];
  if (label !== undefined) entries.push(`label: ${metaString(label)}`);
  const icon = arcsyncIcon(node);
  if (icon) entries.push(`icon: ${metaString(icon)}`);
  const kind = arcsyncKind(node);
  if (kind) entries.push(`kind: ${metaString(kind)}`);
  for (const key of ["description", "details", "link"]) {
    const text = stringAttr(node, key);
    if (text) entries.push(`${key}: ${metaString(text)}`);
  }
  for (const [key, color] of Object.entries(authoredColors(node)))
    entries.push(`${key}: ${metaString(color)}`);
  const props = arcsyncProps(node);
  if (props.length > 0) entries.push(`props: { ${props.join(", ")} }`);
  return entries.length > 0 ? `@{ ${entries.join(", ")} }` : "";
}

/**
 * The rail tags this renderer draws: only those of `foldNetworkGlue` and
 * `foldEventLeftovers`, the folds it runs. `filterGraphForDisplay` stamps a `LOGS` rail on
 * every owner of a hidden log group, and drawing those would add a log group's logical id
 * to every Lambda in every PR comment.
 */
export const MERMAID_RAIL_LABELS: ReadonlySet<string> = new Set([
  "ROUTE",
  "PROFILE",
  "INGRESS",
  "EGRESS",
  "LISTENER",
  "SUB",
  "TARGET",
  "NOTIFY",
]);

/**
 * The folded rails a card draws as strips, as extra lines under the node's name. `<br/>` is
 * emitted raw, outside `escapeMermaidLabel`, as the icon `<img>` is: the escape is for the
 * resource name, not the markup around it.
 */
function railLines(node: ResourceNode): string {
  const rails = node.fallbackRails ?? [];
  return rails
    .filter((rail) => MERMAID_RAIL_LABELS.has(rail.label))
    .map((rail) => `<br/>${escapeMermaidLabel(`↳ ${rail.label} ${rail.name}`)}`)
    .join("");
}

function formatNodeLabel(node: ResourceNode, options?: MermaidRenderOptions): string {
  const text =
    escapeMermaidLabel(
      authoredHeaderLabel(node, node.name) ?? `${displayNameOf(node.type)}: ${node.name}`,
    ) + railLines(node);
  if (!options?.iconBaseUrl) return text;

  const iconFile = iconSubpathForNode(node);
  if (!iconFile) return text;

  const iconUrl = `${options.iconBaseUrl}/${iconFile}`;
  return `<img src='${iconUrl}' width='24' height='24' alt='' style='vertical-align:middle;margin-right:6px'/>${text}`;
}

function getSubgraphLabel(node: ResourceNode): string {
  if (node.type === ResourceType.CLOUDFORMATION_STACK) return escapeMermaidLabel(node.name);
  const authored = authoredHeaderLabel(node, node.name);
  if (authored !== undefined) return escapeMermaidLabel(authored);
  const displayName = displayNameOf(node.type);
  const typeLabel = apiGatewayTypeLabel(node);
  return escapeMermaidLabel(
    typeLabel ? `${displayName} (${typeLabel}): ${node.name}` : `${displayName}: ${node.name}`,
  );
}

interface RenderContext {
  containers: Map<string, Set<string>>;
  nodeMap: Map<string, ResourceNode>;
  ids: Map<string, string>;
  lines: string[];
  options?: MermaidRenderOptions;
  rendered: Set<string>;
}

function nodeLine(node: ResourceNode, indent: string, ctx: RenderContext): string {
  if (ctx.options?.syntax === "arcsync")
    return `${indent}${ctx.ids.get(node.id)}${arcsyncShape(node)}`;
  return `${indent}${ctx.ids.get(node.id)}["${formatNodeLabel(node, ctx.options)}"]${getStyleSuffix(node.type)}`;
}

function renderContainer(
  parentId: string,
  childIds: Set<string>,
  indent: string,
  ctx: RenderContext,
): void {
  const parent = ctx.nodeMap.get(parentId);
  // `rendered` doubles as the cycle guard: a cyclic CONTAINS back-edge names a
  // subgraph already open on the stack.
  if (!parent || ctx.rendered.has(parentId)) return;
  ctx.rendered.add(parentId);

  ctx.lines.push(
    ctx.options?.syntax === "arcsync"
      ? `${indent}subgraph ${ctx.ids.get(parentId)}${arcsyncShape(parent)}`
      : `${indent}subgraph ${ctx.ids.get(parentId)}["${getSubgraphLabel(parent)}"]`,
  );
  for (const childId of childIds) {
    // A child that is itself a container renders as a nested subgraph.
    const grandchildren = ctx.containers.get(childId);
    if (grandchildren) {
      renderContainer(childId, grandchildren, `${indent}  `, ctx);
      continue;
    }
    // containerChildSets only names children the graph carries.
    const child = ctx.nodeMap.get(childId) as ResourceNode;
    ctx.rendered.add(childId);
    ctx.lines.push(nodeLine(child, `${indent}  `, ctx));
  }
  ctx.lines.push(`${indent}end`);
}

/** The `kind` `parseArcsync` maps back to each edge type (bundle.ts's
 * `EDGE_TYPES`, inverted). */
const EDGE_KIND_BY_TYPE: Partial<Record<EdgeType, string>> = {
  [EdgeType.REFERENCE]: "sync",
  [EdgeType.EVENT_FLOW]: "async",
  [EdgeType.DEPENDENCY]: "data",
  [EdgeType.NETWORK]: "network",
  [EdgeType.IAM]: "iam",
};
const EDGE_META_SKIP: ReadonlySet<string> = new Set(["kind"]);

/** An edge's `@{ … }` in ArcSync syntax: its kind, when the arrow style alone
 * would read back as another type, and its scalar attributes. */
function arcsyncEdgeMeta(edge: ResourceEdge, dotted: boolean): string {
  const entries: string[] = [];
  const kind = lookupByType(EDGE_KIND_BY_TYPE, edge.type);
  if (kind && kind !== (dotted ? "async" : "sync")) entries.push(`kind: ${metaString(kind)}`);
  entries.push(...scalarEntries(edge.attributes, EDGE_META_SKIP));
  return entries.length > 0 ? `@{ ${entries.join(", ")} }` : "";
}

function edgeLine(edge: ResourceEdge, ids: Map<string, string>, arcsync: boolean): string {
  const source = ids.get(edge.source);
  const target = ids.get(edge.target);
  const text = edge.label && (arcsync ? arcsyncEdgeLabel : escapeMermaidLabel)(edge.label);
  // Async edges are dotted, as are best-effort cross-engine matches (literal/ARN,
  // not a real reference in either engine's source): the same visual distinction
  // the canvas makes with a dashed stroke, so an exported Mermaid artifact never
  // presents a guess as a parsed fact.
  const dotted = edge.type === EdgeType.EVENT_FLOW || isInferredEdge(edge);
  const shaft = dotted ? "-.-" : "--";
  const meta = arcsync ? arcsyncEdgeMeta(edge, dotted) : "";
  const label = text || meta ? `|"${text || ""}"|${meta}` : "";

  // Mermaid's flowchart grammar has no one-sided `<--` link, so a reverse
  // edge swaps its endpoints and draws a forward arrow.
  if (edge.direction === "reverse") return `  ${target} ${shaft}>${label} ${source}`;
  const tail = edge.direction === "bidirectional" ? "<" : "";
  return `  ${source} ${tail}${shaft}>${label} ${target}`;
}

export function renderMermaid(graph: ArchGraph, options?: MermaidRenderOptions): string {
  // `foldNetworkGlue` trades a node for a labelled edge and a line of text, both of which
  // Mermaid can draw. The canvas's other later folds need a drawn affordance it lacks, such
  // as a route table's rows, so they do not run here.
  const transformed = foldNetworkGlue(prepare(graph, { eventFlows: options?.eventFlows }));
  const arcsync = options?.syntax === "arcsync";
  const delta = arcsync ? undefined : options?.delta;
  const lines: string[] = [
    graph.metadata?.rankdir === "LR" ? "graph LR" : "graph TD",
    ...(arcsync ? [] : CLASS_DEF_LINES.map((l) => `  ${l}`)),
    ...(delta ? DELTA_CLASS_DEF_LINES.map((l) => `  ${l}`) : []),
  ];

  // Where each node is drawn, first parent wins (`containment.ts`).
  //
  // `containedNodes` comes from the children containers won, not from every CONTAINS
  // target: a node whose only claimant is a container the graph does not carry would
  // otherwise be marked contained, emitted by no block, and vanish.
  const containers = containerChildSets(transformed);
  const containedNodes = new Set<string>();
  for (const children of containers.values()) {
    for (const childId of children) containedNodes.add(childId);
  }

  const nodeMap = new Map(transformed.nodes.map((n) => [n.id, n]));
  const ids = mermaidNodeIds(nodeMap.keys(), arcsync ? ARCSYNC_RESERVED_IDS : undefined);
  const ctx: RenderContext = { containers, nodeMap, ids, lines, options, rendered: new Set() };

  // Root containers first. The second pass picks up a CONTAINS cycle, which has no root. It
  // starts from the first ancestor on the cycle, so a container nested under it is drawn
  // inside its parent.
  for (const [parentId, childSet] of containers) {
    if (containedNodes.has(parentId)) continue;
    renderContainer(parentId, childSet, "  ", ctx);
  }
  const parentEntry = new Map<string, [string, Set<string>]>();
  for (const entry of containers) for (const kid of entry[1]) parentEntry.set(kid, entry);
  for (const entry of containers) {
    if (ctx.rendered.has(entry[0])) continue;
    let at = entry;
    const seen = new Set<string>();
    while (!seen.has(at[0])) {
      seen.add(at[0]);
      at = parentEntry.get(at[0]) ?? at;
    }
    renderContainer(at[0], at[1], "  ", ctx);
  }

  for (const node of transformed.nodes) {
    if (ctx.rendered.has(node.id)) continue;
    ctx.rendered.add(node.id);
    lines.push(nodeLine(node, "  ", ctx));
  }

  lines.push(...deltaClassLines(delta, ids));

  for (const edge of transformed.edges) {
    if (edge.type === EdgeType.CONTAINS) continue;
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue;
    lines.push(edgeLine(edge, ids, arcsync));
  }

  return `${lines.join("\n")}\n`;
}
