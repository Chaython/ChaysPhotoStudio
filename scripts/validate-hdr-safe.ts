// Headless validation of the HDR-safety guards in src/editor/image-ops/index.ts:
// HDR_SAFE_ADJUSTMENTS / HDR_SAFE_FILTERS and the applyAdjustment/applyFilter
// scene-linear refusals. FloatPixelImage buffers, DOM-free.
import assert from 'node:assert/strict'
import { applyAdjustment, applyFilter, HDR_SAFE_ADJUSTMENTS, HDR_SAFE_FILTERS } from '../src/editor/image-ops'
import type { PixelImage } from '../src/editor/image-ops/pixel-data'

function floatImg(dynamicRange?: 'sdr' | 'scene-linear'): PixelImage {
  return { width: 1, height: 1, data: new Float32Array(4), precision: 'float32', dynamicRange }
}

// The safe sets hold exactly the documented members.
assert.deepStrictEqual([...HDR_SAFE_ADJUSTMENTS].sort(), ['exposure', 'hdr-toning'], 'HDR-safe adjustments')
assert.deepStrictEqual([...HDR_SAFE_FILTERS].sort(), ['box-blur', 'gaussian-blur', 'motion-blur', 'offset', 'radial-blur'], 'HDR-safe filters')
assert.ok(!HDR_SAFE_ADJUSTMENTS.has('curves' as never), 'curves is not HDR-safe')
assert.ok(!HDR_SAFE_FILTERS.has('median' as never), 'median is not HDR-safe')

// Scene-linear refuses non-safe adjustment/filter and accepts safe ones.
assert.throws(() => applyAdjustment(floatImg('scene-linear'), 'curves', {}), /not yet HDR-safe/, 'scene-linear curves refused')
assert.throws(() => applyFilter(floatImg('scene-linear'), 'median', {}), /not yet HDR-safe/, 'scene-linear median refused')
assert.doesNotThrow(() => applyAdjustment(floatImg('scene-linear'), 'exposure', {}), 'scene-linear exposure applies')
assert.doesNotThrow(() => applyFilter(floatImg('scene-linear'), 'gaussian-blur', { radius: 1 }), 'scene-linear gaussian-blur applies')

// SDR and byte-buffer images are not guarded.
assert.doesNotThrow(() => applyAdjustment(floatImg('sdr'), 'curves', {}), 'sdr float curves applies')
assert.doesNotThrow(() => applyFilter(floatImg('sdr'), 'median', { radius: 1 }), 'sdr float median applies')
assert.doesNotThrow(() => applyAdjustment({ width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as PixelImage, 'curves', {}), 'byte image curves applies')

// An unknown type has no definition and is a silent no-op.
assert.doesNotThrow(() => applyAdjustment(floatImg('sdr'), 'nope' as never, {}), 'an unknown adjustment is a silent no-op')
assert.throws(() => applyAdjustment(floatImg('scene-linear'), 'nope' as never, {}), /not yet HDR-safe/, 'an unknown type is still refused on scene-linear')

console.log('hdr-safe: HDR_SAFE sets and the scene-linear applyAdjustment/applyFilter guards verified.')