// Headless validation of blendColors in src/editor/engine/blend-modes.ts —
// separable blend-mode compositing (parity lines 21/92). Pure math; no canvas.
import assert from 'node:assert/strict'
import { blendColors } from '../src/editor/engine/blend-modes'

function rgb(r: number, g: number, b: number) { return { r, g, b } }

// --- normal replaces the base ---
assert.deepStrictEqual(blendColors(rgb(10, 20, 30), rgb(200, 100, 50), 'normal'), rgb(200, 100, 50))

// --- multiply with white is the blend itself ---
assert.deepStrictEqual(blendColors(rgb(255, 255, 255), rgb(128, 128, 128), 'multiply'), rgb(128, 128, 128))

// --- screen with black is the blend itself ---
assert.deepStrictEqual(blendColors(rgb(0, 0, 0), rgb(200, 200, 200), 'screen'), rgb(200, 200, 200))

// --- darken / lighten pick per-channel min / max ---
assert.deepStrictEqual(blendColors(rgb(100, 200, 50), rgb(150, 100, 250), 'darken'), rgb(100, 100, 50))
assert.deepStrictEqual(blendColors(rgb(100, 200, 50), rgb(150, 100, 250), 'lighten'), rgb(150, 200, 250))

// --- difference is the absolute per-channel delta ---
assert.deepStrictEqual(blendColors(rgb(200, 50, 100), rgb(50, 200, 100), 'difference'), rgb(150, 150, 0))

// --- exclusion with black is the blend itself ---
assert.deepStrictEqual(blendColors(rgb(0, 0, 0), rgb(200, 200, 200), 'exclusion'), rgb(200, 200, 200))

// --- overlay / hard-light with a white base stay white ---
assert.deepStrictEqual(blendColors(rgb(255, 255, 255), rgb(128, 128, 128), 'overlay'), rgb(255, 255, 255))
assert.deepStrictEqual(blendColors(rgb(255, 255, 255), rgb(128, 128, 128), 'hard-light'), rgb(255, 255, 255))

// --- color-dodge saturates to white; color-burn with black stays black ---
assert.deepStrictEqual(blendColors(rgb(100, 100, 100), rgb(255, 255, 255), 'color-dodge'), rgb(255, 255, 255))
assert.deepStrictEqual(blendColors(rgb(0, 0, 0), rgb(200, 200, 200), 'color-burn'), rgb(0, 0, 0))

// --- soft-light keeps black and white bases ---
assert.deepStrictEqual(blendColors(rgb(0, 0, 0), rgb(200, 200, 200), 'soft-light'), rgb(0, 0, 0))
assert.deepStrictEqual(blendColors(rgb(255, 255, 255), rgb(200, 200, 200), 'soft-light'), rgb(255, 255, 255))

console.log('blend modes: normal, multiply, screen, darken/lighten, difference, exclusion, overlay, hard-light, dodge/burn and soft-light verified.')
