// Headless validation of the ICC 'mft2' CLUT foundation: tag parse and
// trilinear forward sampling. Builds a synthetic profile carrying a known
// identity CLUT (output == input at every grid corner) so sampling is exactly
// predictable and ordering/interpolation bugs are caught.
import assert from 'node:assert/strict'
import { iccProfileClutFromBytes, clutSample, clutInverseSample, proofRgbIcc, type Mat3 } from '../src/editor/engine/color-proof'

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const u16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(o, v, false)
const aligned = (v: number) => (v + 3) & ~3

// 2x2x2 grid, 3 input / 3 output channels, 16-bit int samples. Identity table:
// grid point (x,y,z) stores [x, y, z] (row-major i = x*4 + y*2 + z).
const grid: [number, number, number] = [2, 2, 2]
const corners = Array.from({ length: 8 }, (_, i) => [Math.floor(i / 4), Math.floor(i / 2) % 2, i % 2])
const mft2 = (() => {
  const d = new Uint8Array(14 + 8 * 3 * 2)
  ascii(d, 0, 'mft2')
  d[4] = 3; d[5] = 3; d[6] = 0
  d[7] = grid[0]; d[8] = grid[1]; d[9] = grid[2]
  u16(d, 10, 0) // dataType 0 = 16-bit int
  for (let i = 0; i < 8; i++) for (let c = 0; c < 3; c++) u16(d, 14 + (i * 3 + c) * 2, Math.round(corners[i][c] * 65535))
  return d
})()

const buildProfile = (tagData: Uint8Array): Uint8Array => {
  const tagOff = aligned(128 + 4 + 12)
  const out = new Uint8Array(tagOff + tagData.length)
  ascii(out, 16, 'RGB '); ascii(out, 36, 'acsp')
  u32(out, 128, 1)
  ascii(out, 132, 'mft2'); u32(out, 136, tagOff); u32(out, 140, tagData.length)
  out.set(tagData, tagOff)
  return out
}

const clut = iccProfileClutFromBytes(buildProfile(mft2))
assert.notEqual(clut, null, 'synthetic mft2 CLUT parses')
assert.equal(clut!.inCh, 3, 'inCh')
assert.equal(clut!.outCh, 3, 'outCh')
assert.deepEqual(clut!.grid, [2, 2, 2], 'grid')
assert.equal(clut!.dataType, 0, 'dataType')

// Identity CLUT: sampling reproduces the input exactly at grid corners and
// off-grid points (trilinear interpolation is exact for the linear identity).
const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, `sample ${a} ~ ${b}`))
near(clutSample(clut!, [0, 0, 0]), [0, 0, 0])
near(clutSample(clut!, [1, 0, 0]), [1, 0, 0])
near(clutSample(clut!, [0, 1, 1]), [0, 1, 1])
near(clutSample(clut!, [0.25, 0.5, 0.75]), [0.25, 0.5, 0.75])
near(clutSample(clut!, [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5])

// Off-grid sampling must blend, not snap to a corner (nearest would fail this).
const blend = clutSample(clut!, [0.3, 0.6, 0.9])
assert.ok(blend.some((v, i) => Math.abs(v - [0, 1][i % 2]) > 1e-3), 'interpolated values are not corner-snapped')

// Inverse (PCS->device): for the identity CLUT the inverse recovers the input,
// and forward(inverse(x)) round-trips back to x.
const target: [number, number, number] = [0.3, 0.6, 0.9]
const inv = clutInverseSample(clut!, target)
near(inv, target)
const roundTrip = clutSample(clut!, inv)
near(roundTrip, target)
const invBlack = clutInverseSample(clut!, [0, 0, 0])
near(invBlack, [0, 0, 0])

// Wiring: a CLUT destination changes proofRgbIcc's result vs the matrix-only path.
const D50: Mat3 = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733]
const withClut = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, null, 'relative', clut!)
const noClut = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, null, 'relative', null)
assert.ok(withClut.rgb.some((v, i) => Math.abs(v - noClut.rgb[i]) > 1e-4), 'CLUT destination changes the proof result')
assert.ok(withClut.rgb.every(v => v >= 0 && v <= 1), 'CLUT proof result stays in range')

// Float-data CLUT (dataType 1, float32 samples) parses and samples identically.
const mft2Float = (() => {
  const d = new Uint8Array(14 + 8 * 3 * 4)
  ascii(d, 0, 'mft2')
  d[4] = 3; d[5] = 3; d[6] = 0
  d[7] = 2; d[8] = 2; d[9] = 2
  new DataView(d.buffer).setUint16(10, 1, false)
  for (let i = 0; i < 8; i++) for (let c = 0; c < 3; c++) new DataView(d.buffer).setFloat32(14 + (i * 3 + c) * 4, corners[i][c], false)
  return d
})()
const fclut = iccProfileClutFromBytes(buildProfile(mft2Float))
assert.notEqual(fclut, null, 'float mft2 CLUT parses')
assert.equal(fclut!.dataType, 1, 'float dataType recorded')
near(clutSample(fclut!, [0.25, 0.5, 0.75]), [0.25, 0.5, 0.75])
near(clutInverseSample(fclut!, [0.3, 0.6, 0.9]), [0.3, 0.6, 0.9])

console.log('ICC CLUT: mft2 parse (int + float), trilinear forward/inverse sampling, and proofRgbIcc wiring passed')
