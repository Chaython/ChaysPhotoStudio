// Headless validation of the format-selection helpers in
// src/editor/plugins/gimp-formats.ts (getFormatCapabilities, formatSupports,
// getRecommendedFormat, getFormatForTargetSize, listSupportedFormats,
// getFormatsByCategory). The module's canvas import is headless-safe; these
// functions are pure table/switch logic.
import assert from 'node:assert/strict'
import { getFormatCapabilities, formatSupports, getRecommendedFormat, getFormatForTargetSize, listSupportedFormats, getFormatsByCategory } from '../src/editor/plugins/gimp-formats'

// getFormatCapabilities returns the table entry or null for an unknown format.
assert.ok(getFormatCapabilities('webp') !== null, 'webp has capabilities')
assert.strictEqual(getFormatCapabilities('nope'), null, 'unknown format is null')

// formatSupports checks a boolean feature flag; unknown format is false.
assert.strictEqual(formatSupports('webp', 'lossless'), true, 'webp is lossless')
assert.strictEqual(formatSupports('jpg', 'lossless'), false, 'jpg is not lossless')
assert.strictEqual(formatSupports('nope', 'lossless'), false, 'unknown format is false')

// getRecommendedFormat maps a use case to a format, defaulting to png.
assert.strictEqual(getRecommendedFormat('web'), 'webp', 'web -> webp')
assert.strictEqual(getRecommendedFormat('print'), 'tiff', 'print -> tiff')
assert.strictEqual(getRecommendedFormat('hdr'), 'exr', 'hdr -> exr')
assert.strictEqual(getRecommendedFormat('vector'), 'svg', 'vector -> svg')
assert.strictEqual(getRecommendedFormat('transparent'), 'png', 'transparent -> png')
assert.strictEqual(getRecommendedFormat('small-size'), 'avif', 'small-size -> avif')
assert.strictEqual(getRecommendedFormat('nope' as never), 'png', 'unknown use case defaults to png')


// getFormatForTargetSize picks a format from the uncompressed/target ratio.
// 2000x2000x3 / 1000 = 12000 (>50) -> avif.
assert.strictEqual(getFormatForTargetSize(2000, 2000, 1000, false), 'avif', 'huge ratio -> avif')
// 100x100x3 / 1500 = 20 (>10, not >20) -> jpg.
assert.strictEqual(getFormatForTargetSize(100, 100, 1500, false), 'jpg', 'mid ratio -> jpg')
// 10x10x3 / 100000 = 0.003 -> png.
assert.strictEqual(getFormatForTargetSize(10, 10, 100000, false), 'png', 'tiny ratio -> png')
// Transparency doubles bytes per pixel, raising the ratio.
assert.strictEqual(getFormatForTargetSize(1000, 1000, 5000, true), getFormatForTargetSize(1000, 1000, 10000, false), 'transparency matches halved target')

// listSupportedFormats returns the full table.
assert.ok(listSupportedFormats().length >= 10, 'at least ten formats')
assert.ok(listSupportedFormats().some(f => f.id === 'png'), 'png is listed')

// getFormatsByCategory groups formats into eight category buckets.
{
  const cats = getFormatsByCategory()
  assert.deepStrictEqual(Object.keys(cats).sort(), ['animation', 'archive', 'hdr', 'legacy', 'print', 'raw', 'vector', 'web'], 'eight category keys')

  assert.ok(cats.web.some(f => f.id === 'png'), 'png is in the web category')
}

// Signature pinning: web recommends webp, print/archive tiff, hdr exr,
// transparent png and vector svg; png carries transparency/animation,
// jpg has neither.
assert.strictEqual(getRecommendedFormat('web'), 'webp', 'web recommends webp')
assert.strictEqual(getRecommendedFormat('print'), 'tiff', 'print recommends tiff')
assert.strictEqual(getRecommendedFormat('hdr'), 'exr', 'hdr recommends exr')
assert.strictEqual(getRecommendedFormat('transparent'), 'png', 'transparent recommends png')
assert.strictEqual(getRecommendedFormat('vector'), 'svg', 'vector recommends svg')
assert.strictEqual(getFormatCapabilities('png')!.supports.transparency, true, 'png supports transparency')
assert.strictEqual(getFormatCapabilities('png')!.supports.animation, true, 'png supports animation (apng)')
assert.strictEqual(getFormatCapabilities('jpg')!.supports.transparency, false, 'jpg has no transparency')
assert.ok(formatSupports('png', 'transparency'), 'formatSupports confirms png transparency')
assert.ok(!formatSupports('jpg', 'layers'), 'formatSupports denies jpg layers')
assert.ok(formatSupports('exr', 'hdr'), 'formatSupports confirms exr hdr')
assert.ok(!formatSupports('jpg', 'hdr'), 'formatSupports denies jpg hdr')
assert.strictEqual(getFormatCapabilities('png')!.name, 'Portable Network Graphics', 'png keeps its name')
assert.ok(getFormatCapabilities('jpg')!.extensions.includes('.jpeg'), 'jpg lists the .jpeg extension')

console.log('gimp-formats: capabilities table lookup, feature flags, use-case recommendations, target-size selection, category grouping and signature pinning verified.')