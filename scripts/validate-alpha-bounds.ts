// Headless validation of the pure geometry helpers in
// src/editor/utils/canvas.ts (alphaBounds, clampRectToSize). The module's
// other exports are canvas-bound; these two operate on plain arrays/rects.
import assert from 'node:assert/strict'
import { alphaBounds, clampRectToSize } from '../src/editor/utils/canvas'

// alphaBounds returns the bounding box of non-zero alpha pixels.
// An all-zero alpha has no bounds.
assert.strictEqual(alphaBounds(new Uint8Array(9), 3, 3), null, 'all-zero alpha -> null')

// A single non-zero pixel yields a 1x1 box at its position.
assert.deepStrictEqual(alphaBounds(new Uint8Array([0, 0, 0, 0, 255, 0, 0, 0, 0]), 3, 3), { x: 1, y: 1, w: 1, h: 1 }, 'single pixel bbox')

// Padding expands the box; the two diagonal corners span the whole canvas.
assert.deepStrictEqual(alphaBounds(new Uint8Array([0, 0, 0, 0, 255, 0, 0, 0, 0]), 3, 3, 1), { x: 0, y: 0, w: 3, h: 3 }, 'pad 1 expands to full canvas')
assert.deepStrictEqual(alphaBounds(new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0, 255]), 3, 3), { x: 0, y: 0, w: 3, h: 3 }, 'diagonal corners span canvas')

// Padding is clamped to the canvas dimensions.
assert.deepStrictEqual(alphaBounds(new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0, 0]), 3, 3, 5), { x: 0, y: 0, w: 3, h: 3 }, 'pad clamped to canvas')

// clampRectToSize clamps the rect into [0, w] x [0, h].
assert.deepStrictEqual(clampRectToSize({ x: -5, y: -5, w: 10, h: 10 }, 10, 10), { x: 0, y: 0, w: 5, h: 5 }, 'negative origin clamps to 0')
assert.deepStrictEqual(clampRectToSize({ x: 5, y: 5, w: 10, h: 10 }, 10, 10), { x: 5, y: 5, w: 5, h: 5 }, 'overflow clamps to the far edge')
assert.deepStrictEqual(clampRectToSize({ x: 2, y: 3, w: 4, h: 4 }, 10, 10), { x: 2, y: 3, w: 4, h: 4 }, 'in-bounds rect is unchanged')

// Non-square canvas: x = i % w, y = (i / w) | 0 (all earlier cases were 3x3).
assert.deepStrictEqual(alphaBounds(new Uint8Array([0, 0, 0, 0, 0, 255, 0, 0]), 4, 2), { x: 1, y: 1, w: 1, h: 1 }, 'non-square single pixel indexes by width')
assert.deepStrictEqual(alphaBounds(new Uint8Array([255, 0, 0, 0, 0, 0, 0, 255]), 4, 2), { x: 0, y: 0, w: 4, h: 2 }, 'non-square diagonal spans the canvas')
assert.strictEqual(alphaBounds(new Uint8Array(0), 4, 2), null, 'empty alpha array -> null')

// clampRectToSize floors the origin and ceils the far edge (fractional inputs).
assert.deepStrictEqual(clampRectToSize({ x: 1.2, y: 2.7, w: 3.3, h: 4.4 }, 10, 10), { x: 1, y: 2, w: 4, h: 6 }, 'fractional rect floors origin / ceils edge')
assert.deepStrictEqual(clampRectToSize({ x: 0.4, y: 0.6, w: 2.2, h: 1.1 }, 10, 10), { x: 0, y: 0, w: 3, h: 2 }, 'fractional rect near the origin edge')

console.log('canvas: alphaBounds bbox/padding/clamping and clampRectToSize rect clamping verified.')