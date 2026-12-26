import type { StickyNote } from "../collab/types.js";

export enum ResourceType {
  EC2_INSTANCE = "aws_instance",
  LAMBDA_FUNCTION = "aws_lambda_function",
  ECS_SERVICE = "aws_ecs_service",
  S3_BUCKET = "aws_s3_bucket",
  DYNAMODB_TABLE = "aws_dynamodb_table",
  RDS_INSTANCE = "aws_db_instance",
  EC2_VPC = "aws_vpc",
  EC2_SUBNET = "aws_subnet",
  EC2_SECURITY_GROUP = "aws_security_group",
  ELB_LOAD_BALANCER = "aws_lb",
  IAM_ROLE = "aws_iam_role",
  IAM_POLICY = "aws_iam_policy",
  /** The join between an EC2 instance and its role. Folded onto the instance
   * as a `PROFILE` rail by `foldNetworkGlue`. */
  IAM_INSTANCE_PROFILE = "aws_iam_instance_profile",
  APIGW_REST_API = "aws_api_gateway_rest_api",
  APIGW_V2_API = "aws_apigatewayv2_api",
  SQS_QUEUE = "aws_sqs_queue",
  CLOUDFRONT_DISTRIBUTION = "aws_cloudfront_distribution",
  CLOUDFRONT_FUNCTION = "aws_cloudfront_function",
  ROUTE53_ZONE = "aws_route53_zone",
  ROUTE53_RECORD = "aws_route53_record",
  ACM_CERTIFICATE = "aws_acm_certificate",
  EVENTBRIDGE_RULE = "aws_cloudwatch_event_rule",
  SNS_TOPIC = "aws_sns_topic",
  APIGW_V2_ROUTE = "aws_apigatewayv2_route",
  APIGW_V2_INTEGRATION = "aws_apigatewayv2_integration",

  // REST (v1) API Gateway — resources form a tree (parent_id/ParentId/parentId
  // references), unlike v2's single route_key string. See routeTable.ts.
  APIGW_REST_RESOURCE = "aws_api_gateway_resource",
  APIGW_REST_METHOD = "aws_api_gateway_method",
  APIGW_REST_INTEGRATION = "aws_api_gateway_integration",

  // EC2 / Networking (new)
  EC2_NAT_GATEWAY = "aws_nat_gateway",
  EC2_INTERNET_GATEWAY = "aws_internet_gateway",
  EC2_VPC_ENDPOINT = "aws_vpc_endpoint",
  EC2_TRANSIT_GATEWAY = "aws_ec2_transit_gateway",
  EC2_EIP = "aws_eip",
  EC2_ROUTE_TABLE = "aws_route_table",
  /** Its entries fold onto it as `INGRESS`/`EGRESS` rails and its subnet
   * associations into `Subnet -> NACL` edges (`foldNetworkGlue`). */
  EC2_NETWORK_ACL = "aws_network_acl",

  // Networking "join" resources, which express a relationship rather than a thing.
  // `foldNetworkGlue` folds them at display time, but an unfolded graph (the account
  // export, a `Route` whose table was filtered away) still has to draw them as something
  // better than `UNKNOWN`.
  EC2_ROUTE_TABLE_ASSOCIATION = "aws_route_table_association",
  EC2_ROUTE = "aws_route",
  EC2_INTERNET_GATEWAY_ATTACHMENT = "aws_internet_gateway_attachment",

  // ECS (new)
  ECS_CLUSTER = "aws_ecs_cluster",
  ECS_TASK_DEFINITION = "aws_ecs_task_definition",

  // EKS
  EKS_CLUSTER = "aws_eks_cluster",

  // Step Functions
  SFN_STATE_MACHINE = "aws_sfn_state_machine",
  /** A single ASL state inside a state machine. Synthesised by
   * `expandStateMachines` at display time — never parsed, never persisted. */
  SFN_STATE = "aws_sfn_state",
  /** One entity of a data store's model (an ER diagram card). Synthesised by
   * `expandStateMachines` at display time — never parsed, never persisted. */
  DATA_ENTITY = "data_entity",

  // Auto Scaling
  AUTOSCALING_GROUP = "aws_autoscaling_group",

  // RDS (new)
  RDS_CLUSTER = "aws_rds_cluster",

  // ElastiCache
  ELASTICACHE_CLUSTER = "aws_elasticache_cluster",

  // OpenSearch
  OPENSEARCH_DOMAIN = "aws_opensearch_domain",

  // EFS
  EFS_FILE_SYSTEM = "aws_efs_file_system",

  // Redshift
  REDSHIFT_CLUSTER = "aws_redshift_cluster",

  // Security / Auth (new)
  COGNITO_USER_POOL = "aws_cognito_user_pool",
  WAF_WEB_ACL = "aws_wafv2_web_acl",
  KMS_KEY = "aws_kms_key",
  SECRETSMANAGER_SECRET = "aws_secretsmanager_secret",

