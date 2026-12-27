// Headless validation of overprintCombine in src/editor/plugins/spot-colors.ts —
// parity line 206 (spot colors and overprint): the overprint-combine primitive.
// Pure 0-100 CMYK percentage math; no canvas.
import assert from 'node:assert/strict'
import { overprintCombine, type CmykInk } from '../src/editor/plugins/spot-colors'

function ink(c: number, m: number, y: number, k: number): CmykInk {
  return { c, m, y, k }
}

// --- knockout replaces the destination ---
{
  const r = overprintCombine(ink(100, 0, 0, 0), ink(0, 100, 0, 0), false)
  assert.deepStrictEqual(r, ink(0, 100, 0, 0), 'knockout replaces the under ink')
}

// --- overprint sums per-channel densities ---
{
  const r = overprintCombine(ink(50, 0, 0, 0), ink(0, 60, 0, 0), true)
  assert.deepStrictEqual(r, ink(50, 60, 0, 0), 'overprint sums cyan and magenta')
}

// --- overprint caps each channel at 100 ---
{
  const r = overprintCombine(ink(80, 0, 0, 0), ink(50, 0, 0, 0), true)
  assert.strictEqual(r.c, 100, 'cyan density caps at 100')
}

// --- overprint sums black ---
{
  const r = overprintCombine(ink(0, 0, 0, 30), ink(0, 0, 0, 40), true)
  assert.strictEqual(r.k, 70, 'black sums to 70')
}

console.log('overprint combine: knockout replace, summed densities, per-channel cap and black summation verified.')
