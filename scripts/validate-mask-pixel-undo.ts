// Headless validation of the mask pixel-content undo pairing in
// src/editor/engine/mask-pixel-undo.ts (parity line 216). Pure data; no canvas.
import assert from 'node:assert/strict'
import { beginMaskPixelEdit, undoMaskPixelEdit } from '../src/editor/engine/mask-pixel-undo'

function alpha(values: number[]): Uint8ClampedArray {
  return new Uint8ClampedArray(values)
}

// --- first edit always records an entry ---
{
  const before = alpha([0, 128, 255])
  const entry = beginMaskPixelEdit(null, before)
  assert.ok(entry, 'first edit records an entry')
  assert.deepStrictEqual(Array.from(entry.snapshot), [0, 128, 255], 'snapshot copies pre-edit pixels')
}

// --- unchanged edit reuses the entry (no useless undo record) ---
{
  const before = alpha([10, 20, 30])
  const entry = beginMaskPixelEdit(null, before)
  const same = beginMaskPixelEdit(entry, alpha([10, 20, 30]))
  assert.strictEqual(same, entry, 'unchanged alpha reuses the entry')
}

// --- changed edit refreshes the snapshot ---
{
  const before = alpha([10, 20, 30])
  const entry = beginMaskPixelEdit(null, before)
  const changed = beginMaskPixelEdit(entry, alpha([10, 21, 30]))
  assert.notStrictEqual(changed, entry, 'changed alpha refreshes')
  assert.deepStrictEqual(Array.from(changed.snapshot), [10, 21, 30], 'refreshed snapshot is current')
}

// --- undo restores the pre-edit pixels exactly ---
{
  const before = alpha([5, 6, 7])
  const entry = beginMaskPixelEdit(null, before)
  const live = alpha([0, 0, 0]) // the edit happened
  const written = undoMaskPixelEdit(entry, live)
  assert.strictEqual(written, 3, 'undo writes every pixel')
  assert.deepStrictEqual(Array.from(live), [5, 6, 7], 'pre-edit pixels restored')
}

// --- snapshot independence from later live edits ---
{
  const before = alpha([1, 2, 3])
  const entry = beginMaskPixelEdit(null, before)
  alpha([9, 9, 9]) // live buffer diverges
  assert.deepStrictEqual(Array.from(entry.snapshot), [1, 2, 3], 'snapshot unaffected by live edits')
}

console.log('mask pixel undo: entry recording, unchanged skip, refresh, exact restore and independence verified.')
