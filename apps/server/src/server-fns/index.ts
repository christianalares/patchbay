import {
  browserOwnerSetupSchema,
  connectionEditSchema,
  connectionFormSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  ownerLoginSchema,
} from "@patchbay/contracts";
import * as connections from "./connections";
import { status } from "./installation";
import { current, setup } from "./owner";

export const serverFns = {
  connections,
  installation: { status },
  owner: { current, setup },
};

export const inputValidators = {
  connections: {
    create: connectionSettingsSchema,
    edit: connectionEditSchema,
    probe: connectionIdSchema,
    remove: connectionRemoveSchema,
    form: connectionFormSchema,
  },
  owner: { setup: browserOwnerSetupSchema, login: ownerLoginSchema },
};
