// Headless validation of symbol lifecycle in
// src/editor/engine/symbol-lifecycle.ts — parity line 118 follow-through.
import assert from "node:assert/strict"
import { removeInstance, removeSymbol, renameSymbol } from "../src/editor/engine/symbol-lifecycle"
import type { LiveSymbolDoc } from "../src/editor/engine/live-symbols"

const doc: LiveSymbolDoc = {
  masters: {
    s1: [{ id: "a", x: 0, y: 0, fill: "#f00" }],
    s2: [{ id: "b", x: 1, y: 1, fill: "#0f0" }],
  },
  instances: {
    i1: { symbolId: "s1", overrides: [] },
    i2: { symbolId: "s1", overrides: [] },
    i3: { symbolId: "s2", overrides: [] },
  },
}

// --- removeInstance ---
{
  const d = removeInstance(doc, "i1")!
  assert.ok(d)
  assert.deepStrictEqual(Object.keys(d.instances).sort(), ["i2", "i3"])
  assert.strictEqual(removeInstance(doc, "nope"), null, "unknown instance")
}

// --- removeSymbol drops its instances only ---
{
  const d = removeSymbol(doc, "s1")!
  assert.ok(d)
  assert.strictEqual(d.masters.s1, undefined, "master gone")
  assert.deepStrictEqual(Object.keys(d.instances), ["i3"], "only s2 instance survives")
  assert.strictEqual(removeSymbol(doc, "nope"), null, "unknown symbol")
}

// --- renameSymbol repoints instances ---
{
  const d = renameSymbol(doc, "s1", "s1x")!
  assert.ok(d)
  assert.strictEqual(d.masters.s1, undefined)
  assert.ok(d.masters.s1x, "master renamed")
  assert.strictEqual(d.instances.i1.symbolId, "s1x")
  assert.strictEqual(d.instances.i2.symbolId, "s1x")
  assert.strictEqual(d.instances.i3.symbolId, "s2", "other instance untouched")
  assert.strictEqual(renameSymbol(doc, "s1", "s2"), null, "collision guard")
  assert.strictEqual(renameSymbol(doc, "nope", "z"), null, "unknown symbol")
}

// --- source never mutated ---
{
  const before = JSON.stringify(doc)
  removeSymbol(doc, "s1"); removeInstance(doc, "i1"); renameSymbol(doc, "s1", "q")
  assert.strictEqual(JSON.stringify(doc), before, "source unchanged")
}

console.log("symbol lifecycle: remove instance/symbol, rename repointing and guards verified.")
