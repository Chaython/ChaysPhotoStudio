// Headless validation of the adjustment-layer math (the 21-type registry in
// src/editor/image-ops/adjustments.ts). AdjustmentDef.apply mutates an
// ImageData in place and is a pure function, so deterministic types are checked
// against known inputs here. Complements validate-hdr-toning.ts.
import assert from 'node:assert/strict'
import { ADJUSTMENTS } from '../src/editor/image-ops/adjustments'

function img(r: number, g: number, b: number, a = 255): ImageData {
  return { data: new Uint8ClampedArray([r, g, b, a]), width: 1, height: 1 } as ImageData
}
function px(im: ImageData): [number, number, number, number] {
  return [im.data[0], im.data[1], im.data[2], im.data[3]]
}

// Invert: each channel becomes 255 - v; alpha is untouched.
{
  const im = img(10, 20, 30, 200)
  ADJUSTMENTS['invert'].apply(im, {})
  assert.deepEqual(px(im), [245, 235, 225, 200], 'invert complements RGB and keeps alpha')
}

// Threshold at 128: luma >= level -> white, else black.
{
  const white = img(255, 255, 255)
  ADJUSTMENTS['threshold'].apply(white, { level: 128 })
  assert.deepEqual(px(white), [255, 255, 255, 255], 'threshold keeps bright pixels white')
  const black = img(0, 0, 0)
  ADJUSTMENTS['threshold'].apply(black, { level: 128 })
  assert.deepEqual(px(black), [0, 0, 0, 255], 'threshold drops dark pixels to black')
}

// Posterize at 2 levels: a 2-step lut snaps below-half to 0 and above-half to 255.
{
  const low = img(100, 100, 100)
  ADJUSTMENTS['posterize'].apply(low, { levels: 2 })
  assert.strictEqual(px(low)[0], 0, 'posterize(2) snaps the low half to 0')
  const high = img(200, 200, 200)
  ADJUSTMENTS['posterize'].apply(high, { levels: 2 })
  assert.strictEqual(px(high)[0], 255, 'posterize(2) snaps the high half to 255')
}

// Every registry entry is well-formed: a type, label, controls schema and an
// apply function, so the generic dialog can render and commit any of them.
{
  const types = Object.keys(ADJUSTMENTS)
  assert.ok(types.length >= 21, `registry has ${types.length} adjustment types`)
  for (const t of types) {
    const def = ADJUSTMENTS[t as keyof typeof ADJUSTMENTS]
    assert.strictEqual(def.type, t, `${t}: def.type matches its registry key`)
    assert.ok(def.label && def.label.length, `${t}: has a label`)
    assert.ok(Array.isArray(def.controls), `${t}: has a controls schema`)
    assert.strictEqual(typeof def.apply, 'function', `${t}: has an apply function`)
  }
}

console.log(`Adjustments: invert/threshold/posterize math verified; all ${Object.keys(ADJUSTMENTS).length} registry entries are well-formed.`)
