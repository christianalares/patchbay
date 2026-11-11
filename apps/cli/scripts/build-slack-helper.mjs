import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.platform === "darwin") {
  execFileSync(
    "/usr/bin/xcrun",
    [
      "swiftc",
      "-O",
      "-parse-as-library",
      fileURLToPath(new URL("../native/slack-helper.swift", import.meta.url)),
      "-o",
      fileURLToPath(new URL("../dist/slack-helper-native", import.meta.url)),
    ],
    { stdio: "inherit" },
  );
}
