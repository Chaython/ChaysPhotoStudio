// Headless validation of VanishingPointManager in
// src/editor/plugins/gimp-vanishing-point.ts — the perspective-plane editing
// model: plane CRUD + active selection, point move, plane move/rotate/scale around
// an explicit center, the perspective matrix (currently a DLT stub returning
// identity), single/bulk JSON export-import round trips, tool state and notify.
// Pure in-memory Map state, fully headless.
import assert from 'node:assert/strict'
import { VanishingPointManager } from '../src/editor/plugins/gimp-vanishing-point'

const mgr = new VanishingPointManager()
mgr.setCanvasSize(200, 200)
const quad = () => [{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 40 }, { x: 10, y: 40 }]
const approx = (a: number, e: number, msg: string) =>
  assert.ok(Math.abs(a - e) < 1e-6, `${msg}: got ${a}, want ${e}`)

// --- initial state ---
assert.strictEqual(mgr.getPlanes().length, 0, 'starts with no planes')
assert.strictEqual(mgr.getActivePlane(), null, 'no active plane initially')
assert.strictEqual(mgr.getTool(), 'create', 'default tool is create')

// --- createPlane defaults + active + point-count guard ---
const p1 = mgr.createPlane(quad())
assert.strictEqual(p1.gridSize, 50, 'default grid size')
assert.strictEqual(p1.gridColor, '#00ffff', 'default grid color')
assert.strictEqual(p1.color, '#00ffff', 'default plane color')
assert.strictEqual(p1.showGrid, true, 'grid shown by default')
assert.strictEqual(mgr.getActivePlane()?.id, p1.id, 'createPlane activates the plane')
assert.throws(() => mgr.createPlane([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]), /exactly 4 points/, 'wrong point count throws')

// --- createPlaneFromCorners keeps corner order ---
const corners = mgr.createPlaneFromCorners({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 })
assert.deepStrictEqual(corners.points, [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], 'corners preserved in order')

// --- active selection + update + delete ---
const p2 = mgr.createPlane(quad())
assert.strictEqual(mgr.setActivePlane(p1.id), true, 'setActivePlane to a known plane')
assert.strictEqual(mgr.getActivePlane()?.id, p1.id, 'active plane switched')
assert.strictEqual(mgr.setActivePlane('nope'), false, 'setActivePlane to a missing id is false')
assert.strictEqual(mgr.updatePlane(p2.id, { name: 'Renamed' }), true, 'updatePlane succeeds')
assert.strictEqual(mgr.getPlane(p2.id)?.name, 'Renamed', 'update applied')
assert.strictEqual(mgr.updatePlane('nope', { name: 'x' }), false, 'updatePlane on missing is false')
assert.strictEqual(mgr.deletePlane(p2.id), true, 'deletePlane removes')
assert.strictEqual(mgr.getPlane(p2.id), undefined, 'deleted plane gone')
assert.strictEqual(mgr.deletePlane('nope'), false, 'deletePlane on missing is false')

// --- movePoint (index guard) ---
assert.strictEqual(mgr.movePoint(p1.id, 0, 99, 88), true, 'movePoint succeeds')
assert.deepStrictEqual(mgr.getPlane(p1.id)!.points[0], { x: 99, y: 88 }, 'point moved')
assert.strictEqual(mgr.movePoint(p1.id, 4, 0, 0), false, 'movePoint out of range is false')
assert.strictEqual(mgr.movePoint('nope', 0, 0, 0), false, 'movePoint on missing plane is false')

// --- movePlane translates every corner ---
mgr.movePlane(p1.id, 10, 20)
assert.deepStrictEqual(mgr.getPlane(p1.id)!.points[1], { x: 40, y: 40 }, 'movePlane shifts all points')

// --- rotatePlane 180deg around (0,0) maps (x,y)->(-x,-y) ---
const rot = mgr.createPlane([{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 40 }, { x: 10, y: 40 }])
mgr.rotatePlane(rot.id, 180, 0, 0)
approx(rot.points[0]!.x, -10, 'rotate 180 x')
approx(rot.points[0]!.y, -20, 'rotate 180 y')

// --- scalePlane around (0,0) maps (x,y)->(sx*x, sy*y) ---
const sc = mgr.createPlane([{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 40 }, { x: 10, y: 40 }])
mgr.scalePlane(sc.id, 2, 3, 0, 0)
assert.deepStrictEqual(sc.points[0], { x: 20, y: 60 }, 'scale x2/y3 around origin')

// --- perspective matrix (DLT stub returns identity) + missing guard ---
assert.deepStrictEqual(mgr.getPerspectiveMatrix(sc.id), [1, 0, 0, 0, 1, 0, 0, 0, 1], 'perspective matrix is the identity stub')
assert.strictEqual(mgr.getPerspectiveMatrix('nope'), null, 'perspective matrix on missing plane is null')

// --- single-plane export/import round trip ---
const json = mgr.exportPlane(sc.id)!
const back = mgr.importPlane(json)!
assert.deepStrictEqual(back.points, sc.points, 'imported plane matches exported points')
assert.strictEqual(mgr.exportPlane('nope'), null, 'exportPlane on missing is null')
assert.strictEqual(mgr.importPlane('{not json'), null, 'importPlane on bad json is null')

// --- bulk export/import ---
const all = JSON.parse(mgr.exportAllPlanes())
assert.ok(Array.isArray(all) && all.length >= 2, 'exportAllPlanes is an array of planes')
const fresh = new VanishingPointManager()
assert.strictEqual(fresh.importAllPlanes(mgr.exportAllPlanes()), all.length, 'importAllPlanes restores every plane')
assert.strictEqual(fresh.importAllPlanes('{bad'), 0, 'importAllPlanes on bad json is 0')

// --- tool state + subscribe/notify ---
mgr.setTool('edit')
assert.strictEqual(mgr.getTool(), 'edit', 'tool switched')
let count = 0
const unsub = mgr.subscribe(() => { count++ })
mgr.createPlane(quad())
assert.ok(count > 0, 'createPlane notifies')
const before = count
unsub()
mgr.createPlane(quad())
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('vanishing point manager: plane CRUD + active selection, point move, move/rotate/scale transforms, perspective matrix stub, single and bulk export/import round trips, tool state and notify verified.')
