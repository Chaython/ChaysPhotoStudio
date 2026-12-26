// Headless validation of the path presets, smart-filter presets and the XCF
// parser rejections in src/editor/plugins/gimp-paths.ts,
// gimp-smart-objects.ts and gimp-xcf.ts.
import assert from 'node:assert/strict'
import { PATH_PRESETS } from '../src/editor/plugins/gimp-paths'
import { SMART_FILTER_PRESETS } from '../src/editor/plugins/gimp-smart-objects'
import { parseXcf } from '../src/editor/plugins/gimp-xcf'

// Path presets: every preset is a non-empty list of well-formed anchors.
assert.strictEqual(Object.keys(PATH_PRESETS).length, 5, 'five path presets')
const anchorTypes = new Set(['corner','smooth','symmetric'])
for (const [key, points] of Object.entries(PATH_PRESETS)) {
  assert.ok(points.length >= 3, key + ' has at least three anchors')
  for (const point of points) {
    assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), key + ' anchor coordinates are finite')
    assert.ok(anchorTypes.has(point.type), key + ' anchor type is valid')
    if (point.type !== 'corner') {
      assert.ok(point.handleIn && Number.isFinite(point.handleIn.x) && Number.isFinite(point.handleIn.y), key + ' handleIn is finite')
      assert.ok(point.handleOut && Number.isFinite(point.handleOut.x) && Number.isFinite(point.handleOut.y), key + ' handleOut is finite')
    }
  }
}

// Smart-filter presets: type/name/params/blend/opacity stay well-formed.
assert.strictEqual(Object.keys(SMART_FILTER_PRESETS).length, 8, 'eight smart-filter presets')
for (const [key, filter] of Object.entries(SMART_FILTER_PRESETS)) {
  assert.strictEqual(filter.type, key, key + ' keeps its key as the type')
  assert.ok(filter.name, key + ' has a name')
  assert.strictEqual(typeof filter.enabled, 'boolean', key + ' enabled is a boolean')
  assert.ok(filter.params && typeof filter.params === 'object', key + ' has params')
  assert.ok(typeof filter.blendMode === 'string' && filter.blendMode, key + ' has a blend mode')
  assert.ok(filter.opacity >= 0 && filter.opacity <= 100, key + ' opacity is 0-100')
}

// XCF parsing rejects truncated files, foreign magics and unsupported versions.
await assert.rejects(parseXcf(new ArrayBuffer(4)), /Truncated XCF file/)
{
  const foreign = new ArrayBuffer(13)
  new DataView(foreign).setUint32(9, 1, false)
  await assert.rejects(parseXcf(foreign), /Not a GIMP XCF file/)
}
{
  const buf = new ArrayBuffer(13)
  const view = new DataView(buf)
  const magic = 'gimp xcf '
  for (let i = 0; i < magic.length; i++) view.setUint8(i, magic.charCodeAt(i))
  view.setUint32(9, 12, false)
  await assert.rejects(parseXcf(buf), /Unsupported XCF version 12/)
}

// Signature pinning: the rectangle preset is a four-corner 100..300 box;
// gaussian-blur ships radius 10 and smart-sharpen amount 100.
const rectangle = PATH_PRESETS.rectangle
assert.strictEqual(rectangle.length, 4, 'the rectangle preset has four corners')
assert.deepStrictEqual(rectangle[0], { x: 100, y: 100, type: 'corner' }, 'the rectangle starts at 100,100')
assert.strictEqual(SMART_FILTER_PRESETS['gaussian-blur'].params.radius, 10, 'gaussian-blur ships radius 10')
assert.strictEqual(SMART_FILTER_PRESETS['smart-sharpen'].params.amount, 100, 'smart-sharpen ships amount 100')

console.log('gimp-paths-smartfilters-xcf: path anchors, smart-filter presets, XCF rejections and signature pinning verified.')