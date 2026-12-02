import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { localAddress, startLanBridge } from "./lan-bridge.mjs";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const hostFlag = args.indexOf("--host");
const hostMode = hostFlag === -1
  ? args.find((arg) => arg.startsWith("--host="))?.slice("--host=".length)
  : args[hostFlag + 1];
const usesLan = !args.includes("--localhost") && !args.includes("--tunnel") &&
  (!hostMode || hostMode === "lan");

let stopBridge;
if (usesLan && !args.includes("--help") && !args.includes("-h")) {
  const loginBridgeLoaded = process.platform === "darwin" &&
    spawnSync("/bin/launchctl", ["print", `gui/${process.getuid()}/com.myanflix.mobile-lan-bridge`],
      { stdio: "ignore" }).status === 0;
  if (!loginBridgeLoaded) {
    try {
      stopBridge = await startLanBridge(await localAddress());
    } catch (error) {
      console.warn(`MyanFlix Wi-Fi bridge unavailable: ${error.message}`);
    }
  }
}

const expo = spawn(process.execPath, [require.resolve("expo/bin/cli"), "start", ...args], { stdio: "inherit" });
process.once("SIGINT", () => expo.kill("SIGINT"));
process.once("SIGTERM", () => expo.kill("SIGTERM"));
expo.once("error", (error) => {
  stopBridge?.();
  console.error(error.message);
  process.exitCode = 1;
});
expo.once("exit", (code, signal) => {
  stopBridge?.();
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