  // Events / Streaming (new)
  EVENTBRIDGE_BUS = "aws_cloudwatch_event_bus",
  KINESIS_STREAM = "aws_kinesis_stream",
  KINESIS_FIREHOSE = "aws_kinesis_firehose_delivery_stream",
  MSK_CLUSTER = "aws_msk_cluster",

  // Container Registry
  ECR_REPOSITORY = "aws_ecr_repository",

  // CI/CD
  CODEPIPELINE_PIPELINE = "aws_codepipeline",
  CODEBUILD_PROJECT = "aws_codebuild_project",

  // AppSync
  APPSYNC_API = "aws_appsync_graphql_api",

  // Grouping / containers
  CLOUDFORMATION_STACK = "aws_cloudformation_stack",

  // Management & governance
  SSM_PARAMETER = "aws_ssm_parameter",
  SSM_DOCUMENT = "aws_ssm_document",
  CLOUDWATCH_ALARM = "aws_cloudwatch_metric_alarm",
  CLOUDWATCH_DASHBOARD = "aws_cloudwatch_dashboard",
  CLOUDWATCH_LOG_METRIC_FILTER = "aws_cloudwatch_log_metric_filter",
  CLOUDTRAIL_TRAIL = "aws_cloudtrail",
  GUARDDUTY_DETECTOR = "aws_guardduty_detector",
  BUDGETS_BUDGET = "aws_budgets_budget",

  // Analytics
  GLUE_DATABASE = "aws_glue_catalog_database",
  GLUE_TABLE = "aws_glue_catalog_table",
  GLUE_JOB = "aws_glue_job",
  GLUE_CRAWLER = "aws_glue_crawler",
  ATHENA_WORKGROUP = "aws_athena_workgroup",
  OPENSEARCH_SERVERLESS_COLLECTION = "aws_opensearchserverless_collection",

  // Bedrock
  BEDROCK_AGENT = "aws_bedrockagent_agent",
  BEDROCK_KNOWLEDGE_BASE = "aws_bedrockagent_knowledge_base",
  BEDROCK_DATA_SOURCE = "aws_bedrockagent_data_source",

  // EventBridge Scheduler
  SCHEDULER_SCHEDULE = "aws_scheduler_schedule",

  // Batch
  BATCH_COMPUTE_ENVIRONMENT = "aws_batch_compute_environment",
  BATCH_JOB_QUEUE = "aws_batch_job_queue",
  BATCH_JOB_DEFINITION = "aws_batch_job_definition",

  // Backup
  BACKUP_PLAN = "aws_backup_plan",
  BACKUP_VAULT = "aws_backup_vault",

  // GCP Compute
  GCP_COMPUTE_INSTANCE = "google_compute_instance",
  GCP_CONTAINER_CLUSTER = "google_container_cluster",
  GCP_CLOUD_RUN_SERVICE = "google_cloud_run_service",
  GCP_CLOUD_FUNCTION = "google_cloudfunctions_function",
  GCP_APP_ENGINE = "google_app_engine_application",
  GCP_CLOUD_RUN_JOB = "google_cloud_run_v2_job",
  GCP_WORKFLOW = "google_workflows_workflow",

  // GCP Storage
  GCP_STORAGE_BUCKET = "google_storage_bucket",
  GCP_BIGQUERY_DATASET = "google_bigquery_dataset",
  GCP_SQL_INSTANCE = "google_sql_database_instance",
  GCP_SPANNER_INSTANCE = "google_spanner_instance",
  GCP_FIRESTORE_DATABASE = "google_firestore_database",
  GCP_REDIS_INSTANCE = "google_redis_instance",
  GCP_BIGTABLE_INSTANCE = "google_bigtable_instance",
  GCP_BIGQUERY_TABLE = "google_bigquery_table",

  // GCP Networking
  GCP_COMPUTE_NETWORK = "google_compute_network",
  GCP_COMPUTE_SUBNETWORK = "google_compute_subnetwork",
  GCP_FORWARDING_RULE = "google_compute_forwarding_rule",
  GCP_DNS_ZONE = "google_dns_managed_zone",
  GCP_SECURITY_POLICY = "google_compute_security_policy",
  GCP_COMPUTE_ROUTER = "google_compute_router",
  GCP_COMPUTE_FIREWALL = "google_compute_firewall",
  GCP_COMPUTE_ADDRESS = "google_compute_address",
  GCP_DNS_RECORD_SET = "google_dns_record_set",
  GCP_ROUTER_NAT = "google_compute_router_nat",
  GCP_VPC_ACCESS_CONNECTOR = "google_vpc_access_connector",
  GCP_BACKEND_SERVICE = "google_compute_backend_service",

