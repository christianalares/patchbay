import { z } from "zod";

export const dashboardSearch = z.object({
  view: z
    .enum([
      "activity",
      "groups",
      "connections",
      "clients",
      "settings",
      "enrollment",
      "policy",
    ])
    .catch("activity"),
  group: z.enum(["personal", "read-only", "bookkeeping"]).catch("personal"),
  app: z.enum(["gmail", "calendar", "bank-data"]).catch("gmail"),
});

export type DashboardSearch = z.infer<typeof dashboardSearch>;
export type GroupId = DashboardSearch["group"];
export type AppId = DashboardSearch["app"];

export const groups = [
  {
    id: "personal",
    name: "Personal workspace",
    description:
      "Your own assistants. Full reach into mail and calendar, read-only into the bank feed.",
    clients: 2,
    calls: 229,
    denied: 1,
    errors: 2,
    endpoint: "pw_3f9a8c7e",
  },
  {
    id: "read-only",
    name: "Read-only",
    description:
      "A little context, without the write access. Mail and calendar for your everyday shortcuts.",
    clients: 1,
    calls: 87,
    denied: 7,
    errors: 1,
    endpoint: "ro_8c1d4b2a",
  },
  {
    id: "bookkeeping",
    name: "Bookkeeping",
    description: "For the always-on agent. Bank feed only, hand-picked tools.",
    clients: 1,
    calls: 96,
    denied: 1,
    errors: 1,
    endpoint: "bk_6e2a9d4f",
  },
] as const;

export function getGroup(groupId: GroupId) {
  return groups.find((group) => group.id === groupId) ?? groups[0];
}

export const connections = [
  {
    id: "gmail",
    name: "gmail",
    providerId: "gmail",
    category: "Mail",
    readOnlyTools: [
      "search_threads",
      "read_thread",
      "list_labels",
      "get_profile",
    ],
    tools: [
      "search_threads",
      "read_thread",
      "list_labels",
      "create_draft",
      "get_profile",
      "send_message",
    ],
  },
  {
    id: "calendar",
    name: "calendar",
    providerId: "calendar",
    category: "Calendar",
    readOnlyTools: ["list_events", "find_free_time", "get_event"],
    tools: [
      "list_events",
      "find_free_time",
      "get_event",
      "create_event",
      "delete_event",
    ],
  },
  {
    id: "bank-data",
    name: "bank-data",
    providerId: undefined,
    category: "Bank feed",
    readOnlyTools: [
      "list_accounts",
      "list_transactions",
      "get_balance",
      "get_transaction",
    ],
    tools: [
      "list_accounts",
      "list_transactions",
      "get_balance",
      "categorize_transaction",
      "mark_matched",
      "get_transaction",
    ],
  },
] as const;

export const accessModes = [
  "All tools",
  "Read-only",
  "Selected tools",
  "No access",
] as const;
export type AccessMode = (typeof accessModes)[number];
export type AppPolicy = {
  mode: AccessMode;
  allowed: string[];
  blocked: string[];
};
export type GroupPolicies = Record<GroupId, Record<AppId, AppPolicy>>;

export const initialPolicies: GroupPolicies = {
  personal: {
    gmail: {
      mode: "All tools",
      allowed: connections[0].tools.slice(0, 5),
      blocked: ["send_message"],
    },
    calendar: {
      mode: "All tools",
      allowed: connections[1].tools.slice(0, 4),
      blocked: ["delete_event"],
    },
    "bank-data": {
      mode: "Read-only",
      allowed: [
        "list_accounts",
        "list_transactions",
        "get_balance",
        "get_transaction",
      ],
      blocked: [],
    },
  },
  "read-only": {
    gmail: {
      mode: "Read-only",
      allowed: ["search_threads", "read_thread", "list_labels", "get_profile"],
      blocked: [],
    },
    calendar: {
      mode: "Read-only",
      allowed: ["list_events", "find_free_time", "get_event"],
      blocked: [],
    },
    "bank-data": { mode: "No access", allowed: [], blocked: [] },
  },
  bookkeeping: {
    gmail: { mode: "No access", allowed: [], blocked: [] },
    calendar: { mode: "No access", allowed: [], blocked: [] },
    "bank-data": {
      mode: "Selected tools",
      allowed: connections[2].tools.slice(0, 5),
      blocked: [],
    },
  },
};

