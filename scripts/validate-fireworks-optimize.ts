// Headless validation of the Fireworks Optimize panel helpers in
// src/editor/fireworks-optimize.ts — the size-estimate heuristics, size labels,
// 2-Up/4-Up pane captions and preview-pane encoding config behind parity line 107
// (per-slice web-image optimization). The module is deliberately React/engine-free
// so these heuristics are pure and headless.
import assert from 'node:assert/strict'
import { estimateOptimizedSizeBytes, optimizeSizeLabel, optimizePaneLabel, previewPaneEncoding } from '../src/editor/fireworks-optimize'

// --- size-estimate heuristics ---
assert.strictEqual(estimateOptimizedSizeBytes('png', 50, 1000), 1350, 'png scales with pixel count')
assert.strictEqual(estimateOptimizedSizeBytes('gif', 50, 1000), 620, 'gif scales with pixel count')
assert.strictEqual(estimateOptimizedSizeBytes('jpeg', 50, 1000), 230, 'jpeg mid quality')
assert.strictEqual(estimateOptimizedSizeBytes('jpeg', 0, 1000), 60, 'jpeg quality 0 is the floor')
assert.strictEqual(estimateOptimizedSizeBytes('jpeg', 100, 1000), 400, 'jpeg quality 100 is the ceiling')
assert.strictEqual(estimateOptimizedSizeBytes('webp', 50, 1000), 230, 'webp matches jpeg compression')
assert.ok(estimateOptimizedSizeBytes('jpeg', 0, 1000) < estimateOptimizedSizeBytes('jpeg', 100, 1000), 'higher quality is larger')

// --- human-readable size labels ---
assert.strictEqual(optimizeSizeLabel(500 * 1024), '500 KB', 'KB label')
assert.strictEqual(optimizeSizeLabel(2 * 1024 * 1024), '2.00 MB', 'MB label with two decimals')
assert.strictEqual(optimizeSizeLabel(500), '1 KB', 'sub-KB clamps to 1 KB')

// --- 2-Up/4-Up pane captions ---
assert.strictEqual(optimizePaneLabel(0, 1, 'jpeg', 50), 'Preview', 'single pane is Preview')
assert.strictEqual(optimizePaneLabel(0, 2, 'jpeg', 50), 'Original', 'first pane is Original')
assert.strictEqual(optimizePaneLabel(1, 2, 'jpeg', 50), 'Preview JPEG q50', 'lossy pane carries quality')
assert.strictEqual(optimizePaneLabel(1, 2, 'png', 50), 'Preview PNG', 'lossless pane has no quality')
assert.strictEqual(optimizePaneLabel(2, 4, 'gif', 50), 'Preview 2 GIF', '4-Up indexes the pane')

// --- preview-pane encoding config ---
assert.deepStrictEqual(previewPaneEncoding('jpeg', 50), { mime: 'image/jpeg', quality: 0.5 }, 'jpeg preview')
assert.deepStrictEqual(previewPaneEncoding('webp', 100), { mime: 'image/webp', quality: 1 }, 'webp preview')
assert.strictEqual(previewPaneEncoding('png', 50), null, 'png keeps the raw snapshot')
assert.strictEqual(previewPaneEncoding('gif', 50), null, 'gif keeps the raw snapshot')
assert.deepStrictEqual(previewPaneEncoding('jpeg', 150), { mime: 'image/jpeg', quality: 1 }, 'quality clamps high')
assert.deepStrictEqual(previewPaneEncoding('webp', -10), { mime: 'image/webp', quality: 0 }, 'quality clamps low')

console.log('fireworks optimize: size estimates, KB/MB labels, 2-Up/4-Up pane captions and preview-pane encoding config verified.')