import {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupIdSchema,
  accessGroupRenameSchema,
  accessGroupWriteSchema,
  browserOwnerSetupSchema,
  connectionEditSchema,
  connectionFormSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  enrollmentRevealSchema,
  managementCredentialCreateSchema,
  managementCredentialIdSchema,
  oauthClientIdSchema,
  oauthClientRegistrationSchema,
  ownerChangeSchema,
  ownerLoginSchema,
} from "@patchbay/contracts";
import * as accessGroups from "./access-groups";
import * as connections from "./connections";
import * as consumer from "./consumer";
import { status } from "./installation";
import * as management from "./management";
import { current, setup } from "./owner";

export const serverFns = {
  consumer,
  accessGroups,
  connections,
  management,
  installation: { status },
  owner: { current, setup },
};

export const inputValidators = {
  consumer: {
    register: oauthClientRegistrationSchema,
    removeRegistration: oauthClientIdSchema,
  },
  accessGroups: {
    create: accessGroupCreateSchema,
    reveal: enrollmentRevealSchema,
    inspect: accessGroupIdSchema,
    rename: accessGroupRenameSchema,
    remove: accessGroupWriteSchema,
    grant: accessGroupGrantSchema,
    removeGrant: accessGroupGrantRemoveSchema,
  },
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
