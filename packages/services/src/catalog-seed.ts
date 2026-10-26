import { calendarDefinition } from "./provider-definitions/calendar.js";
import { gmailDefinition } from "./provider-definitions/gmail.js";
import { nativeMcpDefinitions } from "./provider-definitions/native-mcp.js";
import { notionDefinition } from "./provider-definitions/notion.js";
import { railwayDefinition } from "./provider-definitions/railway.js";

// Release-owned data; each definition passes the ordinary bounded catalog adapter.
export const catalogSeed = {
  release: "0.1.0",
  definitions: [
    notionDefinition,
    gmailDefinition,
    calendarDefinition,
    ...nativeMcpDefinitions,
    railwayDefinition,
  ],
};
