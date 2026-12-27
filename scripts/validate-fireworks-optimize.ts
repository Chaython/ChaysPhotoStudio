// Headless validation of the Fireworks optimize helpers in
// src/editor/fireworks-optimize.ts: size-estimate heuristics,
// human-readable labels and 2-Up/4-Up pane captions.
import assert from 'node:assert/strict'
import { estimateOptimizedSizeBytes, optimizeSizeLabel, optimizePaneLabel, previewPaneEncoding } from '../src/editor/fireworks-optimize'

// Size estimates: PNG/GIF scale with pixel count; lossy formats scale with quality.
assert.equal(estimateOptimizedSizeBytes('png', 80, 1000), 1350, 'PNG estimate is 1.35x pixels')
assert.equal(estimateOptimizedSizeBytes('gif', 80, 1000), 620, 'GIF estimate is 0.62x pixels')
assert.equal(estimateOptimizedSizeBytes('jpeg', 100, 1000), 400, 'JPEG q100 compresses to 0.40x')
assert.equal(estimateOptimizedSizeBytes('jpeg', 50, 1000), 230, 'JPEG q50 compresses to 0.23x')
assert.equal(estimateOptimizedSizeBytes('webp', 0, 1000), 60, 'WebP q0 floors at 0.06x')
assert.equal(estimateOptimizedSizeBytes('webp', 100, 1000), estimateOptimizedSizeBytes('jpeg', 100, 1000), 'lossy formats share the quality curve')

// Labels: MB from 1 MiB up, KB below (never 0 KB).
assert.equal(optimizeSizeLabel(1024 * 1024), '1.00 MB', 'the 1 MiB boundary prints MB')
assert.equal(optimizeSizeLabel(1024 * 1024 - 1), '1024 KB', 'just below the boundary stays KB')
assert.equal(optimizeSizeLabel(500), '1 KB', 'sub-KB estimates floor at 1 KB')
assert.equal(optimizeSizeLabel(2048), '2 KB', 'KB rounding')

// Pane captions: the first pane is the live original; previews carry settings.
assert.equal(optimizePaneLabel(0, 1, 'jpeg', 80), 'Preview', 'a single pane has no settings caption')
assert.equal(optimizePaneLabel(0, 2, 'jpeg', 80), 'Original', 'the first pane is the original')
assert.equal(optimizePaneLabel(1, 2, 'jpeg', 80), 'Preview JPEG q80', 'the 2-up preview carries format and quality')
assert.equal(optimizePaneLabel(1, 2, 'webp', 65), 'Preview WEBP q65', 'webp caption')
assert.equal(optimizePaneLabel(2, 4, 'png', 80), 'Preview 2 PNG', 'png captions carry no quality')
assert.equal(optimizePaneLabel(1, 4, 'gif', 80), 'Preview 1 GIF', 'gif captions keep the pane index')

// Live preview encoding: lossy formats round-trip the selected quality;
// PNG/GIF panes keep the raw (lossless / still-frame) snapshot.
assert.deepEqual(previewPaneEncoding('jpeg', 80), { mime: 'image/jpeg', quality: 0.8 }, 'jpeg preview encodes at quality')
assert.deepEqual(previewPaneEncoding('webp', 65), { mime: 'image/webp', quality: 0.65 }, 'webp preview encodes at quality')
assert.equal(previewPaneEncoding('png', 80), null, 'png preview stays lossless')
assert.equal(previewPaneEncoding('gif', 80), null, 'gif has no still-frame preview')
assert.equal(previewPaneEncoding('jpeg', 150)?.quality, 1, 'quality clamps to 100')
assert.equal(previewPaneEncoding('jpeg', -5)?.quality, 0, 'quality clamps to 0')

console.log('fireworks-optimize: size estimates, MB/KB labels, 2-Up/4-Up pane captions and live preview encoding verified.')