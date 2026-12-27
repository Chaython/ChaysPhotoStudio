// Headless validation of PathManager in src/editor/plugins/gimp-paths.ts — the
// paths/vectors editing model: path CRUD and active-path selection, point
// insert/remove/move/type/handle editing, closed toggle, duplicate copy semantics,
// the subscribe/notify channel and the SVG export/import round trip. exportSVG
// builds an unused Path2D, so a no-op Path2D shim keeps it headless.
import assert from 'node:assert/strict'
import { PathManager, type PathPoint } from '../src/editor/plugins/gimp-paths'

const g = globalThis as Record<string, unknown>
if (!g.Path2D) {
  g.Path2D = class Path2DShim {
    moveTo() {} lineTo() {} bezierCurveTo() {} quadraticCurveTo() {} closePath() {} arc() {} rect() {}
  }
}

const mgr = new PathManager()
mgr.setCanvasSize(100, 100)
const corner = (x: number, y: number): PathPoint => ({ x, y, type: 'corner' })

// --- createPath defaults + active-path selection ---
const tri = mgr.createPath('tri', [corner(0, 0), corner(10, 0), corner(10, 10)], true)
assert.strictEqual(tri.visible, true, 'new path visible')
assert.strictEqual(tri.strokeWidth, 2, 'default stroke width')
assert.strictEqual(tri.closed, true, 'closed flag honoured')
assert.strictEqual(mgr.getActivePath()?.id, tri.id, 'createPath activates the new path')
const other = mgr.createPath('other')
assert.strictEqual(mgr.getActivePath()?.id, other.id, 'second createPath re-activates')
assert.strictEqual(mgr.setActivePath(tri.id), true, 'setActivePath to existing')
assert.strictEqual(mgr.getActivePath()?.id, tri.id, 'active switched back')
assert.strictEqual(mgr.setActivePath('nope'), false, 'setActivePath missing is false')
assert.strictEqual(mgr.getPaths().length, 2, 'two paths tracked')

// --- point editing ---
assert.strictEqual(mgr.addPoint(tri.id, corner(5, 5)), true, 'addPoint appends')
assert.strictEqual(tri.points.length, 4, 'point appended')
assert.strictEqual(mgr.addPoint(tri.id, corner(1, 1), 0), true, 'addPoint at index 0')
assert.strictEqual(tri.points[0]!.x, 1, 'inserted at front')
assert.strictEqual(tri.points.length, 5, 'point inserted')
assert.strictEqual(mgr.addPoint('nope', corner(0, 0)), false, 'addPoint missing path is false')
assert.strictEqual(mgr.movePoint(tri.id, 0, 7, 8), true, 'movePoint')
assert.strictEqual(tri.points[0]!.x, 7, 'moved x')
assert.strictEqual(tri.points[0]!.y, 8, 'moved y')
assert.strictEqual(mgr.movePoint(tri.id, 99, 0, 0), false, 'movePoint out of range is false')
assert.strictEqual(mgr.setPointType(tri.id, 1, 'smooth'), true, 'setPointType')
assert.strictEqual(tri.points[1]!.type, 'smooth', 'type applied')
assert.strictEqual(mgr.setHandle(tri.id, 1, 'out', 3, 4), true, 'setHandle out')
assert.deepStrictEqual(tri.points[1]!.handleOut, { x: 3, y: 4 }, 'out handle stored')
assert.strictEqual(mgr.setHandle(tri.id, 1, 'in', 5, 6), true, 'setHandle in')
assert.deepStrictEqual(tri.points[1]!.handleIn, { x: 5, y: 6 }, 'in handle stored')
assert.strictEqual(mgr.removePoint(tri.id, 0), true, 'removePoint')
assert.strictEqual(tri.points.length, 4, 'point removed')
assert.strictEqual(mgr.removePoint(tri.id, 99), false, 'removePoint out of range is false')

