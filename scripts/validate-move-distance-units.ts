import { strict as assert } from 'node:assert'
import { formatMoveDistance, pixelsPerMoveUnit } from '../src/editor/tools/move-distance-utils'

assert.equal(pixelsPerMoveUnit('px', true, 300, 12), 1)
assert.equal(pixelsPerMoveUnit('in', true, 300, 12), 300)
assert.equal(pixelsPerMoveUnit('cm', true, 254, 12), 100)
assert.equal(pixelsPerMoveUnit('mm', true, 254, 12), 10)
assert.equal(pixelsPerMoveUnit('in', false, 300, 150), 150)
assert.equal(pixelsPerMoveUnit('in', true, 0, 150), 72)
assert.equal(pixelsPerMoveUnit('in', false, 300, 0), 1)

assert.equal(formatMoveDistance(300, 'in', true, 300, 1), '1 in')
assert.equal(formatMoveDistance(150, 'cm', true, 300, 1), '1.3 cm')
assert.equal(formatMoveDistance(25.4, 'mm', true, 72, 1), '9 mm')
assert.equal(formatMoveDistance(12.34, 'px', true, 300, 1), '12.3 px')
assert.equal(formatMoveDistance(150, 'in', false, 300, 150), '1 in')
assert.equal(formatMoveDistance(10, 'invalid', true, 300, 1), '10 px')

// Edge cases: zero-resolution fallback for cm/mm, negative distances and
// sub-pixel rounding.
assert.ok(Math.abs(pixelsPerMoveUnit('cm', true, 0, 150) - 72 / 2.54) < 1e-9, 'cm falls back to 72dpi')
assert.ok(Math.abs(pixelsPerMoveUnit('mm', true, 0, 150) - 72 / 25.4) < 1e-9, 'mm falls back to 72dpi')
assert.equal(formatMoveDistance(-300, 'in', true, 300, 1), '-1 in', 'negative distances keep the sign')
assert.equal(formatMoveDistance(0.04, 'px', true, 300, 1), '0 px', 'sub-pixel distances round to 0 px')

// Guard branches: an unrecognised unit under document resolution hits the
// default (1), and a non-finite manual pixels-per-unit falls back to 1.
assert.equal(pixelsPerMoveUnit('xyz', true, 300, 150), 1, 'an unknown unit under document resolution defaults to 1')
assert.equal(pixelsPerMoveUnit('in', false, 300, Number.NaN), 1, 'a NaN manual pixels-per-unit falls back to 1')
assert.equal(formatMoveDistance(300, 'xyz', true, 300, 150), '300 px', 'an unknown unit formats as pixels')

console.log('Move distance unit validation passed')
