// Headless validation of encodePlateSet/decodePlateSet in
// src/editor/engine/plate-export.ts — separation plate export (parity row
// 224). Pure data; no canvas.
import assert from 'node:assert/strict'
import { encodePlateSet, decodePlateSet } from '../src/editor/engine/plate-export'

// --- header layout: magic + LE pixel count + planes ---
{
  const plates = {
    c: new Uint8Array([10, 20, 30]),
    m: new Uint8Array([40, 50, 60]),
    y: new Uint8Array([70, 80, 90]),
    k: new Uint8Array([100, 110, 120]),
  }
  const bytes = encodePlateSet(plates, 3)
  assert.strictEqual(bytes.length, 8 + 12, 'header plus four planes')
  assert.deepStrictEqual(Array.from(bytes.slice(0, 4)), [0x43, 0x50, 0x53, 0x31], 'CPS1 magic')
  assert.strictEqual(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true), 3, 'LE pixel count')
  assert.strictEqual(bytes[8], 10, 'first cyan byte')
  assert.strictEqual(bytes[8 + 3], 40, 'magenta plane follows cyan')
}

// --- round trip preserves every plate byte ---
{
  const plates = {
    c: new Uint8Array([0, 255, 128]),
    m: new Uint8Array([255, 0, 64]),
    y: new Uint8Array([1, 2, 3]),
    k: new Uint8Array([254, 253, 0]),
  }
  const back = decodePlateSet(encodePlateSet(plates, 3))
  assert.ok(back, 'decode succeeds')
  assert.deepStrictEqual([back.c, back.m, back.y, back.k].map(a => Array.from(a)),
    [plates.c, plates.m, plates.y, plates.k].map(a => Array.from(a)), 'all plates round trip')
}

// --- bad magic and truncated payloads rejected ---
{
  const good = encodePlateSet({ c: new Uint8Array([1]), m: new Uint8Array([0]), y: new Uint8Array([0]), k: new Uint8Array([0]) }, 1)
  const badMagic = Uint8Array.from(good); badMagic[0] = 0x58
  assert.strictEqual(decodePlateSet(badMagic), null, 'bad magic rejected')
  assert.strictEqual(decodePlateSet(good.slice(0, good.length - 1)), null, 'truncated payload rejected')
  assert.strictEqual(decodePlateSet(new Uint8Array([1, 2, 3])), null, 'short header rejected')
}

// --- empty guard: header only, empty plates back ---
{
  const bytes = encodePlateSet({ c: new Uint8Array(0), m: new Uint8Array(0), y: new Uint8Array(0), k: new Uint8Array(0) }, 0)
  assert.strictEqual(bytes.length, 8, 'empty set is header only')
  const back = decodePlateSet(bytes)
  assert.ok(back, 'empty set decodes')
  assert.strictEqual(back.c.length, 0, 'empty plates back')
}

console.log('plate export: header layout, full round trip, bad magic/truncation rejection and empty guard verified.')
