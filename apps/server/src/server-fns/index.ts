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
  catalogCreateFormSchema,
  catalogCreateSchema,
  catalogCreateWriteSchema,
  catalogForkSchema,
  catalogGuidanceSchema,
  catalogLocalWithdrawSchema,
  catalogLocalWriteSchema,
  catalogSourcePreviewSchema,
  catalogSourceSchema,
  catalogSourceWriteSchema,
  catalogUpdateFormSchema,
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
  restoreReviewFormSchema,
  restoreReviewSchema,
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicyWriteSchema,
  upstreamOAuthConfigureSchema,
  upstreamOAuthFormSchema,
} from "@patchbay/contracts";
import * as accessGroups from "./access-groups";
import * as activity from "./activity";
import * as backup from "./backup";
import * as catalog from "./catalog";
import * as connections from "./connections";
import * as consumer from "./consumer";
import { status } from "./installation";
import * as management from "./management";
import { current, setup } from "./owner";
import * as restore from "./restore";
import * as toolPolicies from "./tool-policies";

export const serverFns = {
  backup,
  restore,
  catalog,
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
  restore: { review: restoreReviewSchema, form: restoreReviewFormSchema },
  catalog: {
    guidance: catalogGuidanceSchema,
    updateForm: catalogUpdateFormSchema,
    createForm: catalogCreateFormSchema,
    source: catalogSourceSchema,
    sourcePreview: catalogSourcePreviewSchema,
    configure: catalogSourceWriteSchema,
    createPreview: catalogCreateSchema,
    create: catalogCreateWriteSchema,
    fork: catalogForkSchema,
    withdraw: catalogLocalWithdrawSchema,
    importLocal: catalogLocalWriteSchema,
  },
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
    googleAppForm: upstreamOAuthConfigureSchema.shape.setup
      .pick({ clientId: true, clientSecret: true })
      .required(),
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
