// Headless validation of SmartObjectManager source-link operations in
// src/editor/plugins/gimp-smart-objects.ts — dependency reporting, missing-source
// resolution, relinking after a source move and source-update propagation, which
// parity line 180 lists as remaining. Linked objects are built with
// createFromCanvas + externalizeObject (no fetch needed). Pure state, headless.
import assert from 'node:assert/strict'
import { SmartObjectManager } from '../src/editor/plugins/gimp-smart-objects'

const mgr = new SmartObjectManager()
mgr.setCanvasSize(64, 48)
const canvas = () => ({ width: 20, height: 10 } as HTMLCanvasElement)

// --- dependency reporting: two objects sharing one url ---
const a = mgr.createFromCanvas(canvas(), 'a')
const b = mgr.createFromCanvas(canvas(), 'b')
await mgr.externalizeObject(a.id, 'https://example.test/shared.png')
await mgr.externalizeObject(b.id, 'https://example.test/shared.png')
assert.deepStrictEqual(mgr.getDependents('https://example.test/shared.png').map(o => o.name).sort(), ['a', 'b'], 'dependents by url')
assert.deepStrictEqual(mgr.getDependents('https://example.test/none.png'), [], 'unknown url has no dependents')

// --- relink: move both instances to a new url ---
assert.strictEqual(mgr.relinkSource('https://example.test/shared.png', 'https://example.test/moved.png'), 2, 'relink updates both instances')
assert.deepStrictEqual(mgr.getDependents('https://example.test/shared.png'), [], 'old url has no dependents after relink')
assert.strictEqual(mgr.getDependents('https://example.test/moved.png').length, 2, 'new url has both dependents')
assert.strictEqual(mgr.relinkSource('https://example.test/none.png', 'https://x.test/y.png'), 0, 'relink with no match is 0')

// --- source-update propagation ---
assert.strictEqual(mgr.propagateSourceUpdate('https://example.test/moved.png', 'https://example.test/refreshed.png'), 2, 'propagate updates both')
assert.ok(mgr.getDependents('https://example.test/moved.png').every(o => o.source.data === 'https://example.test/refreshed.png'), 'both instances got refreshed data')
assert.strictEqual(mgr.propagateSourceUpdate('https://example.test/none.png', 'x'), 0, 'propagate with no match is 0')

// --- group children are included in dependency reporting ---
const grp = mgr.createGroup('grp')
const child = mgr.createFromCanvas(canvas(), 'child')
await mgr.externalizeObject(child.id, 'https://example.test/shared.png')
assert.strictEqual(mgr.addChild(grp.id, child.id), true, 'add linked child to group')
assert.deepStrictEqual(mgr.getDependents('https://example.test/shared.png').map(o => o.name), ['child'], 'group child is a dependent')

// --- missing-source resolution ---
assert.deepStrictEqual(mgr.findMissingLinks(), [], 'no missing links when all linked sources resolve')
const emb = mgr.createFromCanvas(canvas(), 'emb')
assert.strictEqual(mgr.findMissingLinks().some(o => o.id === emb.id), false, 'embedded object is never reported missing')
a.source.data = undefined
assert.ok(mgr.findMissingLinks().some(o => o.id === a.id), 'linked object without data is missing')
const nourl = mgr.createFromCanvas(canvas(), 'nourl')
await mgr.externalizeObject(nourl.id, 'https://example.test/z.png')
nourl.source.url = undefined
assert.ok(mgr.findMissingLinks().some(o => o.id === nourl.id), 'linked object without url is missing')

console.log('smart object links: dependency reporting, relink after move, source-update propagation, group-child dependents and missing-link resolution verified.')