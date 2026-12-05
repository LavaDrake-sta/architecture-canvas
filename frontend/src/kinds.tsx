import type { IconType } from "react-icons";
import { FaAws, FaMicrosoft, FaSlack } from "react-icons/fa";
import {
  LuActivity, LuArchive, LuBell, LuBot, LuBoxes, LuBraces, LuBrain, LuBrickWall, LuCalendarClock, LuCloud,
  LuCog, LuContainer, LuCreditCard, LuDatabase, LuDoorOpen, LuGitBranch, LuGlobe, LuKeyRound, LuLaptop,
  LuListOrdered, LuLock, LuMonitor, LuNetwork, LuPlug, LuRadio, LuScrollText, LuSearch, LuServer,
  LuServerCog, LuSmartphone, LuSplit, LuSquareDashed, LuSquareFunction, LuUser, LuWarehouse, LuWebhook, LuZap,
} from "react-icons/lu";
import {
  SiAlgolia, SiAndroid, SiAngular, SiAnthropic, SiApachecassandra, SiApachekafka, SiApple, SiAuth0, SiCaddy,
  SiCelery, SiClaude, SiClerk, SiClickhouse, SiCloudflare, SiDatadog, SiDigitalocean, SiDjango, SiDocker,
  SiDotnet, SiElasticsearch, SiElectron, SiExpress, SiFastapi, SiFirebase, SiFlask, SiFlutter, SiGithubactions,
  SiGitlab, SiGo, SiGooglebigquery, SiGooglecloud, SiGrafana, SiGraphql, SiHashicorp, SiHuggingface, SiInfluxdb,
  SiJenkins, SiJsonwebtokens, SiKeycloak, SiKotlin, SiKubernetes, SiLangchain, SiLaravel, SiMailgun, SiMariadb,
  SiMeilisearch, SiMinio, SiMongodb, SiMqtt, SiMysql, SiNeon, SiNetlify, SiNextdotjs, SiNginx, SiNodedotjs,
  SiOkta, SiOllama, SiOpenjdk, SiPaypal, SiPhp, SiPostgresql, SiPrometheus, SiPython, SiQdrant, SiRabbitmq,
  SiReact, SiRedis, SiResend, SiRubyonrails, SiSentry, SiSnowflake, SiSocketdotio, SiSpring, SiSqlite,
  SiStripe, SiSupabase, SiSvelte, SiSwift, SiTerraform, SiTraefikproxy, SiTypescript, SiVercel, SiVuedotjs,
} from "react-icons/si";
import type { BlockKind, EdgeKind } from "./api";

export type Category = "clients" | "network" | "compute" | "data" | "messaging" | "ai" | "security" | "ops" | "external" | "groups";

export const CATEGORIES: { id: Category; label: string; color: string }[] = [
  { id: "clients", label: "Clients", color: "#2563eb" },
  { id: "network", label: "Network & edge", color: "#0d9488" },
  { id: "compute", label: "Compute", color: "#7c3aed" },
  { id: "data", label: "Data", color: "#16a34a" },
  { id: "messaging", label: "Messaging", color: "#db2777" },
  { id: "ai", label: "AI", color: "#d97706" },
  { id: "security", label: "Security", color: "#dc2626" },
  { id: "ops", label: "Operations", color: "#475569" },
  { id: "external", label: "Outside services", color: "#6b7280" },
  { id: "groups", label: "Containers & groups", color: "#0f766e" },
];

export type KindMeta = { label: string; icon: IconType; category: Category; hint: string; color: string; group?: boolean };

const k = (label: string, icon: IconType, category: Category, hint: string, group = false): KindMeta => ({
  label,
  icon,
  category,
  hint,
  group,
  color: CATEGORIES.find((c) => c.id === category)!.color,
});

