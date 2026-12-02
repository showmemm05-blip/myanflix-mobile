import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

if (process.platform !== "darwin") {
  throw new Error("The login service is for macOS. Use npm start for LAN development on this computer.");
}

const label = "com.myanflix.mobile-lan-bridge";
const domain = `gui/${process.getuid()}`;
const job = `${domain}/${label}`;
const agents = join(homedir(), "Library", "LaunchAgents");
const support = join(homedir(), "Library", "Application Support", "MyanFlix Mobile Dev");
const plist = join(agents, `${label}.plist`);
const script = join(support, "lan-bridge.mjs");
const log = join(support, "lan-bridge.log");

const xml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const launchctl = (...args) => execFileSync("/bin/launchctl", args, { stdio: "inherit" });

mkdirSync(agents, { recursive: true });
mkdirSync(support, { recursive: true, mode: 0o700 });
copyFileSync(new URL("./lan-bridge.mjs", import.meta.url), script + ".tmp");
renameSync(script + ".tmp", script);
writeFileSync(plist + ".tmp", `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(script)}</string>
    <string>--watch</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`, { mode: 0o644 });
execFileSync("/usr/bin/plutil", ["-lint", plist + ".tmp"], { stdio: "inherit" });
renameSync(plist + ".tmp", plist);

if (spawnSync("/bin/launchctl", ["print", job], { stdio: "ignore" }).status === 0) {
  launchctl("bootout", job);
}
launchctl("enable", job);
launchctl("bootstrap", domain, plist);
console.log("MyanFlix Wi-Fi bridge is enabled for this Mac login.");