  // GCP Messaging
  GCP_PUBSUB_TOPIC = "google_pubsub_topic",
  GCP_PUBSUB_SUBSCRIPTION = "google_pubsub_subscription",
  GCP_EVENTARC_TRIGGER = "google_eventarc_trigger",
  GCP_CLOUD_SCHEDULER_JOB = "google_cloud_scheduler_job",
  GCP_CLOUD_TASKS_QUEUE = "google_cloud_tasks_queue",

  // GCP Security
  GCP_IAM_BINDING = "google_project_iam_binding",
  GCP_IAM_MEMBER = "google_project_iam_member",
  GCP_SERVICE_ACCOUNT = "google_service_account",
  GCP_KMS_KEY = "google_kms_crypto_key",
  GCP_SECRET_MANAGER_SECRET = "google_secret_manager_secret",

  // GCP API
  GCP_API_GATEWAY = "google_api_gateway_api",
  GCP_ENDPOINTS_SERVICE = "google_endpoints_service",

  // GCP DevOps & operations
  GCP_ARTIFACT_REGISTRY_REPOSITORY = "google_artifact_registry_repository",
  GCP_CLOUD_BUILD_TRIGGER = "google_cloudbuild_trigger",
  GCP_LOGGING_SINK = "google_logging_project_sink",

  // Azure Compute
  AZURE_VIRTUAL_MACHINE = "azurerm_virtual_machine",
  AZURE_LINUX_VM = "azurerm_linux_virtual_machine",
  AZURE_WINDOWS_VM = "azurerm_windows_virtual_machine",
  AZURE_FUNCTION_APP = "azurerm_function_app",
  AZURE_KUBERNETES_CLUSTER = "azurerm_kubernetes_cluster",
  AZURE_CONTAINER_GROUP = "azurerm_container_group",
  AZURE_APP_SERVICE = "azurerm_app_service",
  AZURE_APP_SERVICE_PLAN = "azurerm_service_plan",
  AZURE_AVAILABILITY_SET = "azurerm_availability_set",
  AZURE_CONTAINER_REGISTRY = "azurerm_container_registry",

  // Azure Storage
  AZURE_STORAGE_ACCOUNT = "azurerm_storage_account",
  AZURE_COSMOSDB_ACCOUNT = "azurerm_cosmosdb_account",
  AZURE_SQL_DATABASE = "azurerm_mssql_database",
  AZURE_SQL_SERVER = "azurerm_mssql_server",
  AZURE_REDIS_CACHE = "azurerm_redis_cache",
  AZURE_STORAGE_CONTAINER = "azurerm_storage_container",
  AZURE_POSTGRESQL_FLEXIBLE_SERVER = "azurerm_postgresql_flexible_server",

  // Azure Networking
  AZURE_VIRTUAL_NETWORK = "azurerm_virtual_network",
  AZURE_SUBNET = "azurerm_subnet",
  AZURE_LOAD_BALANCER = "azurerm_lb",
  AZURE_APP_GATEWAY = "azurerm_application_gateway",
  AZURE_DNS_ZONE = "azurerm_dns_zone",
  AZURE_FRONTDOOR = "azurerm_frontdoor",
  AZURE_NSG = "azurerm_network_security_group",
  AZURE_PUBLIC_IP = "azurerm_public_ip",
  AZURE_NETWORK_INTERFACE = "azurerm_network_interface",
  AZURE_PRIVATE_ENDPOINT = "azurerm_private_endpoint",
  AZURE_PRIVATE_DNS_ZONE = "azurerm_private_dns_zone",
  AZURE_ROUTE_TABLE = "azurerm_route_table",
  AZURE_NAT_GATEWAY = "azurerm_nat_gateway",
  AZURE_BASTION_HOST = "azurerm_bastion_host",
  AZURE_VNET_GATEWAY = "azurerm_virtual_network_gateway",

  // Azure Security
  AZURE_KEY_VAULT = "azurerm_key_vault",
  AZURE_ROLE_ASSIGNMENT = "azurerm_role_assignment",
  AZURE_USER_IDENTITY = "azurerm_user_assigned_identity",

  // Azure Messaging
  AZURE_SERVICEBUS_NAMESPACE = "azurerm_servicebus_namespace",
  AZURE_SERVICEBUS_QUEUE = "azurerm_servicebus_queue",
  AZURE_SERVICEBUS_TOPIC = "azurerm_servicebus_topic",
  AZURE_EVENTGRID_TOPIC = "azurerm_eventgrid_topic",
  AZURE_EVENTHUB_NAMESPACE = "azurerm_eventhub_namespace",
  AZURE_EVENTGRID_SYSTEM_TOPIC = "azurerm_eventgrid_system_topic",

  // Azure Monitoring
  AZURE_LOG_ANALYTICS_WORKSPACE = "azurerm_log_analytics_workspace",
  AZURE_APPLICATION_INSIGHTS = "azurerm_application_insights",
  AZURE_MONITOR_ACTION_GROUP = "azurerm_monitor_action_group",
  AZURE_MONITOR_ALERT = "azurerm_monitor_metric_alert",

