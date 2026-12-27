// Headless validation of SmartObjectManager in
// src/editor/plugins/gimp-smart-objects.ts — embedded-vs-linked semantics
// (externalize/embed guards), the smart-filter stack (add/update/toggle/reorder/
// remove), layer-group children, transform/opacity/blend/visible/clip setters and
// duplicate/delete. Covers the linked/smart-object parity acceptance (embedded vs
// linked source state, filter order and visibility, group nesting).
import assert from 'node:assert/strict'
import { SmartObjectManager, type SmartFilter } from '../src/editor/plugins/gimp-smart-objects'

const mgr = new SmartObjectManager()
mgr.setCanvasSize(64, 48)

// --- createFromCanvas: embedded default, centered transform ---
const img = mgr.createFromCanvas({ width: 20, height: 10 } as HTMLCanvasElement, 'photo')
assert.strictEqual(img.type, 'embedded', 'canvas source is embedded')
assert.strictEqual(img.opacity, 100, 'default opacity')
assert.strictEqual(img.blendMode, 'normal', 'default blend')
assert.strictEqual(img.visible, true, 'default visible')
assert.strictEqual(img.clipped, false, 'default not clipped')
assert.deepStrictEqual(img.filters, [], 'no filters initially')
assert.strictEqual(img.transform.x, 22, 'centered x for 20px on 64px canvas')
assert.strictEqual(img.transform.y, 19, 'centered y for 10px on 48px canvas')
assert.strictEqual(mgr.getObject(img.id)?.name, 'photo', 'getObject by id')

// --- embedded -> linked (externalize) with guards ---
assert.strictEqual(await mgr.externalizeObject(img.id, 'https://example.test/p.png'), true, 'externalize embedded object')
assert.strictEqual(img.type, 'linked', 'object is now linked')
assert.strictEqual(img.source.url, 'https://example.test/p.png', 'linked source records the url')
assert.strictEqual(await mgr.externalizeObject(img.id, 'https://example.test/other.png'), false, 'already-linked object cannot re-externalize')
assert.strictEqual(await mgr.externalizeObject('nope', 'https://x.test/a.png'), false, 'externalize missing object is false')

// --- embed guards (the fetch-backed embed path needs a browser; guards are pure) ---
const emb = mgr.createFromCanvas({ width: 4, height: 4 } as HTMLCanvasElement, 'emb')
assert.strictEqual(await mgr.embedObject(emb.id), false, 'embed on an embedded object is false')
assert.strictEqual(await mgr.embedObject('nope'), false, 'embed missing object is false')

// --- smart-filter stack ---
const f1 = mgr.addFilter(img.id, { type: 'blur', name: 'Blur', enabled: true, params: { radius: 5 }, blendMode: 'normal', opacity: 100 })
assert.ok(f1 && f1.id, 'addFilter assigns an id')
const f2 = mgr.addFilter(img.id, { type: 'sharpen', name: 'Sharpen', enabled: true, params: { amount: 2 }, blendMode: 'normal', opacity: 80 })
assert.ok(f2 && f2.id, 'second filter added')
const F = img.filters as unknown as SmartFilter[]
assert.deepStrictEqual(F.map(f => f.name), ['Blur', 'Sharpen'], 'filter stack order')
assert.strictEqual(mgr.addFilter('nope', { type: 'x', name: 'x', enabled: true, params: {}, blendMode: 'normal', opacity: 100 }), null, 'addFilter on missing object is null')
assert.strictEqual(mgr.updateFilter(img.id, f1!.id, { radius: 9 }), true, 'updateFilter merges params')
assert.strictEqual((F[0]!.params as Record<string, number>).radius, 9, 'updated radius')
assert.strictEqual(mgr.updateFilter(img.id, 'missing', { radius: 1 }), false, 'updateFilter on missing filter is false')
assert.strictEqual(mgr.toggleFilter(img.id, f1!.id), true, 'toggleFilter flips enabled')
assert.strictEqual(F[0]!.enabled, false, 'Blur now disabled')
assert.strictEqual(mgr.toggleFilter(img.id, 'missing'), false, 'toggleFilter on missing filter is false')
assert.strictEqual(mgr.reorderFilters(img.id, f2!.id, 0), true, 'reorderFilters moves to front')
assert.deepStrictEqual(F.map(f => f.name), ['Sharpen', 'Blur'], 'Sharpen moved to front')
assert.strictEqual(mgr.reorderFilters(img.id, 'missing', 0), false, 'reorderFilters on missing filter is false')
assert.strictEqual(mgr.removeFilter(img.id, f1!.id), true, 'removeFilter removes Blur')
assert.deepStrictEqual((img.filters as unknown as SmartFilter[]).map(f => f.name), ['Sharpen'], 'only Sharpen remains')

// --- layer-group children ---
const grp = mgr.createGroup('bundle')
assert.strictEqual(grp.type, 'layer-group', 'group type')
assert.deepStrictEqual(grp.children, [], 'group starts empty')
assert.strictEqual(mgr.addChild(grp.id, img.id), true, 'add image to group')
assert.ok(!mgr.getRootObjects().some(o => o.id === img.id), 'child leaves the root list')
assert.ok(mgr.getAllObjects().some(o => o.id === img.id), 'child still reachable via getAllObjects')
assert.strictEqual(mgr.addChild(img.id, grp.id), false, 'cannot add to a non-group')
assert.strictEqual(mgr.addChild('nope', img.id), false, 'addChild missing parent is false')
assert.strictEqual(mgr.removeChild(grp.id, img.id), true, 'remove child from group')
assert.ok(mgr.getRootObjects().some(o => o.id === img.id), 'removed child returns to root list')

// --- setters ---
assert.strictEqual(mgr.setTransform(img.id, { scaleX: 2, rotation: 90 }), true, 'setTransform merges')
assert.strictEqual(img.transform.scaleX, 2, 'scaleX applied')
assert.strictEqual(img.transform.rotation, 90, 'rotation applied')
assert.strictEqual(mgr.setOpacity(img.id, 150), true, 'setOpacity clamps high')
assert.strictEqual(img.opacity, 100, 'opacity clamped to 100')
mgr.setOpacity(img.id, -10)
assert.strictEqual(img.opacity, 0, 'opacity clamped to 0')
assert.strictEqual(mgr.setBlendMode(img.id, 'multiply'), true, 'setBlendMode')
assert.strictEqual(img.blendMode, 'multiply', 'blend applied')
assert.strictEqual(mgr.setVisible(img.id, false), true, 'setVisible')
assert.strictEqual(img.visible, false, 'visible applied')
assert.strictEqual(mgr.setClipped(img.id, true), true, 'setClipped')
assert.strictEqual(img.clipped, true, 'clip applied')
assert.strictEqual(mgr.setOpacity('nope', 50), false, 'setter on missing object is false')

// --- duplicate and delete ---
const dup = mgr.duplicateObject(img.id)
assert.ok(dup && dup.id !== img.id, 'duplicate gets a fresh id')
assert.strictEqual(dup!.name, img.name + ' copy', 'duplicate name suffix')
assert.strictEqual(mgr.duplicateObject('nope'), null, 'duplicate missing object is null')
assert.strictEqual(mgr.deleteObject(dup!.id), true, 'delete duplicate')
assert.strictEqual(mgr.getObject(dup!.id), undefined, 'deleted object gone')
assert.strictEqual(mgr.deleteObject('nope'), false, 'delete missing object is false')

console.log('smart object manager: embedded/linked externalize+embed guards, filter stack order/visibility/reorder, group children, setters and duplicate/delete verified.')
