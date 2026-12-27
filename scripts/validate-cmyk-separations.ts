// Headless validation of cmykSeparationPlates in src/editor/tools/color-readout.ts —
// the print-separations primitive behind parity line 224 (Total ink / CMYK):
// splitting an RGBA buffer into four 8-bit C/M/Y/K plates. Pure buffer math.
import assert from 'node:assert/strict'
import { cmykSeparationPlates } from '../src/editor/tools/color-readout'

// white -> no ink on any plate
{
  const [c, m, y, k] = cmykSeparationPlates(new Uint8ClampedArray([255, 255, 255, 255]), 1)
  assert.deepStrictEqual([...c], [0, 0, 0, 0], 'white leaves the C plate empty')
  assert.deepStrictEqual([...m], [0, 0, 0, 0], 'white leaves the M plate empty')
  assert.deepStrictEqual([...y], [0, 0, 0, 0], 'white leaves the Y plate empty')
  assert.deepStrictEqual([...k], [0, 0, 0, 0], 'white leaves the K plate empty')
}

// black -> full K, no process ink
{
  const [, , , k] = cmykSeparationPlates(new Uint8ClampedArray([0, 0, 0, 255]), 1)
  assert.deepStrictEqual([...k], [255, 255, 255, 255], 'black fills the K plate')
}

// pure red -> full M and Y, no C or K
{
  const [c, m, y, k] = cmykSeparationPlates(new Uint8ClampedArray([255, 0, 0, 255]), 1)
  assert.deepStrictEqual([...c], [0, 0, 0, 0], 'red adds no cyan')
  assert.deepStrictEqual([...m], [255, 255, 255, 255], 'red fills magenta')
  assert.deepStrictEqual([...y], [255, 255, 255, 255], 'red fills yellow')
  assert.deepStrictEqual([...k], [0, 0, 0, 0], 'red adds no black')
}

// plates are pixels*4 and grayscale (every channel of a pixel is equal)
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])
  const plates = cmykSeparationPlates(rgba, 2)
  assert.strictEqual(plates.length, 4, 'four plates returned')
  for (const plate of plates) {
    assert.strictEqual(plate.length, 8, 'plate length is pixels*4')
    for (let p = 0; p < 2; p++) {
      const i = p * 4
      assert.strictEqual(plate[i], plate[i + 1], 'plate is grayscale (R=G)')
      assert.strictEqual(plate[i], plate[i + 2], 'plate is grayscale (R=B)')
      assert.strictEqual(plate[i], plate[i + 3], 'plate is grayscale (R=A)')
    }
  }
  // second pixel is pure green -> C and Y fill, M empty
  assert.strictEqual(plates[0][4], 255, 'green pixel: C plate fills')
  assert.strictEqual(plates[1][4], 0, 'green pixel: M plate empty')
  assert.strictEqual(plates[2][4], 255, 'green pixel: Y plate fills')
}

console.log('cmyk separations: white/black/red/green plate densities and grayscale plate layout verified.')
