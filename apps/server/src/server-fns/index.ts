import { browserOwnerSetupSchema, ownerLoginSchema } from "@patchbay/contracts";
import { status } from "./installation";
import { current, setup } from "./owner";

export const serverFns = {
  installation: { status },
  owner: { current, setup },
};

export const inputValidators = {
  owner: { setup: browserOwnerSetupSchema, login: ownerLoginSchema },
};
