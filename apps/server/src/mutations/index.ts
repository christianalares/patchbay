import * as accessGroups from "./access-groups";
import * as connections from "./connections";
import * as consumer from "./consumer";
import * as management from "./management";
import { login, logout, setup } from "./owner";

export const mutationOptions = {
  consumer,
  accessGroups,
  management,
  connections,
  owner: { login, logout, setup },
};
export type MutationInput = {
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