  // Azure API
  AZURE_API_MANAGEMENT = "azurerm_api_management",

  // Azure Grouping
  AZURE_RESOURCE_GROUP = "azurerm_resource_group",
  AZURE_DEPLOYMENT = "azurerm_resource_group_template_deployment",

  // Synthetic node type: an event/message type extracted from IaC event
  // semantics (EventBridge patterns, SNS filter policies). Never emitted by
  // parsers — only by the extractEventFlows display-time pass.
  EVENT_TYPE = "arcsync_event_type",

  // A hand-authored node, not a cloud resource: see `authored.ts`.
  AUTHORED = "authored",

  UNKNOWN = "unknown",
}

export enum EdgeType {
  REFERENCE = "reference",
  DEPENDENCY = "dependency",
  NETWORK = "network",
  IAM = "iam",
  CONTAINS = "contains",
  EVENT_FLOW = "event-flow",
}

export type EdgeDirection = "forward" | "reverse" | "bidirectional";

/** The IaC project types ArcSync detects and parses. Spelled as an array so the
 * set is enumerable at runtime — the agent-facing docs guard walks it to assert
 * every shipped parser is named as supported, which a bare type union cannot do.
 * Adding an engine here fails that guard until the docs name it. */
export const ALL_PROJECT_TYPES = [
  "terraform",
  "cdk",
  "cloudformation",
  "arm",
  "pulumi",
  "serverless",
] as const;

export type ProjectType = (typeof ALL_PROJECT_TYPES)[number];

/** The engines one multi-engine parse can combine. */
export type IacEngine = Extract<ProjectType, "terraform" | "cloudformation" | "serverless">;

/**
 * The engines ArcSync executes server-side, in a per-language sandbox builder, and the only
 * ones `checkAndConsumeSynth` meters. Everything else parses statically at almost no cost.
 *
 * Shared with the sandbox router, which decides whether to charge. An engine metered here
 * with no path through the Action leaves its users only the quota or an upgrade (#1083).
 */
export const SERVER_SYNTH_ENGINES = ["cdk", "pulumi"] as const;

export type ServerSynthEngine = (typeof SERVER_SYNTH_ENGINES)[number];

/**
 * The engines the GitHub Action can upload an artifact for: a directory of
 * `*.template.json`, or a plan file from `terraform show -json` or `pulumi preview
 * --save-plan`.
 *
 * Must stay a superset of `SERVER_SYNTH_ENGINES`, so every metered engine has a free path;
 * `workflowPr.test.ts` pins that. The docs guard reads this list too.
 */
export const ACTION_UPLOADABLE_ENGINES = [...SERVER_SYNTH_ENGINES, "terraform"] as const;

const SERVER_SYNTH_SET: ReadonlySet<string> = new Set(SERVER_SYNTH_ENGINES);

/** Reads `SERVER_SYNTH_ENGINES`, never its own copy of the literals. */
export const isServerSynthEngine = (
  projectType: ProjectType | null | undefined,
): projectType is ServerSynthEngine =>
  typeof projectType === "string" && SERVER_SYNTH_SET.has(projectType);

/** What the local-folder upload lane accepts, on both sides of the wire.
 * `mixed` is the scan verdict for a folder holding more than one `IacEngine`;
 * ARM and Pulumi have neither local-scan detection nor an upload path. */
export type UploadProjectType = Exclude<ProjectType, "arm" | "pulumi"> | "mixed";

/** What a JOB or CANON row and the parser event actually carry: a `ProjectType`,
 * or `mixed` once more than one `IacEngine` was combined. */
export type StoredProjectType = ProjectType | "mixed";

/** The authorizer guarding a route. `name` is the authorizer resource's name
 * when one is referenced, else the bare authorization type (e.g. "AWS_IAM"). */
export interface RouteAuthorizer {
  name: string;
  type: string;
}

export interface RouteTableRow {
  method: string;
  path: string;
  /** Target node id. Absent for routes with no outgoing integration edges or
   * orphaned targets not in the graph. */
  targetId?: string;
  /** The integration resource's name (e.g. `GetLobbyIntegration`), not its
   * `IntegrationType`. */
  integrationName?: string;
  hasInvokePermission: boolean;
  /** Original route node id — the stable identity a row keeps after it stops
   * being a node. ⌘F results and inspector selections resolve against this. */
  sourceRouteId: string;
  /** Absent for an unauthenticated route (no authorizer, or AuthorizationType
   * "NONE"). */
  authorizer?: RouteAuthorizer;
}

/** A path-prefix bucket of routes. `rowIndices` index into `RouteTable.rows`,
 * so a group never copies row data and row order is preserved. */
export interface RouteGroup {
  prefix: string;
  rowIndices: number[];
}

/** One drawn edge at the collapsed (1a) zoom level: the API's fanout to a
 * single λ target, weighted by how many routes it carries. */
