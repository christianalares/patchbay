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
  connectionConsolidateFormSchema,
  connectionConsolidateSchema,
  connectionEditSchema,
  connectionFormSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionScopeAddSchema,
  connectionScopeFormSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  connectionScopeTokenFormSchema,
  connectionSettingsSchema,
  enrollmentRevealSchema,
  managementCredentialCreateSchema,
  managementCredentialIdSchema,
  oauthClientIdSchema,
  oauthClientRegistrationSchema,
  openapiImportSchema,
  openapiSecurityChoiceSchema,
  operatorProofPurposeSchema,
  operatorSetupSchema,
  ownerChangeSchema,
  ownerLoginSchema,
  restoreReviewFormSchema,
  restoreReviewSchema,
  slackCliSelectionSchema,
  slackLoginApproveSchema,
  slackLoginIdSchema,
  slackLoginSelectSchema,
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
  upstreamOAuthConfigureSchema,
  upstreamOAuthFormSchema,
  workspaceCreateSchema,
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationFormSchema,
  workspaceInvitationIdSchema,
} from "@patchbay/contracts";
import * as accessGroups from "./access-groups";
import * as activity from "./activity";
import * as backup from "./backup";
import * as catalog from "./catalog";
import * as connections from "./connections";
import * as consumer from "./consumer";
import * as identity from "./identity";
import { status } from "./installation";
import * as invitations from "./invitations";
import * as management from "./management";
import { current, setup } from "./owner";
import * as restore from "./restore";
import * as slackLogin from "./slack-login";
import * as toolPolicies from "./tool-policies";
import * as workspaces from "./workspaces";

export const serverFns = {
  identity,
  workspaces,
  invitations,
  slackLogin,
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
  identity: {
    setup: operatorSetupSchema,
    operatorConfirmation: operatorProofPurposeSchema,
  },
  workspaces: { create: workspaceCreateSchema },
  invitations: {
    inspect: workspaceInvitationIdSchema,
    issue: workspaceInvitationCreateSchema,
    accept: workspaceInvitationAcceptSchema,
    form: workspaceInvitationFormSchema,
  },
  slackLogin: {
    approve: slackLoginApproveSchema,
    select: slackLoginSelectSchema,
    cancel: slackLoginIdSchema,
  },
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
    save: toolPolicySaveSchema,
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
    connectSlack: slackCliSelectionSchema,
    addScope: connectionScopeAddSchema,
    removeScope: connectionScopeRemoveSchema,
    replaceScope: connectionScopeReplaceSchema,
    consolidate: connectionConsolidateSchema,
    scopeForm: connectionScopeFormSchema,
    scopeTokenForm: connectionScopeTokenFormSchema,
    consolidateForm: connectionConsolidateFormSchema,
    oauthAppForm: upstreamOAuthConfigureSchema.shape.setup
      .pick({ clientId: true, clientSecret: true })
      .required(),
    oauthPublicAppForm: upstreamOAuthConfigureSchema.shape.setup
      .pick({ clientId: true })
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
