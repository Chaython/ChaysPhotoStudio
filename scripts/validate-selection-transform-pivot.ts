import { strict as assert } from 'node:assert'
import { scaleRectAroundPivot, selectionTransformPivot, selectionTransformPivotPercent } from '../src/editor/tools/selection-transform-utils'

const bounds = { x: 10, y: 20, w: 80, h: 40 }
assert.deepEqual(selectionTransformPivot(bounds, 50, 50), { x: 50, y: 40 })
assert.deepEqual(selectionTransformPivot(bounds, 0, 0), { x: 10, y: 20 })
assert.deepEqual(selectionTransformPivot(bounds, 100, 100), { x: 90, y: 60 })
assert.deepEqual(selectionTransformPivot(bounds, 0, 100), { x: 10, y: 60 })
assert.deepEqual(selectionTransformPivot(bounds, 25, 75), { x: 30, y: 50 })
assert.deepEqual(selectionTransformPivot(bounds, -50, 150), { x: 10, y: 60 })
assert.deepEqual(selectionTransformPivot(bounds, Number.NaN, Number.POSITIVE_INFINITY), { x: 50, y: 40 })

assert.deepEqual(selectionTransformPivotPercent(bounds, { x: 50, y: 40 }), { x: 50, y: 50 })
assert.deepEqual(selectionTransformPivotPercent(bounds, { x: -10, y: 100 }), { x: 0, y: 100 })
assert.deepEqual(selectionTransformPivotPercent(bounds, { x: 30, y: 50 }), { x: 25, y: 75 })
assert.deepEqual(selectionTransformPivotPercent({ x: 1, y: 2, w: 0, h: 0 }, { x: 50, y: 50 }), { x: 50, y: 50 })

const start = { x: 10, y: 20, w: 80, h: 40 }
const center = { x: 50, y: 40 }
assert.deepEqual(scaleRectAroundPivot(start, 'se', { x: 130, y: 80 }, center), { x: -30, y: 0, w: 160, h: 80 })
assert.deepEqual(scaleRectAroundPivot(start, 'nw', { x: 30, y: 30 }, center), { x: 30, y: 30, w: 40, h: 20 })
assert.deepEqual(scaleRectAroundPivot(start, 'e', { x: 130, y: 40 }, center), { x: -30, y: 20, w: 160, h: 40 })
assert.deepEqual(scaleRectAroundPivot(start, 'se', { x: 130, y: 60 }, center, true), { x: -30, y: 0, w: 160, h: 80 })
const offCenter = scaleRectAroundPivot(start, 'se', { x: 170, y: 100 }, { x: 10, y: 20 })
assert.deepEqual(offCenter, { x: 10, y: 20, w: 160, h: 80 })
// The ne handle mirrors the se case about the horizontal axis.
assert.deepEqual(scaleRectAroundPivot(start, 'ne', { x: 130, y: 0 }, center), { x: -30, y: 0, w: 160, h: 80 })

// A handle coincident with the pivot cannot change that axis and must not explode in size.
assert.deepEqual(scaleRectAroundPivot(start, 'nw', { x: -100, y: -100 }, { x: 10, y: 20 }), start)
// The minimum scale floor: a pointer sitting exactly on the pivot drives each
// scaled axis to 0.01 (never zero), collapsing the rect toward the pivot.
assert.deepEqual(scaleRectAroundPivot(start, 'se', center, center), { x: 49.6, y: 39.8, w: 0.8, h: 0.4 }, 'a pointer on the pivot hits the 0.01 minimum scale')
// Vertical-only handles ('n'/'s') leave sx at 1; horizontal-only ('w'/'e') leave sy at 1.
assert.deepEqual(scaleRectAroundPivot(start, 'n', { x: 50, y: 0 }, center), { x: 10, y: 0, w: 80, h: 80 }, 'the n handle scales only vertically')
assert.deepEqual(scaleRectAroundPivot(start, 'w', { x: -30, y: 40 }, center), { x: -30, y: 20, w: 160, h: 40 }, 'the w handle scales only horizontally')

console.log('Marquee transform pivot validation passed')
