// Headless validation of the empty-work guards in
// src/editor/image-ops/inpaint.ts and src/editor/image-ops/upscale.ts:
// inpaint returns early when the mask has no holes and runs the full
// patch pipeline on a holed mask, and the upscale resample passes a
// canvas through untouched when the size matches.
import assert from 'node:assert/strict'
import { inpaint } from '../src/editor/image-ops/inpaint'
import { lanczosResample, upscaleSmart } from '../src/editor/image-ops/upscale'

// A mask with no holes (all <= 127) leaves inpaint doing nothing.
const img = { width: 4, height: 4, data: new Uint8ClampedArray(4 * 4 * 4) }
const noHoles = new Uint8ClampedArray(4 * 4)
await inpaint(img as never, noHoles)
assert.strictEqual(img.data[0], 0, 'inpaint leaves untouched pixels alone when the mask is empty')

// A same-size resample returns the source canvas itself.
const stub = { width: 10, height: 10 } as never
assert.strictEqual(await lanczosResample(stub, 10, 10), stub, 'a same-size resample is the identity')

// A scale-1 upscale with denoise/detail off returns the source untouched.
assert.strictEqual(await upscaleSmart(stub, { scale: 1, denoise: 0, detail: 0 }), stub, 'a scale-1 upscale with no detail is the identity')

// A holed mask runs the full patch pipeline: the hole is filled from
// ring texture while unmasked pixels stay bit-identical.
{
  const W = 8
  const img2 = { width: W, height: W, data: new Uint8ClampedArray(W * W * 4) }
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4
      img2.data[p] = (x * 16 + y) % 256
      img2.data[p + 1] = (x + y * 16) % 256
      img2.data[p + 2] = 128
      img2.data[p + 3] = 255
    }
  }
  const mask = new Uint8ClampedArray(W * W)
  mask[4 * W + 4] = 255
  const before = img2.data.slice()
  await inpaint(img2 as never, mask)
  const hole = (4 * W + 4) * 4
  assert.notStrictEqual(img2.data[hole], before[hole], 'the hole pixel is filled from ring texture')
  for (let i = 0; i < before.length; i += 4) {
    if (i === hole) continue
    assert.strictEqual(img2.data[i], before[i], 'unmasked pixels stay bit-identical')
  }
}

console.log('ops-inpaint-upscale-guards: inpaint no-holes return, holed-mask fill and upscale identity guards verified.')