export const clients = [
  {
    id: "claude",
    name: "Claude Desktop",
    initials: "C",
    tone: "orange",
    group: "personal",
    lastUsed: "2 min ago",
    connected: "Oct 19",
    calls: 168,
    revoked: false,
  },
  {
    id: "codex",
    name: "Codex",
    initials: "Cx",
    tone: "blue",
    group: "personal",
    lastUsed: "14 min ago",
    connected: "Oct 21",
    calls: 61,
    revoked: false,
  },
  {
    id: "raycast",
    name: "Raycast",
    initials: "R",
    tone: "rose",
    group: "read-only",
    lastUsed: "3 min ago",
    connected: "Oct 18",
    calls: 87,
    revoked: false,
  },
  {
    id: "grok",
    name: "Grok Bot",
    initials: "G",
    tone: "green",
    group: "bookkeeping",
    lastUsed: "just now",
    connected: "Oct 22",
    calls: 96,
    revoked: false,
  },
  {
    id: "old-cli",
    name: "Old laptop CLI",
    initials: "O",
    tone: "neutral",
    group: "personal",
    lastUsed: "Sep 30",
    connected: "Aug 12",
    calls: 0,
    revoked: true,
  },
] as const;

export type Client = (typeof clients)[number];
export type Outcome =
  | "Success"
  | "Denied"
  | "Provider error"
  | "Timed out"
  | "Tool error";

function call(
  time: string,
  outcome: Outcome,
  clientId: Client["id"],
  app: AppId,
  tool: string,
  duration: number,
  code = "",
) {
  const client = clients.find((item) => item.id === clientId) ?? clients[0];
  return {
    id: time,
    time,
    outcome,
    client,
    group: client.group,
    app,
    tool,
    duration,
    code,
  };
}

export const activity = [
  call("23:21:07.498", "Success", "claude", "gmail", "search_threads", 214),
  call(
    "23:20:42.021",
    "Denied",
    "grok",
    "gmail",
    "search_threads",
    3,
    "TOOL_UNAVAILABLE",
  ),
  call(
    "23:20:41.402",
    "Success",
    "grok",
    "bank-data",
    "list_transactions",
    486,
  ),
  call("23:19:58.924", "Success", "grok", "bank-data", "mark_matched", 132),
  call("23:18:13.544", "Success", "raycast", "calendar", "find_free_time", 792),
  call(
    "23:16:55.763",
    "Provider error",
    "claude",
    "calendar",
    "create_event",
    1109,
    "UPSTREAM_RATE_LIMITED",
  ),
  call("23:14:30.469", "Success", "codex", "calendar", "list_events", 67),
  call(
    "23:12:02.028",
    "Denied",
    "raycast",
    "gmail",
    "send_message",
    4,
    "TOOL_UNAVAILABLE",
  ),
  call("23:09:47.687", "Success", "grok", "bank-data", "get_balance", 241),
  call("23:07:19.226", "Success", "claude", "gmail", "read_thread", 318),
  call(
    "23:05:11.000",
    "Timed out",
    "grok",
    "bank-data",
    "list_transactions",
    30000,
    "CALL_TIMEOUT",
  ),
  call("23:02:40.316", "Success", "codex", "bank-data", "list_accounts", 188),
  call("22:58:06.665", "Success", "raycast", "calendar", "list_events", 95),
  call(
    "22:55:33.884",
    "Success",
    "grok",
    "bank-data",
    "categorize_transaction",
    412,
  ),
  call(
    "22:51:20.480",
    "Tool error",
    "claude",
    "gmail",
    "create_draft",
    640,
    "INVALID_ARGUMENTS",
  ),
  call("22:47:02.406", "Success", "raycast", "gmail", "list_labels", 58),
  call(
    "22:44:18.654",
    "Success",
    "grok",
    "bank-data",
    "list_transactions",
    522,
  ),
];

export type ActivityCall = (typeof activity)[number];

export const filterDefaults = {
  query: "",
  status: "all",
  client: "all",
  group: "all",
  app: "all",
  period: "24h",
};
export type ActivityFilters = typeof filterDefaults;

export function filterActivity(filters: ActivityFilters) {
  const search = filters.query.trim().toLowerCase();
  return activity.filter((item) => {
    return (
      (!search ||
        `${item.app} ${item.tool} ${item.client.name} ${item.code}`
          .toLowerCase()
          .includes(search)) &&
      (filters.status === "all" ||
        item.outcome === filters.status ||
        (filters.status === "errors" &&
          ["Provider error", "Timed out", "Tool error"].includes(
            item.outcome,
          ))) &&
      (filters.client === "all" || item.client.id === filters.client) &&
      (filters.group === "all" || item.group === filters.group) &&
      (filters.app === "all" || item.app === filters.app) &&
      (filters.period !== "15m" || item.time >= "23:06:07")
    );
  });
}
