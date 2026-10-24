import { createPushModal } from "pushmodal/base-ui";
import { AccessGroupEditor } from "../components/access-groups/access-group-editor";
import { AccessGroupInspector } from "../components/access-groups/access-group-inspector";
import { EnrollmentReveal } from "../components/access-groups/enrollment-reveal";
import { RemoveAccessGroup } from "../components/access-groups/remove-access-group";
import { RevokeClientAuthorization } from "../components/access-groups/revoke-client-authorization";
import { CatalogCreate } from "../components/catalog/catalog-create";
import { CatalogImport } from "../components/catalog/catalog-import";
import { CatalogSource } from "../components/catalog/catalog-source";
import { CatalogUpdate } from "../components/catalog/catalog-update";
import { ConnectionEditor } from "../components/connections/connection-editor";
import { ConnectionInspector } from "../components/connections/connection-inspector";
import { OpenapiImporter } from "../components/connections/openapi-importer";
import { OpenapiSecurityEditor } from "../components/connections/openapi-security-editor";
import { RemoveConnection } from "../components/connections/remove-connection";
import { UpstreamOAuthManager } from "../components/connections/upstream-oauth-manager";
import { ToolPolicyInspector } from "../components/tool-policies/tool-policy-inspector";
import { AlertDialog } from "../components/ui/alert-dialog";
import { Dialog } from "../components/ui/dialog";
import { Sheet } from "../components/ui/sheet";

export const modals = createPushModal({
  Wrapper: Dialog,
  modals: {
    catalogCreate: CatalogCreate,
    catalogUpdate: CatalogUpdate,
    catalogImport: CatalogImport,
    catalogSource: CatalogSource,
    toolPolicyInspector: ToolPolicyInspector,
    enrollmentReveal: EnrollmentReveal,
    accessGroupEditor: AccessGroupEditor,
    accessGroupInspector: AccessGroupInspector,
    connectionEditor: ConnectionEditor,
    upstreamOAuth: UpstreamOAuthManager,
    openapiImporter: OpenapiImporter,
    openapiSecurityEditor: OpenapiSecurityEditor,
    connectionInspector: ConnectionInspector,
  },
});
export const alerts = createPushModal({
  Wrapper: AlertDialog,
  modals: {
    removeConnection: RemoveConnection,
    removeAccessGroup: RemoveAccessGroup,
    revokeClientAuthorization: RevokeClientAuthorization,
  },
});
export const sheets = createPushModal({ Wrapper: Sheet, modals: {} });
