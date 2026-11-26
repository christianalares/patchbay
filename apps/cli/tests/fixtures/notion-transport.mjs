import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

const transport = process.env.PATCHBAY_TEST_NOTION_ORIGIN;
const origin = "https://mcp.notion.com";
const restOrigin = process.env.PATCHBAY_TEST_NOTION_REST_ORIGIN;
const teamOrigin = process.env.PATCHBAY_TEST_TEAM_ORIGIN;
const teamHost = "team.example.test";
const lookup = dns.lookup;
const request = https.request;
const paths = new Map([
  ["/.well-known/oauth-authorization-server", "/metadata"],
  ["/.well-known/oauth-protected-resource/mcp", "/resource-metadata"],
  ["/register", "/register"],
  ["/token", "/token"],
  ["/mcp", "/mcp"],
]);

dns.lookup = (hostname, options) => {
  if (
    hostname === "mcp.notion.com" ||
    (restOrigin && hostname === "api.notion.com") ||
    (teamOrigin && hostname === teamHost)
  ) {
    // A fixture-only public DNS result exercises the public endpoint policy.
    // The transport below routes the pinned request to the local fixture.
    return Promise.resolve([{ address: "93.184.216.34", family: 4 }]);
  }
  return lookup(hostname, options);
};

https.request = (url, options, callback) => {
  if (
    url instanceof URL &&
    restOrigin &&
    url.origin === "https://api.notion.com"
  ) {
    const { lookup: _lookup, ...fixtureOptions } = options;
    return http.request(
      new URL(url.pathname + url.search, restOrigin),
      fixtureOptions,
      callback,
    );
  }
  if (
    url instanceof URL &&
    teamOrigin &&
    url.origin === `https://${teamHost}` &&
    url.pathname === "/mcp" &&
    !url.search
  ) {
    const { lookup: _lookup, ...fixtureOptions } = options;
    return http.request(new URL("/mcp", teamOrigin), fixtureOptions, callback);
  }
  if (!(url instanceof URL) || url.origin !== origin) {
    return request(url, options, callback);
  }
  const path = paths.get(url.pathname);
  if (!path || url.search) {
    throw new Error("Unexpected Notion fixture endpoint.");
  }
  const { lookup: _lookup, ...fixtureOptions } = options;
  return http.request(new URL(path, transport), fixtureOptions, callback);
};

syncBuiltinESMExports();
