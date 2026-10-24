import type { readServerConfiguration } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";
import { macosServiceManager } from "./macos-service-manager.js";

export type ServerConfiguration = Awaited<
  ReturnType<typeof readServerConfiguration>
>;
export type ServiceReceipt = {
  state: "absent" | "stopped" | "running" | "failed";
  installed: boolean;
  loaded: boolean;
  running: boolean;
  ready: boolean;
  label: string;
  installationId?: string;
};
export type ServiceManager = {
  run(
    operation: string,
    serviceDir: string,
    config?: ServerConfiguration,
  ): Promise<ServiceReceipt>;
};

export function createServiceManager(): ServiceManager {
  if (process.platform === "darwin") {
    return macosServiceManager;
  }
  throw new OperationError(
    "SERVICE_UNSUPPORTED",
    "Native service management is available only on macOS. Run patchbay serve in the foreground with your host supervisor, or use Docker/Compose; no host configuration was changed.",
  );
}
