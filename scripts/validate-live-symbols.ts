// Headless validation of live symbol document wiring in
// src/editor/engine/live-symbols.ts — parity line 204 follow-through.
import assert from "node:assert/strict"
import { updateMaster, resolveLiveInstance, setInstanceOverride, addInstance, type LiveSymbolDoc } from "../src/editor/engine/live-symbols"

function doc(): LiveSymbolDoc {
  return {
    masters: { sym: [{ id: "a", x: 0, y: 0, fill: "#ff0000" }, { id: "b", x: 1, y: 1, fill: "#00ff00" }, { id: "c", x: 2, y: 2, fill: "#0000ff" }] },
    instances: { inst1: { symbolId: "sym", overrides: [{ elementId: "b", x: 99 }] } },
  }
}

// --- master update preserves local overrides and drops removed-element ones ---
{
  const d = doc()
  const updated = updateMaster(d, "sym", [
    { id: "a", x: 5, y: 5, fill: "#ffffff" },
    { id: "b", x: 1, y: 1, fill: "#00ff00" },
  ])
  assert.strictEqual(updated.instances.inst1.overrides.length, 1, "override for removed element c dropped? no — c had none")
  const resolved = resolveLiveInstance(updated, "inst1")
  assert.ok(resolved)
  assert.strictEqual(resolved!.length, 2, "removed element gone")
  assert.strictEqual(resolved![0].x, 5, "master update propagates")
  assert.strictEqual(resolved![1].x, 99, "local override survives master update")
  assert.strictEqual(d.instances.inst1.overrides.length, 1, "source doc untouched")
}

// --- overrides for removed elements drop on update ---
{
  const d = doc()
  const withC = setInstanceOverride(d, "inst1", { elementId: "c", x: 7 })
  assert.ok(withC)
  const updated = updateMaster(withC, "sym", [{ id: "a", x: 0, y: 0, fill: "#ff0000" }])
  assert.strictEqual(updated.instances.inst1.overrides.length, 0, "c override dropped with element")
}

// --- setInstanceOverride replaces same-element overrides, guards scope ---
{
  const d = doc()
  const replaced = setInstanceOverride(d, "inst1", { elementId: "b", y: 50 })
  assert.ok(replaced)
  assert.strictEqual(replaced.instances.inst1.overrides.length, 1, "replaced not appended")
  assert.strictEqual(replaced.instances.inst1.overrides[0].y, 50, "new value kept")
  assert.strictEqual(setInstanceOverride(d, "inst1", { elementId: "zz", x: 1 }), null, "unknown element rejected")
  assert.strictEqual(setInstanceOverride(d, "nope", { elementId: "a", x: 1 }), null, "unknown instance rejected")
}

// --- addInstance guards ---
{
  const d = doc()
  const added = addInstance(d, "inst2", "sym")
  assert.ok(added)
  assert.deepStrictEqual(resolveLiveInstance(added, "inst2")!.map(e => e.x), [0, 1, 2], "fresh instance inherits master")
  assert.strictEqual(addInstance(d, "inst3", "missing"), null, "unknown symbol rejected")
  assert.strictEqual(addInstance(d, "inst1", "sym"), null, "duplicate instance rejected")
}

console.log("live symbols: master-update override survival, scoped overrides and instance guards verified.")
