// Headless validation of the per-channel mask undo ledger in
// src/editor/engine/mask-undo-ledger.ts — parity line 216 follow-through.
import assert from "node:assert/strict"
import {
  createMaskUndoLedger, ledgerBeginEdit, ledgerUndoEdit, ledgerHasUndo,
} from "../src/editor/engine/mask-undo-ledger"

// --- per-channel independence ---
{
  const ledger = createMaskUndoLedger()
  const alphaA = new Uint8ClampedArray([255, 0, 255, 0])
  const alphaB = new Uint8ClampedArray([128, 128, 128, 128])
  ledgerBeginEdit(ledger, "A", alphaA)
  ledgerBeginEdit(ledger, "B", alphaB)
  assert.ok(ledgerHasUndo(ledger, "A"))
  assert.ok(ledgerHasUndo(ledger, "B"))
  alphaA[0] = 0; alphaA[2] = 0
  const written = ledgerUndoEdit(ledger, "A", alphaA)
  assert.ok(written !== null && written > 0, "undo wrote pixels")
  assert.deepStrictEqual(Array.from(alphaA), [255, 0, 255, 0], "A restored to snapshot")
  assert.ok(!ledgerHasUndo(ledger, "A"), "A entry dropped")
  assert.ok(ledgerHasUndo(ledger, "B"), "B unaffected by A undo")
  assert.deepStrictEqual(Array.from(alphaB), [128, 128, 128, 128], "B untouched")
}

// --- unchanged edits reuse the entry ---
{
  const ledger = createMaskUndoLedger()
  const alpha = new Uint8ClampedArray([10, 20, 30, 40])
  const first = ledgerBeginEdit(ledger, "L", alpha)
  const second = ledgerBeginEdit(ledger, "L", alpha)
  assert.strictEqual(first, second, "unchanged edit reuses the entry")
}

// --- undo without a pending edit ---
{
  const ledger = createMaskUndoLedger()
  const alpha = new Uint8ClampedArray([1, 2, 3, 4])
  assert.strictEqual(ledgerUndoEdit(ledger, "missing", alpha), null, "no entry -> null")
  assert.ok(!ledgerHasUndo(ledger, "missing"), "no entry recorded")
}

// --- repeated edits replace the snapshot ---
{
  const ledger = createMaskUndoLedger()
  const alpha = new Uint8ClampedArray([200, 100, 50, 25])
  ledgerBeginEdit(ledger, "L", alpha)
  alpha[0] = 0
  ledgerBeginEdit(ledger, "L", alpha)
  alpha[0] = 99
  ledgerUndoEdit(ledger, "L", alpha)
  assert.strictEqual(alpha[0], 0, "latest snapshot restored")
}

console.log("mask undo ledger: per-channel independence, reuse, guards and replacement verified.")