// Every component type on the palette: logo, colour (from its category) and a short hint.
// To add one: add it here AND to BlockKind in backend/app/models.py.
export const KINDS: Record<BlockKind, KindMeta> = {
  frontend: k("Web app", LuMonitor, "clients", "Website / web UI"),
  mobile: k("Mobile app", LuSmartphone, "clients", "iOS / Android app"),
  desktop: k("Desktop app", LuLaptop, "clients", "Windows / Mac app"),
  user: k("User", LuUser, "clients", "A person or role using the system"),

  gateway: k("API gateway", LuDoorOpen, "network", "Single entry point, routing, rate limits"),
  load_balancer: k("Load balancer", LuSplit, "network", "Spreads traffic over servers"),
  cdn: k("CDN", LuGlobe, "network", "Serves static files close to users"),
  firewall: k("Firewall / WAF", LuBrickWall, "network", "Blocks bad traffic"),

  backend: k("Service", LuServerCog, "compute", "Backend service / business logic"),
  api: k("API", LuBraces, "compute", "REST / GraphQL endpoints"),
  server: k("Server / VM", LuServer, "compute", "A machine; set how many"),
  container: k("Container", LuContainer, "compute", "One Docker container"),
  function: k("Function", LuSquareFunction, "compute", "Serverless function (Lambda...)"),
  worker: k("Worker", LuCog, "compute", "Background jobs"),
  scheduler: k("Scheduler", LuCalendarClock, "compute", "Cron / timed jobs"),

  database: k("Database", LuDatabase, "data", "SQL / NoSQL database"),
  cache: k("Cache", LuZap, "data", "Redis, in-memory"),
  storage: k("File storage", LuArchive, "data", "S3, blobs, uploads"),
  search: k("Search", LuSearch, "data", "Full-text search engine"),
  warehouse: k("Data warehouse", LuWarehouse, "data", "Analytics / BI"),
  vector_db: k("Vector DB", LuBoxes, "data", "Embeddings for AI search"),

  queue: k("Queue", LuListOrdered, "messaging", "Job / message queue"),
  event_bus: k("Event bus", LuRadio, "messaging", "Pub/Sub, Kafka topics"),
  notification: k("Notifications", LuBell, "messaging", "Email / SMS / push"),
  webhook: k("Webhook", LuWebhook, "messaging", "Calls in from other systems"),

  llm: k("LLM", LuBrain, "ai", "AI model (Claude...)"),
  agent: k("AI agent", LuBot, "ai", "Agent that uses tools"),
  mcp: k("MCP server", LuPlug, "ai", "Tools/data exposed to AI via MCP"),

  auth: k("Auth", LuLock, "security", "Login, tokens, roles"),
  secrets: k("Secrets", LuKeyRound, "security", "Vault / key management"),

  monitoring: k("Monitoring", LuActivity, "ops", "Metrics, alerts, dashboards"),
  logging: k("Logging", LuScrollText, "ops", "Central logs"),
  ci_cd: k("CI/CD", LuGitBranch, "ops", "Build, test, deploy"),

  external: k("External API", LuCloud, "external", "Third-party service"),
  payment: k("Payments", LuCreditCard, "external", "Stripe, PayPal..."),

  group_docker: k("Docker host", SiDocker, "groups", "Box for containers (Docker / Compose)", true),
  group_k8s: k("Kubernetes cluster", SiKubernetes, "groups", "Box for pods / services", true),
  group_network: k("Network / VPC", LuNetwork, "groups", "Private network boundary", true),
  group_server: k("Server (box)", LuServer, "groups", "A machine that runs several parts", true),
  group: k("Group", LuSquareDashed, "groups", "Any boundary: team, module, region", true),
};

export const KIND_ORDER = Object.keys(KINDS) as BlockKind[];
export const isGroup = (kind: BlockKind) => !!KINDS[kind]?.group;
export const DRAG_MIME = "application/x-canvas-kind";

