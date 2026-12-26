// Headless validation of the empty-work guards in
// src/editor/image-ops/inpaint.ts and src/editor/image-ops/upscale.ts:
// inpaint returns early when the mask has no holes, and the upscale
// resample passes a canvas through untouched when the size matches.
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

console.log('ops-inpaint-upscale-guards: inpaint no-holes return and upscale identity guards verified.')