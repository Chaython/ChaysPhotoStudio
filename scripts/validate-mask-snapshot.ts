// Headless validation of mask pixel snapshot/restore in
// src/editor/engine/mask-snapshot.ts — undo-safe mask editing (parity line 92).
// Pure data manipulation; no canvas.
import assert from 'node:assert/strict'
import { snapshotMaskPixels, restoreMaskPixels, maskPixelsEqual } from '../src/editor/engine/mask-snapshot'

// --- snapshot is an independent copy ---
{
  const alpha = new Uint8ClampedArray([0, 128, 255])
  const snap = snapshotMaskPixels(alpha)
  assert.deepStrictEqual([...snap], [0, 128, 255])
  alpha[1] = 200
  assert.deepStrictEqual([...snap], [0, 128, 255], 'snapshot unaffected by later edits')
}

// --- restore writes pixels back and reports the count ---
{
  const alpha = new Uint8ClampedArray([0, 200, 255])
  const snap = new Uint8Array([0, 128, 255])
  assert.equal(restoreMaskPixels(snap, alpha), 3)
  assert.deepStrictEqual([...alpha], [0, 128, 255])
}

// --- length mismatch is rejected ---
{
  const alpha = new Uint8ClampedArray([0, 128])
  assert.throws(() => restoreMaskPixels(new Uint8Array([1, 2, 3]), alpha), RangeError)
}

// --- equality detection drives undo skipping ---
{
  const alpha = new Uint8ClampedArray([10, 20, 30])
  const snap = snapshotMaskPixels(alpha)
  assert.ok(maskPixelsEqual(alpha, snap), 'identical after snapshot')
  alpha[2] = 31
  assert.ok(!maskPixelsEqual(alpha, snap), 'changed pixel detected')
  assert.ok(!maskPixelsEqual(new Uint8ClampedArray([10, 20]), snap), 'length mismatch not equal')
}

console.log('mask snapshot: independent copy, restore, mismatch guard and equality verified.')
