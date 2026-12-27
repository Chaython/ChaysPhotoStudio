import assert from 'node:assert'
import { sampleGradient, gradientMapPixels, type GradientStop } from '../src/editor/image-ops/gradient-map'

const black: GradientStop = { pos: 0, r: 0, g: 0, b: 0 }
const white: GradientStop = { pos: 1, r: 255, g: 255, b: 255 }
// Two-stop black->white gradient: midpoint is mid grey, ends clamp.
{
  const mid = sampleGradient([black, white], 0.5)
  assert.ok(Math.abs(mid[0] - 127.5) < 0.01 && Math.abs(mid[2] - 127.5) < 0.01, 'midpoint grey')
  assert.deepStrictEqual(sampleGradient([black, white], 0), [0, 0, 0], 't=0 black')
  assert.deepStrictEqual(sampleGradient([black, white], 1), [255, 255, 255], 't=1 white')
  assert.deepStrictEqual(sampleGradient([black, white], -0.5), [0, 0, 0], 'below clamps')
  assert.deepStrictEqual(sampleGradient([black, white], 1.5), [255, 255, 255], 'above clamps')
}
// Three-stop gradient hits the middle stop exactly at its position.
{
  const mid: GradientStop = { pos: 0.5, r: 255, g: 0, b: 0 }
  const c = sampleGradient([black, mid, white], 0.5)
  assert.deepStrictEqual(c, [255, 0, 0], 'middle stop exact')
}
// Unsorted stops are handled (sorted internally).
assert.deepStrictEqual(sampleGradient([white, black], 0), [0, 0, 0], 'unsorted stops')
// Pixel mapping: black->first stop, white->last stop, alpha preserved.
{
  const buf = Uint8ClampedArray.from([0, 0, 0, 200, 255, 255, 255, 100])
  const out = gradientMapPixels(buf, [black, white])
  assert.deepStrictEqual(Array.from(out), [0, 0, 0, 200, 255, 255, 255, 100], 'lum mapped, alpha kept')
  assert.strictEqual(buf[0], 0, 'source untouched')
}
// Guards: empty stops copy, single stop fills flat.
{
  const buf = Uint8ClampedArray.from([10, 20, 30, 40])
  assert.deepStrictEqual(Array.from(gradientMapPixels(buf, [])), [10, 20, 30, 40], 'empty stops copy')
  const flat = gradientMapPixels(buf, [{ pos: 0.5, r: 7, g: 8, b: 9 }])
  assert.deepStrictEqual(Array.from(flat), [7, 8, 9, 40], 'single stop flat')
}
console.log('gradient map: two/three-stop sampling, clamping, unsorted stops, pixel mapping and guards verified.')
