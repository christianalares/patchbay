import {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupIdSchema,
  accessGroupRenameSchema,
  accessGroupResetSchema,
  accessGroupWriteSchema,
  activityFilterFormSchema,
  activityListSchema,
  activityOutcomeSchema,
  browserOwnerSetupSchema,
  clientAuthorizationRevokeSchema,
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
  openapiImportSchema,
  openapiSecurityChoiceSchema,
  ownerChangeSchema,
  ownerLoginSchema,
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicyWriteSchema,
  upstreamOAuthConfigureSchema,
  upstreamOAuthFormSchema,
} from "@patchbay/contracts";
import * as accessGroups from "./access-groups";
import * as activity from "./activity";
import * as connections from "./connections";
import * as consumer from "./consumer";
import { status } from "./installation";
import * as management from "./management";
import { current, setup } from "./owner";
import * as toolPolicies from "./tool-policies";

export const serverFns = {
  activity,
  consumer,
  toolPolicies,
  accessGroups,
  connections,
  management,
  installation: { status },
  owner: { current, setup },
};

export const inputValidators = {
  activity: {
    list: activityListSchema,
    filters: activityFilterFormSchema,
    outcome: activityOutcomeSchema,
  },
  toolPolicies: {
    inventory: toolPolicyInventorySchema,
    write: toolPolicyWriteSchema,
    classify: toolClassificationWriteSchema,
  },
  consumer: {
    register: oauthClientRegistrationSchema,
    removeRegistration: oauthClientIdSchema,
  },
  accessGroups: {
    revokeAuthorization: clientAuthorizationRevokeSchema,
    create: accessGroupCreateSchema,
    reveal: enrollmentRevealSchema,
    resetAccess: accessGroupResetSchema,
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
    oauthForm: upstreamOAuthFormSchema,
    configureOAuth: upstreamOAuthConfigureSchema,
    create: connectionSettingsSchema,
    edit: connectionEditSchema,
    probe: connectionIdSchema,
    remove: connectionRemoveSchema,
    form: connectionFormSchema,
    importOpenapi: openapiImportSchema,
    securityChoice: openapiSecurityChoiceSchema,
  },
  owner: { setup: browserOwnerSetupSchema, login: ownerLoginSchema },
};
