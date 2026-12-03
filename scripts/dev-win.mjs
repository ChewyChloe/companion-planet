// Windows desktop development from WSL: the Vite dev server runs here with hot reload,
// and Windows' Electron loads it, so the real Windows shell (tray, shortcut, transparency) is tested.
// Changes under electron/, server/ or shared/ are synced to the Windows copy and restart Electron.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, watch } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const devUrl = "http://localhost:5173";
const synced = ["electron", "server", "shared"];
const log = (message) => console.log(`\x1b[35m[dev-win]\x1b[0m ${message}`);

function windowsLocalAppData() {
  const value = execFileSync("cmd.exe", ["/c", "echo %LOCALAPPDATA%"], { cwd: "/mnt/c", encoding: "utf8" }).trim();
  return execFileSync("wslpath", ["-u", value], { encoding: "utf8" }).trim();
}

const copy = path.join(windowsLocalAppData(), "companion-planet-build");
const electronExe = path.join(copy, "node_modules", "electron", "dist", "electron.exe");
if (!existsSync(electronExe)) {
  log(`Windows dependencies not found in ${copy}. Run \`npm run package:win:wsl\` once first.`);
  process.exit(1);
}
const lockHash = createHash("sha256").update(readFileSync(path.join(root, "package-lock.json"))).digest("hex");
const savedHash = existsSync(path.join(copy, ".lock-hash")) ? readFileSync(path.join(copy, ".lock-hash"), "utf8").trim() : "";
if (savedHash.toLowerCase() !== lockHash) {
  log("package-lock.json changed since the last Windows install; run `npm run package:win:wsl` if Electron fails to load a module.");
}
const copyWindowsPath = execFileSync("wslpath", ["-w", copy], { encoding: "utf8" }).trim();

function sync() {
  for (const dir of synced) cpSync(path.join(root, dir), path.join(copy, dir), { recursive: true, force: true });
  cpSync(path.join(root, "package.json"), path.join(copy, "package.json"), { force: true });
}

function stopElectron() {
  // Only this copy's Electron: leaves the installed app and other Electron programs alone.
  execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*companion-planet-build*' } | Stop-Process -Force"],
  { cwd: "/mnt/c", stdio: "ignore" });
}

let electron = null;
let restarting = false;
function startElectron() {
  const child = spawn(electronExe, [copyWindowsPath], {
    cwd: "/mnt/c",
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, COMPANION_DEV_URL: devUrl, WSLENV: [process.env.WSLENV, "COMPANION_DEV_URL"].filter(Boolean).join(":") },
  });
  electron = child;
  child.on("exit", () => {
    if (electron !== child) return;
    electron = null;
    if (!restarting && !shuttingDown)
      log("Electron closed. Save a file under electron/ (or rerun) to open it again; Vite keeps running.");
  });
}

function restart(reason) {
  restarting = true;
  try {
    stopElectron();
    sync();
    startElectron();
    log(`主程序已重啟 (${reason})`);
  } catch (error) {
    log(`restart failed: ${error.message}`);
  } finally {
    restarting = false;
  }
}

// Own process group, so shutdown reaches concurrently and both of its servers.
const vite = spawn("npm", ["run", "dev"], { cwd: root, stdio: ["ignore", "pipe", "inherit"], detached: true });
let started = false;
vite.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  if (!started && /Local:|ready in/.test(chunk.toString())) {
    started = true;
    sync();
    startElectron();
    log(`Windows Electron started, loading ${devUrl}`);
  }
});
vite.on("exit", (code) => {
  if (!shuttingDown) {
    log(`dev server exited (${code}); stopping.`);
    shutdown(code ?? 1);
  }
});

let timer = null;
for (const dir of synced) {
  watch(path.join(root, dir), { recursive: true }, (_event, file) => {
    clearTimeout(timer);
    timer = setTimeout(() => started && restart(`${dir}/${file ?? ""}`), 400);
  });
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(timer);
  try { stopElectron(); } catch { /* already gone */ }
  try { process.kill(-vite.pid, "SIGINT"); } catch { /* already gone */ }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
