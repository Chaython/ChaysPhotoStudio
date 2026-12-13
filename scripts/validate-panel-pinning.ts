// Headless validator for floating-window pinning and workspace layout locks.
// Run: node --import ./scripts/runner.mjs --experimental-strip-types scripts/validate-panel-pinning.ts
import assert from "node:assert/strict"

// The store reads/writes localStorage at import time. Node without
// --localstorage-file has none, so install an in-memory shim FIRST and
// dynamic-import the store afterwards.
const memory = new Map<string, string>()
const shim = {
  getItem: (key: string) => (memory.has(key) ? memory.get(key)! : null),
  setItem: (key: string, value: string) => { memory.set(key, String(value)) },
  removeItem: (key: string) => { memory.delete(key) },
  clear: () => memory.clear(),
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  get length() { return memory.size },
}
Object.defineProperty(globalThis, "localStorage", { value: shim, configurable: true })

const { useEditorStore } = await import("../src/editor/store") as any

const store = () => useEditorStore.getState()
const PANEL = "layers"

// ---- baseline: float a window, then move it while unpinned ----
store().floatPanel(PANEL, { x: 500, y: 220, w: 300, h: 420 })
assert.ok(store().panels.floating[PANEL], "floatPanel creates the window")
const original = { ...store().panels.floating[PANEL] }
store().movePanel(PANEL, 120, 90)
assert.ok(store().panels.floating[PANEL].x !== original.x, "unpinned windows can be moved")

// ---- pinning blocks geometry changes ----
store().togglePanelPinned(PANEL)
assert.ok(store().pinnedPanels.includes(PANEL), "togglePanelPinned pins the window")
const pinnedRect = { ...store().panels.floating[PANEL] }
store().movePanel(PANEL, 30, 30)
assert.deepEqual(store().panels.floating[PANEL], pinnedRect, "pinned window ignores movePanel")
store().resizePanel(PANEL, 900, 900)
assert.deepEqual(store().panels.floating[PANEL], pinnedRect, "pinned window ignores resizePanel")
store().setPanelRect(PANEL, { x: 10, y: 10, w: 800, h: 800, z: 99, collapsed: false })
assert.deepEqual(store().panels.floating[PANEL], pinnedRect, "pinned window ignores setPanelRect")

// ---- persistence round-trip ----
const saved = JSON.parse(memory.get("zphoto-pinned-panels-v1") ?? "[]")
assert.ok(Array.isArray(saved) && saved.includes(PANEL), "pins persist to storage")

// ---- unppin restores dragging ----
store().togglePanelPinned(PANEL)
assert.ok(!store().pinnedPanels.includes(PANEL), "second toggle unpins")
store().movePanel(PANEL, 60, 60)
assert.ok(store().panels.floating[PANEL].x !== pinnedRect.x, "unpinned window moves again")

// ---- workspace panel lock blocks movement for everyone ----
store().setWorkspaceLayoutLock("panels", true)
const lockedRect = { ...store().panels.floating[PANEL] }
store().movePanel(PANEL, 5, 5)
assert.deepEqual(store().panels.floating[PANEL], lockedRect, "panel lock blocks movePanel")
store().floatPanel("color", { x: 100, y: 100, w: 260, h: 380 })
assert.ok(!store().panels.floating["color"], "panel lock rejects floatPanel")
store().setWorkspaceLayoutLock("panels", false)

// ---- tools lock does not block panel geometry (separate concern) ----
store().setWorkspaceLayoutLock("tools", true)
store().movePanel(PANEL, 70, 70)
assert.ok(store().panels.floating[PANEL].x === 70 || store().panels.floating[PANEL].x !== lockedRect.x,
  "tools lock leaves panel movement intact")
store().setWorkspaceLayoutLock("tools", false)

console.log("Floating-window pinning and workspace layout locks behave consistently")