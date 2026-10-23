import { createPushModal } from "pushmodal/base-ui";
import { ConnectionEditor } from "../components/connections/connection-editor";
import { ConnectionInspector } from "../components/connections/connection-inspector";
import { RemoveConnection } from "../components/connections/remove-connection";
import { AlertDialog } from "../components/ui/alert-dialog";
import { Dialog } from "../components/ui/dialog";
import { Sheet } from "../components/ui/sheet";

export const modals = createPushModal({
  Wrapper: Dialog,
  modals: {
    connectionEditor: ConnectionEditor,
    connectionInspector: ConnectionInspector,
  },
});
export const alerts = createPushModal({
  Wrapper: AlertDialog,
  modals: { removeConnection: RemoveConnection },
});
export const sheets = createPushModal({ Wrapper: Sheet, modals: {} });
