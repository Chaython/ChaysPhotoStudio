// Headless validation of the pure vector-mask helpers in
// src/editor/engine/vector-mask.ts: cloneVectorMask (deep copy), mapVectorMask
// (transform every anchor), and normalizeVectorMask (coerce raw/project data
// into a clean mask). All pure; the bounds/render paths need a canvas.
import assert from 'node:assert/strict'
import { cloneVectorMask, mapVectorMask, normalizeVectorMask } from '../src/editor/engine/vector-mask'

function anchor(x: number, y: number, pair = true): any {
  return { x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair }
}
function sampleMask(): any {
  return {
    enabled: true,
    closed: true,
    anchors: [anchor(1, 2)],
    paths: [{ op: 'subtract', closed: true, anchors: [anchor(3, 4)] }],
  }
}

// cloneVectorMask: null stays null; otherwise a deep copy with equal values.
{
  assert.strictEqual(cloneVectorMask(null), null, 'a null mask clones to null')
  const m = sampleMask()
  const c = cloneVectorMask(m)!
  assert.notStrictEqual(c.anchors, m.anchors, 'the cloned anchor array is a new array')
  assert.notStrictEqual(c.anchors[0], m.anchors[0], 'the cloned anchor is a new object')
  assert.strictEqual(c.anchors[0].x, 1, 'the cloned anchor keeps its x')
  assert.strictEqual(c.paths![0].anchors[0].y, 4, 'the cloned path anchor keeps its y')
}

// mapVectorMask: null stays null; the mapper is applied to every anchor.
{
  assert.strictEqual(mapVectorMask(null, a => a), null, 'a null mask maps to null')
  const mapped = mapVectorMask(sampleMask(), a => ({ ...a, x: a.x * 2 }))!
  assert.strictEqual(mapped.anchors[0].x, 2, 'the top-level anchor x is doubled')
  assert.strictEqual(mapped.paths![0].anchors[0].x, 6, 'the path anchor x is doubled')
}

// normalizeVectorMask: invalid input is null; valid input coerces anchors, fixes
// bad ops, and defaults pair/enabled.
{
  assert.strictEqual(normalizeVectorMask(null), null, 'null normalizes to null')
  assert.strictEqual(normalizeVectorMask({}), null, 'a mask without anchors normalizes to null')
  const norm = normalizeVectorMask({
    enabled: true,
    closed: true,
    anchors: [{ x: 5, y: 6 }],
    paths: [{ op: 'bogus', closed: false, anchors: [{ x: 1, y: 2 }] }],
  })!
  assert.strictEqual(norm.anchors[0].x, 5, 'anchor x is preserved')
  assert.strictEqual(norm.anchors[0].inX, 0, 'a missing in-handle coerces to 0')
  assert.strictEqual(norm.anchors[0].pair, true, 'pair defaults to true')
  assert.strictEqual(norm.paths![0].op, 'add', 'an invalid op falls back to add')
  assert.strictEqual(norm.enabled, true, 'enabled defaults to true')
  const off = normalizeVectorMask({ enabled: false, closed: false, anchors: [anchor(0, 0, false)] })!
  assert.strictEqual(off.enabled, false, 'enabled:false is preserved')
  assert.strictEqual(off.anchors[0].pair, false, 'pair:false is preserved')
}

console.log('vector mask: cloneVectorMask, mapVectorMask, and normalizeVectorMask verified.')
