import type { IconType } from "react-icons";
import {
  LuBraces, LuCloud, LuCog, LuDatabase, LuDoorOpen, LuHardDrive,
  LuListOrdered, LuLock, LuMonitor, LuServer, LuZap,
} from "react-icons/lu";
import type { BlockKind } from "./api";

export type KindMeta = { label: string; icon: IconType; color: string; hint: string };

// One entry per block kind: the logo, colour and short hint shown in the palette.
export const KINDS: Record<BlockKind, KindMeta> = {
  frontend: { label: "Frontend", icon: LuMonitor, color: "#3b82f6", hint: "Web / mobile UI" },
  backend: { label: "Backend", icon: LuServer, color: "#8b5cf6", hint: "Business logic service" },
  api: { label: "API", icon: LuBraces, color: "#0ea5e9", hint: "REST / GraphQL endpoint" },
  database: { label: "Database", icon: LuDatabase, color: "#16a34a", hint: "SQL / NoSQL store" },
  cache: { label: "Cache", icon: LuZap, color: "#f59e0b", hint: "Redis, in-memory" },
  queue: { label: "Queue", icon: LuListOrdered, color: "#ec4899", hint: "Messages / events" },
  auth: { label: "Auth", icon: LuLock, color: "#ef4444", hint: "Login, tokens, roles" },
  storage: { label: "Storage", icon: LuHardDrive, color: "#64748b", hint: "Files, S3, blobs" },
  worker: { label: "Worker", icon: LuCog, color: "#a16207", hint: "Background jobs" },
  gateway: { label: "Gateway", icon: LuDoorOpen, color: "#0d9488", hint: "Proxy, load balancer" },
  external: { label: "External", icon: LuCloud, color: "#6b7280", hint: "Third-party service" },
};

export const KIND_ORDER = Object.keys(KINDS) as BlockKind[];
export const DRAG_MIME = "application/x-canvas-kind";
