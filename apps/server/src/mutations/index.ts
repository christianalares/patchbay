import * as connections from "./connections";
import * as management from "./management";
import { login, logout, setup } from "./owner";

export const mutationOptions = {
  management,
  connections,
  owner: { login, logout, setup },
};
export type MutationInput = {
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