// Brand logos shown next to the technology name. Matched on words in the "Technology" field.
const TECH: [RegExp, IconType, string][] = [
  [/postgres/i, SiPostgresql, "#4169E1"], [/mysql/i, SiMysql, "#4479A1"], [/mariadb/i, SiMariadb, "#003545"],
  [/mongo/i, SiMongodb, "#47A248"], [/redis/i, SiRedis, "#FF4438"], [/sqlite/i, SiSqlite, "#003B57"],
  [/cassandra/i, SiApachecassandra, "#1287B1"], [/clickhouse/i, SiClickhouse, "#c9b400"], [/influx/i, SiInfluxdb, "#22ADF6"],
  [/snowflake/i, SiSnowflake, "#29B5E8"], [/bigquery/i, SiGooglebigquery, "#669DF6"], [/elastic|opensearch/i, SiElasticsearch, "#005571"],
  [/meili/i, SiMeilisearch, "#FF5CAA"], [/algolia/i, SiAlgolia, "#003DFF"], [/qdrant/i, SiQdrant, "#DC244C"],
  [/supabase/i, SiSupabase, "#3FCF8E"], [/firebase/i, SiFirebase, "#DD2C00"], [/neon/i, SiNeon, "#00a37a"], [/minio/i, SiMinio, "#C72E49"],
  [/kafka/i, SiApachekafka, "#231F20"], [/rabbit/i, SiRabbitmq, "#FF6600"], [/mqtt/i, SiMqtt, "#660066"], [/celery/i, SiCelery, "#37814A"],
  [/socket\.?io/i, SiSocketdotio, "#010101"],
  [/next/i, SiNextdotjs, "#000000"], [/react|react native/i, SiReact, "#61DAFB"], [/vue/i, SiVuedotjs, "#4FC08D"], [/angular/i, SiAngular, "#DD0031"],
  [/svelte/i, SiSvelte, "#FF3E00"], [/flutter/i, SiFlutter, "#02569B"], [/swift|ios/i, SiSwift, "#F05138"], [/kotlin/i, SiKotlin, "#7F52FF"],
  [/android/i, SiAndroid, "#3DDC84"], [/apple|macos/i, SiApple, "#000000"], [/electron/i, SiElectron, "#47848F"],
  [/fastapi/i, SiFastapi, "#009688"], [/django/i, SiDjango, "#092E20"], [/flask/i, SiFlask, "#000000"], [/express/i, SiExpress, "#000000"],
  [/node/i, SiNodedotjs, "#5FA04E"], [/spring/i, SiSpring, "#6DB33F"], [/\.net|dotnet|c#/i, SiDotnet, "#512BD4"], [/laravel/i, SiLaravel, "#FF2D20"],
  [/rails|ruby/i, SiRubyonrails, "#D30001"], [/php/i, SiPhp, "#777BB4"], [/java\b|jvm/i, SiOpenjdk, "#ED8B00"], [/\bgo\b|golang/i, SiGo, "#00ADD8"],
  [/python/i, SiPython, "#3776AB"], [/typescript/i, SiTypescript, "#3178C6"], [/graphql/i, SiGraphql, "#E10098"],
  [/docker|compose/i, SiDocker, "#2496ED"], [/kubernetes|k8s/i, SiKubernetes, "#326CE5"], [/nginx/i, SiNginx, "#009639"],
  [/traefik/i, SiTraefikproxy, "#24A1C1"], [/caddy/i, SiCaddy, "#1F88C0"], [/cloudflare/i, SiCloudflare, "#F38020"],
  [/aws|amazon|s3|lambda|dynamo/i, FaAws, "#FF9900"], [/gcp|google cloud/i, SiGooglecloud, "#4285F4"], [/azure|microsoft/i, FaMicrosoft, "#0078D4"],
  [/vercel/i, SiVercel, "#000000"], [/netlify/i, SiNetlify, "#00C7B7"], [/digitalocean/i, SiDigitalocean, "#0080FF"],
  [/auth0/i, SiAuth0, "#EB5424"], [/keycloak/i, SiKeycloak, "#4D4D4D"], [/okta/i, SiOkta, "#007DC1"], [/clerk/i, SiClerk, "#6C47FF"],
  [/jwt/i, SiJsonwebtokens, "#000000"], [/vault|hashicorp/i, SiHashicorp, "#000000"], [/terraform/i, SiTerraform, "#844FBA"],
  [/prometheus/i, SiPrometheus, "#E6522C"], [/grafana/i, SiGrafana, "#F46800"], [/datadog/i, SiDatadog, "#632CA6"], [/sentry/i, SiSentry, "#362D59"],
  [/github actions/i, SiGithubactions, "#2088FF"], [/gitlab/i, SiGitlab, "#FC6D26"], [/jenkins/i, SiJenkins, "#D24939"],
  [/claude/i, SiClaude, "#D97757"], [/anthropic/i, SiAnthropic, "#191919"], [/ollama/i, SiOllama, "#000000"],
  [/hugging/i, SiHuggingface, "#FFD21E"], [/langchain/i, SiLangchain, "#1C3C3C"],
  [/stripe/i, SiStripe, "#635BFF"], [/paypal/i, SiPaypal, "#002991"], [/mailgun/i, SiMailgun, "#F06B66"], [/resend/i, SiResend, "#000000"],
  [/slack/i, FaSlack, "#4A154B"],
];

export function techLogo(tech: string | null | undefined): { icon: IconType; color: string } | null {
  if (!tech) return null;
  const hit = TECH.find(([re]) => re.test(tech));
  return hit ? { icon: hit[1], color: hit[2] } : null;
}

// Connection types: what a line between two blocks means.

export const EDGE_KINDS: Record<EdgeKind, { label: string; hint: string; color: string; dashed?: boolean; animated?: boolean; width?: number }> = {
  request: { label: "Request / API call", hint: "Calls it and waits for an answer", color: "#64748b" },
  event: { label: "Event / message", hint: "Sends a message, doesn't wait (async)", color: "#db2777", dashed: true, animated: true },
  data: { label: "Reads / writes data", hint: "Stores or loads data", color: "#16a34a", width: 2.5 },
  stream: { label: "Stream / realtime", hint: "Continuous flow, WebSocket, SSE", color: "#0ea5e9", animated: true },
  auth: { label: "Authentication", hint: "Checks who the user is / permissions", color: "#dc2626", dashed: true },
  deploy: { label: "Runs on / deploys to", hint: "Where something is hosted", color: "#7c3aed", dashed: true },
  depends: { label: "Depends on", hint: "General dependency", color: "#94a3b8" },
};

export const PROTOCOLS = ["REST", "HTTPS", "GraphQL", "gRPC", "WebSocket", "SSE", "SQL", "AMQP", "Kafka", "MQTT", "SMTP", "MCP (JSON-RPC)", "S3 API", "TCP"];
