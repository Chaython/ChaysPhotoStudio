// Headless validation of two pure dab helpers in src/editor/tools/dab-utils.ts:
// pressureFlow (pen-pressure -> flow ramp) and sourcePointFor (clone-stamp
// source-point mapping with scale/rotation/mirror). The rest of the module
// (blurredCopy, frequencyHeal, growDisk) needs a canvas, so this covers the
// pure math surface.
import assert from 'node:assert/strict'
import { pressureFlow, sourcePointFor, diskAverageColor, ditherGradient, smoothstep } from '../src/editor/tools/dab-utils'

function near(a: { x: number; y: number }, x: number, y: number, eps = 1e-9): boolean {
  return Math.abs(a.x - x) < eps && Math.abs(a.y - y) < eps
}

// pressureFlow: mouse/touch keeps full flow; pen scales flow by pressure.
assert.strictEqual(pressureFlow(0.5, false, 80), 80, 'a non-pen pointer keeps full flow')
assert.strictEqual(pressureFlow(0, true, 100), 35, 'pen at zero pressure gives 35% flow')
assert.strictEqual(pressureFlow(1, true, 100), 100, 'pen at full pressure gives full flow')
assert.ok(Math.abs(pressureFlow(0.5, true, 100) - 67.5) < 1e-9, 'pen at half pressure gives 67.5% flow')
assert.strictEqual(pressureFlow(2, true, 100), 100, 'pressure above 1 clamps to full flow')
assert.strictEqual(pressureFlow(-1, true, 100), 35, 'negative pressure clamps to the 35% floor')

// sourcePointFor: identity offset, scale, mirror, and 90-degree rotation.
assert.ok(near(sourcePointFor(10, 20, 5, 5, 100, 200, 0, false, 1), 105, 215), 'identity maps the offset from the reference')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, 0, false, 2), 2.5, 7.5), 'scale 2 halves the offset')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, 0, true, 1), -5, 15), 'mirroring negates dx')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, Math.PI / 2, false, 1), 15, -5), 'a 90-degree rotation swaps and negates')

// Disk colour averaging and Bayer dithering operate on a plain pixel buffer.
{
  const solid = { width: 4, height: 4, data: new Uint8ClampedArray(64) } as any
  for (let i = 0; i < 16; i++) { solid.data[i * 4] = 100; solid.data[i * 4 + 1] = 150; solid.data[i * 4 + 2] = 200; solid.data[i * 4 + 3] = 255 }
  assert.deepStrictEqual(diskAverageColor(solid, 2, 2, 1), [100, 150, 200], 'disk average of a solid colour')
  const clear = { width: 4, height: 4, data: new Uint8ClampedArray(64) } as any
  assert.strictEqual(diskAverageColor(clear, 2, 2, 1), null, 'a fully transparent disk averages to null')
  const gray = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(128) } as any
  ditherGradient(gray, 16)
  assert.notStrictEqual(gray.data[0], 128, 'dithering perturbs a flat gradient')
  const flat = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(128) } as any
  ditherGradient(flat, 0)
  assert.strictEqual(flat.data[0], 128, 'zero dither amount leaves pixels unchanged')
}

// smoothstep: the clamped cubic ramp with a degenerate-range fallback.
assert.strictEqual(smoothstep(0, 10, -5), 0, 'below the range clamps to 0')
assert.strictEqual(smoothstep(0, 10, 15), 1, 'above the range clamps to 1')
assert.strictEqual(smoothstep(0, 10, 5), 0.5, 'the midpoint maps to 0.5')
assert.strictEqual(smoothstep(5, 5, 6), 1, 'a degenerate range above hi is 1')
assert.strictEqual(smoothstep(5, 5, 4), 0, 'a degenerate range below hi is 0')

console.log('dab utils: pressureFlow ramp, sourcePointFor scale/rotate/mirror, smoothstep clamp/degenerate range, diskAverageColor and ditherGradient verified.')
