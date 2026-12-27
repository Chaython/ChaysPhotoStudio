// Headless validation of interpolateQuadPatch in src/editor/engine/quad-patch.ts —
// gradient mesh patch interpolation (parity line 178). Pure bilinear math; no canvas.
import assert from 'node:assert/strict'
import { interpolateQuadPatch, type PatchColor } from '../src/editor/engine/quad-patch'

function c(r: number, g: number, b: number, a = 0): PatchColor { return { r, g, b, a } }

// --- corner samples return their own color ---
{
  const c00 = c(0, 0, 0), c10 = c(100, 0, 0), c01 = c(0, 100, 0), c11 = c(0, 0, 100)
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 0, 0), c00, '(0,0) is c00')
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 1, 0), c10, '(1,0) is c10')
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 0, 1), c01, '(0,1) is c01')
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 1, 1), c11, '(1,1) is c11')
}

// --- center is the average of all four corners ---
{
  const r = interpolateQuadPatch(c(0,0,0), c(100,0,0), c(0,100,0), c(0,0,100), 0.5, 0.5)
  assert.strictEqual(r.r, 25, 'center red is the 4-corner mean')
  assert.strictEqual(r.g, 25, 'center green is the 4-corner mean')
  assert.strictEqual(r.b, 25, 'center blue is the 4-corner mean')
}

// --- top-edge midpoint blends only the top corners ---
{
  const r = interpolateQuadPatch(c(0,0,0), c(100,0,0), c(0,100,0), c(0,0,100), 0.5, 0)
  assert.strictEqual(r.r, 50, 'top midpoint red is the top-edge mean')
  assert.strictEqual(r.g, 0, 'top midpoint ignores the bottom corners')
}

// --- u/v clamp to [0,1] ---
{
  const c00 = c(0,0,0), c10 = c(100,0,0), c01 = c(0,100,0), c11 = c(0,0,100)
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 2, 0), c10, 'u=2 clamps to u=1')
  assert.deepStrictEqual(interpolateQuadPatch(c00, c10, c01, c11, 0, -1), c00, 'v=-1 clamps to v=0')
}

// --- alpha interpolates like the other channels ---
{
  const r = interpolateQuadPatch(c(0,0,0,0), c(0,0,0,0), c(0,0,0,0), c(0,0,0,100), 0.5, 0.5)
  assert.strictEqual(r.a, 25, 'alpha blends bilinearly to the center')
}

console.log('quad patch: corner identity, center mean, edge blend, clamping and alpha interpolation verified.')