export interface RouteEdgeSummary {
  targetId: string;
  routeCount: number;
}

export interface RouteTable {
  rows: RouteTableRow[];
  chips: string[];
  protocolLabel: string;
  /** Distinct authorizer names across all rows, in first-appearance order.
   * Drives the collapsed (1a) card's badge. */
  authorizers: string[];
  groups: RouteGroup[];
}

/** A 1:1 fallback resource folded into the node that declares it — a queue's
 * dead-letter queue, a Lambda's `DeadLetterConfig` target. Drawn as a strip
 * fused to the bottom of the parent's box. See `foldFallbackNodes`. */
export interface FallbackRail {
  /** The folded node's id — the identity the rail keeps after it stops being a
   * node. Both renderers and ⌘F key `DiagramOverrides.labels` off it, so a
   * resource the viewer renamed before it folded still shows, and is still
   * found by, the name they gave it. */
  nodeId: string;
  /** The folded node's own name. Read through `labels[nodeId]` at every draw
   * and match site, never directly — see `nodeId`. */
  name: string;
  /** Short type tag drawn ahead of the name ("DLQ", "ON FAIL", "LOGS"). */
  label: string;
  /** Lines the canvas drops into the rail when the parent is selected —
   * `maxReceiveCount 3`, `retention 14d · fifo false`. May be empty. */
  policy: string[];
  /** The rails a counted strip (`5 alarms`) stands for. Its own `nodeId` names
   * no resource, so renames, search and the inspector read these. */
  folded?: FallbackRail[];
}

/** One Application Auto Scaling policy, reduced to the row the inspector draws.
 * Composed in core rather than in the frontend so the canvas rail and the
 * inspector cannot start phrasing the same policy two different ways. */
export interface ScalingPolicy {
  /** The folded policy's id. Kept for the same reason `FallbackRail.nodeId` is:
   * it is the identity a viewer's rename and a ⌘F match key off. */
  nodeId: string;
  name: string;
  /** Which way it moves capacity. `track` covers the policies that move it to a
   * level rather than by an amount — target tracking, which goes both ways, and
   * exact capacity, which goes neither. */
  direction: "up" | "down" | "track";
  /** CloudWatch metric, e.g. `CPUUtilization`. Absent on a step policy whose
   * driving alarm names none. */
  metric?: string;
  /** What makes it fire — `> 70% for 2 min`, `target 65%`. Absent on a step
   * policy with no alarm to read it from: the policy resource does not carry a
   * threshold, so there is nothing honest to print. */
  trigger?: string;
  /** What it does when it fires — `+1`, `−1`, `tracking`. */
  effect: string;
  /** Cooldown in seconds, when the policy declares one. */
  cooldown?: number;
}

/** One container out of a task definition's `container_definitions`, reduced to
 * what the card rail and the inspector show. Counts rather than contents for
 * environment and secrets — a name/value list belongs in the dialog, and a
 * secret's value must never be near either. */
export interface TaskContainer {
  name: string;
  image?: string;
  essential?: boolean;
  ports: number[];
  environmentCount: number;
  secretCount: number;
  logGroup?: string;
}

/** An `aws_ecs_task_definition` folded onto the service that runs it by
 * `foldEcsTopology`. Display-time only: never parsed, never persisted, never
 * written to the canonical stored graph — the same lifecycle as `ScalingSpec`. */
export interface TaskSpec {
  taskNodeId: string;
  taskName: string;
  family?: string;
  cpu?: string;
  memory?: string;
  networkMode?: string;
  launchType?: string;
  requiresCompatibilities: string[];
  containers: TaskContainer[];
  /** True when `container_definitions` could not be read as data — a `file()`
   * or `templatefile()` definition the parser left as a raw string. The panel
   * says so; showing zero containers where there are two is worse than saying
   * it could not read them. */
  containersUnresolved: boolean;
}

/** An `aws_appautoscaling_target` and its policies, folded onto the service they
 * scale by `foldAutoscaling`. Display-time only: never parsed, never persisted,
 * never written to the canonical stored graph. */
export interface ScalingSpec {
  targetNodeId: string;
  targetName: string;
  minCapacity?: number;
  maxCapacity?: number;
  /** The service's own `desired_count`, and ONLY when it is a literal number.
   * The common real spelling is an unresolved interpolation, which must leave
   * this undefined rather than render a capacity marker at a guessed position. */
  desiredCount?: number;
  scalableDimension?: string;
  serviceNamespace?: string;
  policies: ScalingPolicy[];
  /**
   * Alarms this fold also removed. One that also pages elsewhere keeps its node and is
   * absent here.
   *
   * Names, not a count, because `computeMatches` searches them on the service; `nodeId`
   * keys a viewer's rename override.
   */
  foldedAlarms: { nodeId: string; name: string }[];
}

