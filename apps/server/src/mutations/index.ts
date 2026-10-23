import { login, logout, setup } from "./owner";

export const mutationOptions = { owner: { login, logout, setup } };
export type MutationInput = {
  owner: {
    logout: Parameters<NonNullable<ReturnType<typeof logout>["mutationFn"]>>[0];
    login: Parameters<NonNullable<ReturnType<typeof login>["mutationFn"]>>[0];
    setup: Parameters<NonNullable<ReturnType<typeof setup>["mutationFn"]>>[0];
  };
};
export type MutationOutput = {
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
