#!/usr/bin/env node
// One-shot real-GUI verification runner.
//
// Brings up everything the harness needs and reports results:
//   1. app server on http://127.0.0.1:3000 (starts .next/standalone if absent)
//   2. headless Edge/Chromium with CDP on port 9222 (launches one if absent)
//   3. node scripts/gui-verify.mjs (screenshots + assertions)
//
// Usage:  node scripts/gui-verify-run.mjs [--keep-open]
// Env:    GUI_APP_URL, GUI_CDP_URL, GUI_BROWSER (path override)
//
// On machines where the sandbox blocks browser IPC or child-process spawning,
// the browser step fails with a clear message — run this on a normal desktop
// session (or with sandbox escalation approved) instead.
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"

const ROOT = path.resolve(import.meta.dirname, "..")
const APP_URL = process.env.GUI_APP_URL || "http://127.0.0.1:3000"
const CDP_URL = process.env.GUI_CDP_URL || "http://127.0.0.1:9222"
const KEEP_OPEN = process.argv.includes("--keep-open")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function reachable(url) {
  try { const res = await fetch(url, { signal: AbortSignal.timeout(4000) }); return res.ok || res.status === 404 } catch { return false }
}

// ---- 1. app server -----------------------------------------------------------
let serverProc = null
if (await reachable(APP_URL)) {
  console.log(`app: already serving at ${APP_URL}`)
} else {
  const serverJs = path.join(ROOT, ".next", "standalone", "server.js")
  if (!fs.existsSync(serverJs)) {
    console.error("app: no server and no .next/standalone/server.js — run `npm run build` first.")
    process.exit(1)
  }
  console.log("app: starting standalone server on port 3000...")
  serverProc = spawn(process.execPath, [serverJs], {
    cwd: path.join(ROOT, ".next", "standalone"),
    env: { ...process.env, PORT: "3000", HOSTNAME: "127.0.0.1" },
    stdio: "ignore",
  })
  serverProc.on("error", () => { /* surfaced by the reachability wait below */ })
  const up = await (async () => {
    for (let i = 0; i < 40; i++) { if (await reachable(APP_URL)) return true; await sleep(500) }
    return false
  })()
  if (!up) { console.error("app: server did not come up on port 3000"); process.exit(1) }
  console.log("app: serving at " + APP_URL)
}

// ---- 2. browser with CDP -----------------------------------------------------
function findBrowser() {
  if (process.env.GUI_BROWSER) return process.env.GUI_BROWSER
  const candidates = process.platform === "win32"
    ? ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
       "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
       "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
       "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"]
    : process.platform === "darwin"
      ? ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
         "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
      : ["chromium", "chromium-browser", "google-chrome"]
  for (const candidate of candidates) {
    if (process.platform !== "win32") {
      const which = spawnSync("which", [candidate], { encoding: "utf8" })
      if (which.status !== 0) continue
    } else if (!fs.existsSync(candidate)) continue
    return candidate
  }
  return null
}

let browserProc = null
if (await reachable(CDP_URL + "/json/version")) {
  console.log("browser: CDP already available at " + CDP_URL)
} else {
  const browser = findBrowser()
  if (!browser) {
    console.error("browser: no Edge/Chromium found. Install one or set GUI_BROWSER.")
    process.exit(1)
  }
  const profile = path.join(os.tmpdir(), "zphoto-gui-verify-profile")
  console.log(`browser: launching ${path.basename(browser)} headless on port 9222...`)
  browserProc = spawn(browser, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-crashpad",
    "--no-first-run", "--no-default-browser-check", "--window-size=1600,1000",
    "--remote-debugging-port=9222", "--user-data-dir=" + profile,
  ], { stdio: "ignore" })
  browserProc.on("error", () => { /* surfaced by the CDP wait below */ })
  const cdpUp = await (async () => {
    for (let i = 0; i < 40; i++) { if (await reachable(CDP_URL + "/json/version")) return true; await sleep(500) }
    return false
  })()
  if (!cdpUp) {
    console.error("browser: CDP never came up. In sandboxed environments Chromium's IPC is blocked (named-pipe denial).")
    console.error("Run this script on a normal desktop session, or approve sandbox escalation for the browser launch.")
    if (browserProc) browserProc.kill()
    if (serverProc && !KEEP_OPEN) serverProc.kill()
    process.exit(1)
  }
  console.log("browser: CDP ready at " + CDP_URL)
}

// ---- 3. harness ---------------------------------------------------------------
const harness = spawn(process.execPath, [path.join(ROOT, "scripts", "gui-verify.mjs")], {
  cwd: ROOT, stdio: "inherit", env: { ...process.env, GUI_APP_URL: APP_URL, GUI_CDP_URL: CDP_URL },
})
const code = await new Promise((resolve) => harness.on("exit", resolve))

if (!KEEP_OPEN) {
  if (browserProc) browserProc.kill()
  if (serverProc) serverProc.kill()
}
console.log(code === 0 ? "gui-verify-run: ALL CHECKS PASSED" : "gui-verify-run: FAILURES DETECTED (see report above)")
process.exit(code ?? 1)