export interface ResourceNode {
  id: string;
  type: ResourceType;
  provider: string;
  name: string;
  /** The title its source gives it, where `name` is a declared name instead
   * because other resources share that title. */
  writtenTitle?: string;
  resourceType: string;
  attributes: Record<string, unknown>;
  /**
   * Parser provenance: the `attributes`-relative key paths whose value was decoded from a
   * `jsonencode(...)` expression. Set by `hclParser` and persisted.
   *
   * A path rather than a top-level key, because hcl2json lifts a nested block to a
   * top-level key, and one `jsonencode` under an EventBridge pipe's `source_parameters`
   * would mark its `dead_letter_config` sibling too. Array indices are omitted.
   *
   * `foldFallbackNodes` reads it: inside a decoded document the keys are the author's, so a
   * fallback-shaped one is a collision that would delete a real resource. Segments keep the
   * parser's spelling; the reader normalizes them.
   */
  decodedPaths?: string[][];
  /** Parser provenance: `attributes` keys whose value AWS CDK filled in because
   * the author gave none (a security group's `GroupDescription` is its
   * construct path). The value stays in `attributes` for the inspector; a card
   * neither leads with it nor draws it as a row. Set by `cfnParser`, which is
   * the only parser that sees the `aws:cdk:path` the comparison needs. */
  cdkDefaults?: string[];
  position?: { x: number; y: number };
  size?: { width: number; height: number };
  /** A container's corner as layout placed it, before any pin moved or grew
   * it: what a `StoredPosition` inside it is measured from. Set by
   * `layoutGraph`, never persisted. */
  pinOrigin?: { x: number; y: number };
  /** On an open container, the boxes around members placed by hand too far away
   * for its own box to reach. Display-time only, stamped by `layoutGraph`. */
  outposts?: Array<{ x: number; y: number; width: number; height: number }>;
  /** Synthesized by the display-time `collapseRouteTables` pass. Never parsed,
   * never persisted. */
  routeTable?: RouteTable;
  /**
   * Folded resources drawn as strips under the card. Several display-time passes add to
   * it, so append and never replace: `filterGraphForDisplay` stamps a LOGS rail for an
   * owned log group (#617), then the fold passes add theirs. Never parsed or stored, but the
   * filter's half does appear in API responses and in regenerated layout-QA fixtures.
   */
  fallbackRails?: FallbackRail[];
  /**
   * How many networking join resources `foldNetworkGlue` found that this node owns.
   * Display-time only, like `fallbackRails`.
   *
   * Stamped whether or not the joins folded: the per-node caret shows this number and must
   * not disappear when the node is expanded.
   */
  networkGlue?: number;
  /** Application Auto Scaling folded onto this service by `foldAutoscaling`.
   * Same display-time-only lifecycle as `fallbackRails`. */
  scaling?: ScalingSpec;
  /** Task definition folded onto this service by `foldEcsTopology`. Same
   * display-time-only lifecycle as `scaling`. */
  task?: TaskSpec;
  /**
   * Ids a dropped `AWS::Lambda::Permission` node linked this node to, stamped by
   * `filterGraphForDisplay` so `collapseRouteTables` can still set a route row's invoke
   * shield. Never parsed or stored, but it appears in API responses and in the committed
   * layout-QA fixtures.
   */
  invokePermissionPeers?: string[];
  /** Names of the API Gateway stages that referenced this API, stamped by
   * `filterGraphForDisplay` so `collapseRouteTables` can still show the stage
   * in the table header once the stage node itself is hidden (#673). Same
   * display-time-only lifecycle as `invokePermissionPeers`. */
  apiStageNames?: string[];
  /** Which IaC engine declared this resource. Set by `mergeEngineGraphs` on a
   * multi-engine parse and persisted; absent on single-engine graphs. Also
   * stamped at display time by `extractEventFlows` on a derived event node,
   * which no engine declares — see `resolveEventEngine` for what it inherits
   * from and why `groupByEngine` needs it. */
  engine?: IacEngine;
}

/** Where an ASL transition came from. Lives here rather than in
 * `stateMachine.ts` because `ResourceEdge` carries it and `stateMachine.ts`
 * already imports this module — the other direction would be a cycle. */
export type AslTransitionKind = "next" | "choice" | "default" | "catch";