// --- closed toggle, update, duplicate ---
assert.strictEqual(mgr.toggleClosed(tri.id), true, 'toggleClosed')
assert.strictEqual(tri.closed, false, 'closed flipped to false')
mgr.toggleClosed(tri.id)
assert.strictEqual(tri.closed, true, 'closed flipped back')
assert.strictEqual(mgr.updatePath(tri.id, { strokeColor: '#ff0000', strokeWidth: 5 }), true, 'updatePath')
assert.strictEqual(tri.strokeColor, '#ff0000', 'stroke color applied')
assert.strictEqual(mgr.updatePath('nope', { strokeWidth: 1 }), false, 'updatePath missing is false')
const dup = mgr.duplicatePath(tri.id)
assert.ok(dup && dup.id !== tri.id, 'duplicate gets a fresh id')
assert.strictEqual(dup!.name, 'tri copy', 'duplicate name suffix')
assert.strictEqual(dup!.points.length, tri.points.length, 'duplicate copies point count')
assert.notStrictEqual(dup!.points[0], tri.points[0], 'duplicate point objects are distinct')
assert.strictEqual(dup!.strokeColor, '#ff0000', 'duplicate copies stroke color')
assert.strictEqual(mgr.duplicatePath('nope'), null, 'duplicate missing path is null')

// --- deletePath clears the active path ---
assert.strictEqual(mgr.setActivePath(tri.id), true, 'activate tri before delete')
assert.strictEqual(mgr.deletePath(tri.id), true, 'deletePath')
assert.strictEqual(mgr.getActivePath(), null, 'deleting the active path clears selection')
assert.strictEqual(mgr.deletePath('nope'), false, 'deletePath missing is false')

// --- SVG export structure ---
assert.strictEqual(mgr.exportSVG(mgr.createPath('empty')), '', 'empty path exports empty string')
const sq = mgr.createPath('sq', [corner(0, 0), corner(20, 0), corner(20, 20)], true)
sq.strokeColor = '#00ff00'
const svg = mgr.exportSVG(sq)
assert.ok(svg.includes('M 0 0'), 'svg starts with M')
assert.ok(svg.includes('L 20 0') && svg.includes('L 20 20'), 'svg has L segments')
assert.ok(svg.includes('Z'), 'closed path appends Z')
assert.ok(svg.includes('stroke="#00ff00"'), 'stroke color emitted')
assert.ok(svg.includes('fill="none"'), 'no fill color emits fill none')
const curve = mgr.createPath('curve', [corner(0, 0), corner(10, 0)])
curve.points[0]!.handleOut = { x: 2, y: 0 }
curve.points[1]!.handleIn = { x: 8, y: 0 }
assert.ok(mgr.exportSVG(curve).includes(' C '), 'handleOut+handleIn emit a cubic C segment')

// --- SVG import round trip (importSVG parses the path-`d` data, not the markup) ---
const dAttr = /d="([^"]+)"/.exec(svg)![1]!
const back = mgr.importSVG(dAttr, 'round-trip')
assert.strictEqual(back.points.length, 3, 'imported point count')
assert.strictEqual(back.closed, true, 'imported closed flag')
assert.strictEqual(back.points[0]!.x, 0, 'imported first x')
assert.strictEqual(back.points[0]!.y, 0, 'imported first y')
assert.strictEqual(back.points[2]!.x, 20, 'imported last x')
assert.strictEqual(back.name, 'round-trip', 'imported name')

// --- subscribe/notify ---
let count = 0
const unsub = mgr.subscribe(() => { count++ })
mgr.createPath('notified')
assert.ok(count > 0, 'createPath notifies')
const before = count
unsub()
mgr.createPath('quiet')
assert.strictEqual(count, before, 'unsubscribed listener is not called')

console.log('path manager: CRUD + active selection, point insert/remove/move/type/handle editing, closed toggle, duplicate copy, SVG export/import round trip and notify verified.')
