// Headless validation of extractCmykPlates in src/editor/engine/separations.ts —
// print separations plate extraction (parity rows 55/110/224). Pure data; no canvas.
import assert from 'node:assert/strict'
import { extractCmykPlates } from '../src/editor/engine/separations'
import { rgbToCmyk } from '../src/editor/plugins/spot-colors'

// --- white pixels produce empty plates ---
{
  const rgba = new Uint8ClampedArray([255, 255, 255, 255])
  const { c, m, y, k } = extractCmykPlates(rgba, 1)
  assert.deepStrictEqual([...c], [0])
  assert.deepStrictEqual([...m], [0])
  assert.deepStrictEqual([...y], [0])
  assert.deepStrictEqual([...k], [0])
}

// --- coloured pixel matches the shared rgbToCmyk conversion scaled to 0-255 ---
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 128, 0, 0, 255, 255])
  const { c, m, y, k } = extractCmykPlates(rgba, 2)
  const expect = (i: number) => {
    const ink = rgbToCmyk(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
    return [Math.round(ink.c * 2.55), Math.round(ink.m * 2.55), Math.round(ink.y * 2.55), Math.round(ink.k * 2.55)]
  }
  assert.deepStrictEqual([...c], [expect(0)[0], expect(1)[0]])
  assert.deepStrictEqual([...k], [expect(0)[3], expect(1)[3]])
  assert.ok(m[0] > 0 || y[0] > 0, 'red pixel carries magenta/yellow ink')
}

// --- alpha is ignored ---
{
  const opaque = new Uint8ClampedArray([10, 200, 30, 255])
  const ghost = new Uint8ClampedArray([10, 200, 30, 0])
  const a = extractCmykPlates(opaque, 1)
  const b = extractCmykPlates(ghost, 1)
  assert.deepStrictEqual([...a.c], [...b.c])
  assert.deepStrictEqual([...a.k], [...b.k])
}

// --- non-positive counts yield empty plates ---
{
  const { c, k } = extractCmykPlates(new Uint8ClampedArray(8), 0)
  assert.equal(c.length, 0)
  assert.equal(k.length, 0)
}

console.log('separations: white plates empty, ink scaling, alpha ignored and empty-count guards verified.')
