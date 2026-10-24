import { notionDefinition } from "./provider-definitions/notion.js";

// Release-owned data; each definition passes the ordinary bounded catalog adapter.
export const catalogSeed = {
  release: "0.1.0",
  definitions: [notionDefinition],
};
