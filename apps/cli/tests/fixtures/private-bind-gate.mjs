import { existsSync, writeFileSync } from "node:fs";
import { Server } from "node:net";

const argumentsList = process.argv.slice(2);
const primaryPort = Number(argumentsList[argumentsList.indexOf("--port") + 1]);
const listen = Server.prototype.listen;

// Hold the real primary bind. Patchbay's listener, port conflict, and
// startup result still come from the production entry point.
Server.prototype.listen = function (...args) {
  if (args[0] !== primaryPort) {
    return listen.apply(this, args);
  }

  const gate = setInterval(() => {
    if (existsSync("private-bind-release")) {
      clearInterval(gate);
      listen.apply(this, args);
    }
  }, 10);
  writeFileSync("private-bind-held", "");
  return this;
};