export interface ResourceEdge {
  id: string;
  source: string;
  target: string;
  type: EdgeType;
  label?: string;
  /** Set by `expandStateMachines` on a flow edge between two ASL states, so the
   * canvas can colour an error path apart from a happy one. Display-time only,
   * never persisted. */
  aslTransition?: AslTransitionKind;
  direction?: EdgeDirection;
  points?: Array<{ x: number; y: number }>;
  /**
   * Laid-out box for `label`, set by `layoutGraph` only when the Mermaid engine ran and
   * `label` is set. Dagre convention: `x`/`y` are the box's centre, not its top-left. See
   * `AdapterResult.edgeLabelRects`.
   */
  labelRect?: { x: number; y: number; width: number; height: number };
  /** Index of the route-table row this edge leaves from. Set by
   * `collapseRouteTables`; drives row-anchored edge geometry. */
  rowIndex?: number;
  /** Set by `collapseRouteTables` on an edge it re-pointed off a folded
   * authorizer onto the API. Marks the edge as "this is what guards the API",
   * NOT "this table owns this λ" — `routeTargetIds` must not count it as an
   * inbound source, or a λ backing one API's authorizer loses its chip column
   * in an unrelated API's table (#654). Display-time only, never persisted. */
  viaAuthorizer?: boolean;
  /**
   * Set by `collapseRouteTables` on a CONTAINS edge it minted to re-parent a dissolved
   * API's child onto the API's own container. It carries group membership but not "leave
   * this node's position alone": the child was laid out without that parent, so
   * `placeRouteTargets`' band sweep must stay free to move it. Display-time only.
   */
  viaPromotion?: boolean;
  /**
   * The parent property whose value produced this edge, as the parser spelled it
   * (`redrive_policy`). Set at parse time and persisted, unlike the two markers above.
   *
   * `foldFallbackNodes` normally finds this by walking `attributes`, but `terraform show
   * -json` resolves references to ARNs and a Pulumi plan replaces them with a sentinel.
   * Both parsers still know the property when they mint the edge, so they record it here.
   * The Pulumi parser records it on every edge (see `isFallbackProperty`).
   *
   * A graph stored before this shipped has no value, so the attribute walk stays the
   * primary mechanism.
   */
  viaProperty?: string;
  /**
   * Which networking join resource `foldNetworkGlue` folded away to mint this edge.
   * Display-time only.
   *
   * It gives the edge's `label` precedence in `classifyEdgeSemantics`, whose endpoint-type
   * heuristics would call a RouteTable → EC2 instance edge "invokes".
   */
  viaFold?: NetworkGlueKind;
  /** `false` on a reference between functions whose source is known to hold no
   * permission to invoke, so the edge is not drawn as a call. Absent when it
   * may, or when its role could not be read in full. Set at parse time and persisted. */
  mayInvoke?: false;
  /** Set by `inferCrossEngineEdges` on an edge inferred from literal string
   * matching across two engines. Best-effort — the canvas renders these dashed
   * and the display filter can hide them. Persisted. */
  inferredCrossEngine?: true;
  /** Set by `inferExternalSystems` on an edge read from a name rather than a
   * value. Drawn dashed, as `inferredCrossEngine` is. Persisted. */
  inferred?: true;
  /** An authored edge's metadata other than its `kind`. Never set by a parser. */
  attributes?: Record<string, unknown>;
}

/**
 * The networking join resources `foldNetworkGlue` folds into an edge. Here rather than in
 * that pass because `ResourceEdge` carries one, and a type must not import from a display
 * pass. `instanceProfile` is absent: it folds to a rail only.
 */
export type NetworkGlueKind =
  | "routeTableAssociation"
  | "route"
  | "gatewayAttachment"
  | "securityGroupRule"
  | "listener"
  | "networkAclAssociation";

export interface GraphMetadata {
  source: ProjectType;
  generatedAt: string;
  sourceFiles?: string[];
  /**
   * The exact id prefixes `mergePrefixedGraphs` used to merge several source documents into
   * this graph. `groupByStack` treats each as a real container whatever it looks like.
   * Unset for a single document.
   */
  stackPrefixes?: string[];
  /**
   * What `groupByStack` titles a stack's container, by id prefix, where the prefix alone
   * misleads: a Terraform module drawn once for five calls (`forwarder ×5`), or
   * `network-2`, which is really `prod/network`. Lists only the prefixes that need one.
   */
  stackLabels?: Record<string, string>;
  /**
   * The author's top-level layout direction for a hand-authored graph (a Mermaid
   * `direction`). `layoutGraph` uses it when the caller passes no `rankdir`, and
   * `renderMermaid` emits it. Parsers never set it.
   */
  rankdir?: GraphRankdir;
  /** Set on a graph built from ArcSync diagram syntax rather than parsed IaC. */
  authored?: true;
  /**
   * Set once data stores' models were attached (`attachAppSchemas`). A graph
   * parsed before that lacks it, so the canvas attaches DynamoDB models itself.
   */
  dataModels?: true;
  /**
   * What a parser could not draw in full. Absent rather than empty when there
   * is nothing to report, so a graph with no warning serialises, and hashes
   * (`hashGraphData`), exactly as it did before the field existed.
   */
  warnings?: GraphWarning[];
}

export type GraphWarningCode = "ARM_DEPLOYMENT_DEPTH";

export interface GraphWarning {
  code: GraphWarningCode;
  message: string;
  /** The node the warning is about, by its id in the graph that carries it:
   *  a merge that renames the node renames this with it. */
  nodeId?: string;
}

