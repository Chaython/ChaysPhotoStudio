// Headless validation of tintCmyk in src/editor/plugins/spot-colors.ts —
// parity line 206 (spot colors/tints): the spot tint primitive.
// Pure 0-100 CMYK percentage math; no canvas.
import assert from 'node:assert/strict'
import { tintCmyk, type CmykInk } from '../src/editor/plugins/spot-colors'

function ink(c: number, m: number, y: number, k: number): CmykInk {
  return { c, m, y, k }
}

// --- 100% tint is the ink itself ---
{
  const r = tintCmyk(ink(80, 20, 0, 10), 100)
  assert.deepStrictEqual(r, ink(80, 20, 0, 10), 'a 100% tint reproduces the ink')
}

// --- 50% tint halves every density ---
{
  const r = tintCmyk(ink(80, 20, 0, 10), 50)
  assert.deepStrictEqual(r, ink(40, 10, 0, 5), 'a 50% tint halves each density')
}

// --- percent clamps below 0 and above 100 ---
{
  assert.deepStrictEqual(tintCmyk(ink(60, 0, 0, 0), -25), ink(0, 0, 0, 0), 'negative percent clamps to 0')
  assert.deepStrictEqual(tintCmyk(ink(60, 0, 0, 0), 250), ink(60, 0, 0, 0), 'percent above 100 clamps to 100')
}

// --- rounding: a 33% tint of 100 cyan rounds to 33 ---
{
  assert.strictEqual(tintCmyk(ink(100, 0, 0, 0), 33).c, 33, '33% of 100 rounds to 33')
}

console.log('spot tint: identity tint, half tint, percent clamping and rounding verified.')
