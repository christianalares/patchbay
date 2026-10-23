import { createPushModal } from "pushmodal/base-ui";
import { AccessGroupEditor } from "../components/access-groups/access-group-editor";
import { AccessGroupInspector } from "../components/access-groups/access-group-inspector";
import { RemoveAccessGroup } from "../components/access-groups/remove-access-group";
import { ConnectionEditor } from "../components/connections/connection-editor";
import { ConnectionInspector } from "../components/connections/connection-inspector";
import { RemoveConnection } from "../components/connections/remove-connection";
import { AlertDialog } from "../components/ui/alert-dialog";
import { Dialog } from "../components/ui/dialog";
import { Sheet } from "../components/ui/sheet";

export const modals = createPushModal({
  Wrapper: Dialog,
  modals: {
    accessGroupEditor: AccessGroupEditor,
    accessGroupInspector: AccessGroupInspector,
    connectionEditor: ConnectionEditor,
    connectionInspector: ConnectionInspector,
  },
});
export const alerts = createPushModal({
  Wrapper: AlertDialog,
  modals: {
    removeConnection: RemoveConnection,
    removeAccessGroup: RemoveAccessGroup,
  },
});
export const sheets = createPushModal({ Wrapper: Sheet, modals: {} });
