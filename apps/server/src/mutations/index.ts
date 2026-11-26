import * as accessGroups from "./access-groups";
import * as botConnectionGrants from "./bot-connection-grants";
import * as bots from "./bots";
import * as catalog from "./catalog";
import * as connections from "./connections";
import * as consumer from "./consumer";
import * as identity from "./identity";
import * as invitations from "./invitations";
import * as management from "./management";
import * as memberConnectionGrants from "./member-connection-grants";
import { login, logout, setup } from "./owner";
import * as restore from "./restore";
import * as slackLogin from "./slack-login";
import * as toolPolicies from "./tool-policies";
import * as upstreamOAuth from "./upstream-oauth";
import * as workspaces from "./workspaces";

export const mutationOptions = {
  bots,
  botConnectionGrants,
  identity,
  invitations,
  workspaces,
  slackLogin,
  catalog,
  restore,
  upstreamOAuth,
  consumer,
  toolPolicies,
  accessGroups,
  management,
  connections,
  memberConnectionGrants,
  owner: { login, logout, setup },
};
export type MutationInput = {
  botConnectionGrants: {
    [K in keyof typeof botConnectionGrants]: Parameters<
      NonNullable<ReturnType<(typeof botConnectionGrants)[K]>["mutationFn"]>
    >[0];
  };
  bots: {
    [K in keyof typeof bots]: Parameters<
      NonNullable<ReturnType<(typeof bots)[K]>["mutationFn"]>
    >[0];
  };
  memberConnectionGrants: {
    [K in keyof typeof memberConnectionGrants]: Parameters<
      NonNullable<ReturnType<(typeof memberConnectionGrants)[K]>["mutationFn"]>
    >[0];
  };
  invitations: {
    [K in keyof typeof invitations]: Parameters<
      NonNullable<ReturnType<(typeof invitations)[K]>["mutationFn"]>
    >[0];
  };
  workspaces: {
    [K in keyof typeof workspaces]: Parameters<
      NonNullable<ReturnType<(typeof workspaces)[K]>["mutationFn"]>
    >[0];
  };
  identity: {
    [K in keyof typeof identity]: Parameters<
      NonNullable<ReturnType<(typeof identity)[K]>["mutationFn"]>
    >[0];
  };
  slackLogin: {
    [K in keyof typeof slackLogin]: Parameters<
      NonNullable<ReturnType<(typeof slackLogin)[K]>["mutationFn"]>
    >[0];
  };
  restore: {
    review: Parameters<
      NonNullable<ReturnType<typeof restore.review>["mutationFn"]>
    >[0];
  };
  catalog: {
    [K in keyof typeof catalog]: Parameters<
      NonNullable<ReturnType<(typeof catalog)[K]>["mutationFn"]>
    >[0];
  };
  upstreamOAuth: {
    [K in keyof typeof upstreamOAuth]: Parameters<
      NonNullable<ReturnType<(typeof upstreamOAuth)[K]>["mutationFn"]>
    >[0];
  };
  toolPolicies: {
    [K in keyof typeof toolPolicies]: Parameters<
      NonNullable<ReturnType<(typeof toolPolicies)[K]>["mutationFn"]>
    >[0];
  };
  consumer: {
    [K in keyof typeof consumer]: Parameters<
      NonNullable<ReturnType<(typeof consumer)[K]>["mutationFn"]>
    >[0];
  };
  accessGroups: {
    [K in keyof typeof accessGroups]: Parameters<
      NonNullable<ReturnType<(typeof accessGroups)[K]>["mutationFn"]>
    >[0];
  };
  management: {
    [K in keyof typeof management]: Parameters<
      NonNullable<ReturnType<(typeof management)[K]>["mutationFn"]>
    >[0];
  };
  connections: {
    [K in keyof typeof connections]: Parameters<
      NonNullable<ReturnType<(typeof connections)[K]>["mutationFn"]>
    >[0];
  };
  owner: {
    logout: Parameters<NonNullable<ReturnType<typeof logout>["mutationFn"]>>[0];
    login: Parameters<NonNullable<ReturnType<typeof login>["mutationFn"]>>[0];
    setup: Parameters<NonNullable<ReturnType<typeof setup>["mutationFn"]>>[0];
  };
};
export type MutationOutput = {
  botConnectionGrants: {
    [K in keyof typeof botConnectionGrants]: Awaited<
      ReturnType<
        NonNullable<ReturnType<(typeof botConnectionGrants)[K]>["mutationFn"]>
      >
    >;
  };
  bots: {
    [K in keyof typeof bots]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof bots)[K]>["mutationFn"]>>
    >;
  };
  memberConnectionGrants: {
    [K in keyof typeof memberConnectionGrants]: Awaited<
      ReturnType<
        NonNullable<
          ReturnType<(typeof memberConnectionGrants)[K]>["mutationFn"]
        >
      >
    >;
  };
  invitations: {
    [K in keyof typeof invitations]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof invitations)[K]>["mutationFn"]>>
    >;
  };
  workspaces: {
    [K in keyof typeof workspaces]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof workspaces)[K]>["mutationFn"]>>
    >;
  };
  identity: {
    [K in keyof typeof identity]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof identity)[K]>["mutationFn"]>>
    >;
  };
  slackLogin: {
    [K in keyof typeof slackLogin]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof slackLogin)[K]>["mutationFn"]>>
    >;
  };
  restore: {
    review: Awaited<
      ReturnType<NonNullable<ReturnType<typeof restore.review>["mutationFn"]>>
    >;
  };
  catalog: {
    [K in keyof typeof catalog]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof catalog)[K]>["mutationFn"]>>
    >;
  };
  upstreamOAuth: {
    [K in keyof typeof upstreamOAuth]: Awaited<
      ReturnType<
        NonNullable<ReturnType<(typeof upstreamOAuth)[K]>["mutationFn"]>
      >
    >;
  };
  toolPolicies: {
    [K in keyof typeof toolPolicies]: Awaited<
      ReturnType<
        NonNullable<ReturnType<(typeof toolPolicies)[K]>["mutationFn"]>
      >
    >;
  };
  consumer: {
    [K in keyof typeof consumer]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof consumer)[K]>["mutationFn"]>>
    >;
  };
  accessGroups: {
    [K in keyof typeof accessGroups]: Awaited<
      ReturnType<
        NonNullable<ReturnType<(typeof accessGroups)[K]>["mutationFn"]>
      >
    >;
  };
  management: {
    [K in keyof typeof management]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof management)[K]>["mutationFn"]>>
    >;
  };
  connections: {
    [K in keyof typeof connections]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof connections)[K]>["mutationFn"]>>
    >;
  };
  owner: {
    logout: Awaited<
      ReturnType<NonNullable<ReturnType<typeof logout>["mutationFn"]>>
    >;
    login: Awaited<
      ReturnType<NonNullable<ReturnType<typeof login>["mutationFn"]>>
    >;
    setup: Awaited<
      ReturnType<NonNullable<ReturnType<typeof setup>["mutationFn"]>>
    >;
  };
};
