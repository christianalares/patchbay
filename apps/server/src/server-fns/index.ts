import {
  browserOwnerSetupSchema,
  connectionEditSchema,
  connectionFormSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  managementCredentialCreateSchema,
  managementCredentialIdSchema,
  ownerChangeSchema,
  ownerLoginSchema,
} from "@patchbay/contracts";
import * as connections from "./connections";
import { status } from "./installation";
import * as management from "./management";
import { current, setup } from "./owner";

export const serverFns = {
  connections,
  management,
  installation: { status },
  owner: { current, setup },
};

export const inputValidators = {
  management: {
    create: managementCredentialCreateSchema,
    revoke: managementCredentialIdSchema,
    changeOwner: ownerChangeSchema,
  },
  connections: {
    create: connectionSettingsSchema,
    edit: connectionEditSchema,
    probe: connectionIdSchema,
    remove: connectionRemoveSchema,
    form: connectionFormSchema,
  },
  owner: { setup: browserOwnerSetupSchema, login: ownerLoginSchema },
};