export const GRAPH_RANKDIRS = ["TB", "LR"] as const;
export type GraphRankdir = (typeof GRAPH_RANKDIRS)[number];

export interface ArchGraph {
  nodes: ResourceNode[];
  edges: ResourceEdge[];
  metadata: GraphMetadata;
}

/** Repository metadata served alongside a graph, built from its CANON row. */
export interface RepoInfo {
  description?: string;
  topics?: string[];
  license?: string;
  primaryLanguage?: string;
  homepage?: string;
  pushedAt?: string;
  starsCount?: number;
  ownerAvatarUrl?: string;
  displayOwner?: string;
  displayRepo?: string;
  branch?: string;
}

export interface LayoutOptions {
  /** Defaults to the graph's `metadata.rankdir`, then TB. */
  rankdir?: GraphRankdir;
  nodesep?: number;
  ranksep?: number;
  marginx?: number;
  marginy?: number;
  nodeWidth?: number;
  nodeHeight?: number;
  /** Pre-set positions for specific nodes (used for edge-only re-routing). */
  pinnedPositions?: Record<string, StoredPosition>;
  /** `false` returns the engine's own placement, without `compactLayout`. */
  compact?: boolean;
  /**
   * Ids withheld from the layout engine, along with every edge incident to one. The
   * returned graph still carries them all.
   *
   * The caller must position these nodes afterwards (`placeRouteTargets` does, from the
   * same `routeTargetIds` set). A withheld node comes back with whatever `position` it was
   * handed in: none, or a stale one.
   *
   * A labelled edge touching a withheld node gets no computed `labelRect`, so a renderer
   * needs a fallback anchor. A `labelRect` or `points` from a previous layout is not
   * cleared.
   *
   * `pinnedPositions` wins when an id appears in both.
   *
   * For leaf ids only. Withholding a container leaves its children unparented, and
   * withholding a container's only child leaves the container with no computed `size`.
   */
  unranked?: ReadonlySet<string>;
  /**
   * The text each container's name chip shows, by container id, when it is not the node's
   * `name`. Layout reserves room above the first child for this text wrapped to the
   * container's width, less `lead`: the chip-unit width of the icon, swatch and chevron
   * beside it.
   */
  containerTitles?: Readonly<Record<string, { text: string; lead?: number }>>;
  /**
   * Every container in the order the diagram declares them, the collapsed ones included.
   * A collapsed group is a childless node, which the engine would otherwise order after
   * every open one.
   */
  groupOrder?: readonly string[];
  /**
   * Widths the engine keeps for cards drawn narrower than that, by id. Each comes back at
   * its own size in the middle of the room kept for it.
   */
  reservedWidths?: Readonly<Record<string, number>>;
}

export type InkColor = "amber" | "red" | "green" | "blue" | "neutral";
export type InkCorners = "sharp" | "rounded";

/**
 * A freehand pen annotation. Geometry is stored as strings: overrides travel as
 * jsondiffpatch deltas, and an array diffs as a splice that throws on a receiver whose copy
 * is stale. Encode/decode in `inkStroke.ts`.
 */
export interface InkStroke {
  id: string;
  /** Scene-space centreline, "x y x y …" at one decimal. */
  points: string;
  /** Per-point ribbon width, "w w …", one per point. Absent = uniform `width`. */
  widths?: string;
  width: number;
  color: InkColor;
  corners: InkCorners;
  /** Set when the stroke was drawn over a node — it then follows the node. */
  nodeId?: string;
  author: string;
  createdAt: string;
}

/**
 * A node the user dragged. `x`/`y` are where it was drawn. `dx`/`dy` are the same point
 * measured from the `pinOrigin` of its container `parent`, and win while the node is still
 * in it, so the node follows its container. Offsets rather than a stored corner, because
 * collaborators' deltas merge field by field.
 */
export interface StoredPosition {
  x: number;
  y: number;
  parent?: string;
  dx?: number;
  dy?: number;
}

export interface DiagramOverrides {
  positions: Record<string, StoredPosition>;
  labels: Record<string, string>;
  hiddenGroups: string[];
  stickies?: Record<string, StickyNote>;
  strokes?: Record<string, InkStroke>;
  /**
   * Node ids the user removed from this diagram's view. Stored unexpanded:
   * `resolveDeletedIds` works out the CONTAINS cascade at read time, so the deletion
   * follows a container whose membership changed on re-parse.
   *
   * Optional, so absence round-trips as absence.
   */
  deletedNodes?: string[];
}

/**
 * Whether a graph carries both arrays a pass walks. The passes that run on
 * stored or client-supplied graphs return anything else untouched rather than
 * throwing on a payload that predates a field.
 */
export function hasGraphArrays(graph: ArchGraph | null | undefined): boolean {
  return Array.isArray(graph?.nodes) && Array.isArray(graph?.edges);
}
