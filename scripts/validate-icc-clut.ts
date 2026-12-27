// Headless validation of the ICC 'mft2' CLUT: spec-compliant tag parse and
// trilinear forward sampling. The layout matches Little-CMS Type_LUT16_Read
// (sig + reserved + inCh/outCh/CLUTpoints/pad + 3x3 matrix + Input/OutputEntries
// + input curves + CLUT + output curves) and was verified against real profiles
// (lcms test1, GRACoL2006, USWebCoatedSWOP, Windows RSWOP — every A2B0 tag's
// byte total closes on its declared size exactly). Builds synthetic profiles
// carrying a known identity CLUT (output == input at every grid corner) so
// sampling is exactly predictable and ordering/interpolation bugs are caught.
import assert from 'node:assert/strict'
import { iccProfileClutFromBytes, iccProfileClutsByIntent, clutSample, clutInverseSample, proofRgbIcc, type Mat3 } from '../src/editor/engine/color-proof'

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const aligned = (v: number) => (v + 3) & ~3

const buildMft2 = (opts: { inCh: number; outCh: number; pts: number; inE: number; outE: number; samples: number[][]; matrix?: number[] }): Uint8Array => {
  const inCurves = opts.inCh * opts.inE * 2
  const clutBytes = opts.outCh * Math.pow(opts.pts, opts.inCh) * 2
  const outCurves = opts.outCh * opts.outE * 2
  const d = new Uint8Array(52 + inCurves + clutBytes + outCurves)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft2')
  d[8] = opts.inCh; d[9] = opts.outCh; d[10] = opts.pts; d[11] = 0
  const m = opts.matrix ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, Math.round(m[i] * 65536), false)
  dv.setUint16(48, opts.inE, false)
  dv.setUint16(50, opts.outE, false)
  const ramp = (j: number, n: number) => (n > 1 ? Math.round((j / (n - 1)) * 65535) : 0)
  let pos = 52
  for (let ch = 0; ch < opts.inCh; ch++) for (let j = 0; j < opts.inE; j++) dv.setUint16(pos + (ch * opts.inE + j) * 2, ramp(j, opts.inE), false)
  pos += inCurves
  for (let i = 0; i < opts.samples.length; i++) for (let c = 0; c < opts.outCh; c++) dv.setUint16(pos + (i * opts.outCh + c) * 2, Math.round(opts.samples[i][c] * 65535), false)
  pos += clutBytes
  for (let ch = 0; ch < opts.outCh; ch++) for (let j = 0; j < opts.outE; j++) dv.setUint16(pos + (ch * opts.outE + j) * 2, ramp(j, opts.outE), false)
  return d
}

const buildProfileNamed = (name: string, tagData: Uint8Array): Uint8Array => {
  const tagOff = aligned(128 + 4 + 12)
  const out = new Uint8Array(tagOff + tagData.length)
  ascii(out, 16, 'RGB '); ascii(out, 36, 'acsp')
  u32(out, 128, 1)
  ascii(out, 132, name); u32(out, 136, tagOff); u32(out, 140, tagData.length)
  out.set(tagData, tagOff)
  return out
}
const buildProfile = (tagData: Uint8Array): Uint8Array => buildProfileNamed('mft2', tagData)
const buildProfileTags = (tags: [string, Uint8Array][]): Uint8Array => {
  const header = aligned(128 + 4 + 12 * tags.length)
  let pos = header
  const entries = tags.map(([, data]) => { const off = pos; pos += aligned(data.length); return off })
  const out = new Uint8Array(pos)
  ascii(out, 16, 'RGB '); ascii(out, 36, 'acsp')
  const dv = new DataView(out.buffer)
  dv.setUint32(128, tags.length, false)
  tags.forEach(([name], i) => { ascii(out, 132 + i * 12, name); dv.setUint32(136 + i * 12, entries[i], false); dv.setUint32(140 + i * 12, tags[i][1].length, false) })
  tags.forEach(([, data], i) => out.set(data, entries[i]))
  return out
}

const corners2 = Array.from({ length: 8 }, (_, i) => [Math.floor(i / 4), Math.floor(i / 2) % 2, i % 2])
const mft2 = buildMft2({ inCh: 3, outCh: 3, pts: 2, inE: 2, outE: 2, samples: corners2 })

const clut = iccProfileClutFromBytes(buildProfile(mft2))
assert.notEqual(clut, null, 'synthetic mft2 CLUT parses')
assert.equal(clut!.inCh, 3, 'inCh')
assert.equal(clut!.outCh, 3, 'outCh')
assert.deepEqual(clut!.grid, [2, 2, 2], 'grid')
assert.ok(clut!.matrix!.every((v, i) => Math.abs(v - [1, 0, 0, 0, 1, 0, 0, 0, 1][i]) < 1e-6), 'identity matrix parsed')

const named = iccProfileClutFromBytes(buildProfileNamed('A2B0', mft2))
assert.notEqual(named, null, 'A2B0-named mft2 tag parses (real-world tag naming)')
assert.deepEqual(named!.grid, [2, 2, 2], 'A2B0-named grid')
const namedSample = clutSample(named!, [0.3, 0.6, 0.9])
assert.ok(namedSample.every((v, i) => Math.abs(v - [0.3, 0.6, 0.9][i]) < 1e-3), 'A2B0-named sample blends correctly')

{
  const prof = buildProfileNamed('A2B1', mft2)
  const view = new DataView(prof.buffer, prof.byteOffset, prof.byteLength)
  const tagCount = view.getUint32(128, false)
  let found: { off: number; size: number } | null = null
  for (let i = 0; i < tagCount; i++) {
    const p = 132 + i * 12
    if (String.fromCharCode(prof[p], prof[p + 1], prof[p + 2], prof[p + 3]) === 'A2B1') {
      found = { off: view.getUint32(p + 4, false), size: view.getUint32(p + 8, false) }
    }
  }
  assert.notEqual(found, null, 'tag table carries the A2B1 entry')
  const { off, size } = found!
  assert.equal(String.fromCharCode(prof[off], prof[off + 1], prof[off + 2], prof[off + 3]), 'mft2', 'data signature at offset')
  assert.equal(prof[off + 8], 3, 'inCh at off+8')
  assert.equal(prof[off + 9], 3, 'outCh at off+9')
  assert.equal(prof[off + 10], 2, 'CLUTpoints at off+10')
  assert.equal(view.getInt32(off + 12, false) / 65536, 1, 'matrix[0] = 1.0 at off+12')
  assert.equal(view.getUint16(off + 48, false), 2, 'InputEntries at off+48')
  assert.equal(view.getUint16(off + 50, false), 2, 'OutputEntries at off+50')
  assert.equal(size, mft2.length, 'tag size matches data length')
  const parsed = iccProfileClutFromBytes(prof)!
  const rawAt = (pt: number, ch: number) => view.getUint16(off + 52 + 3 * 2 * 2 + (pt * 3 + ch) * 2, false) / 65535
  assert.ok(Math.abs(parsed.data[0 * 3 + 0] - rawAt(0, 0)) < 1e-9, 'sample (0,0) matches raw')
  assert.ok(Math.abs(parsed.data[7 * 3 + 2] - rawAt(7, 2)) < 1e-9, 'sample (7,2) matches raw')
  let min = Infinity, max = -Infinity
  for (let s = 0; s < 8 * 3; s++) { const v = rawAt(Math.floor(s / 3), s % 3); if (v < min) min = v; if (v > max) max = v }
  assert.ok(Math.abs(parsed.bounds[0] - min) < 1e-9 && Math.abs(parsed.bounds[1] - max) < 1e-9, 'bounds match raw min/max')
}

{
  const samples = Array.from({ length: 27 }, (_, i) => [Math.floor(i / 9) / 2, Math.floor(i / 3) % 3 / 2, i % 3 / 2])
  const c3 = iccProfileClutFromBytes(buildProfile(buildMft2({ inCh: 3, outCh: 3, pts: 3, inE: 2, outE: 2, samples })))
  assert.notEqual(c3, null, '3x3x3 grid parses')
  assert.deepEqual(c3!.grid, [3, 3, 3], '3-grid recorded')
  const near3 = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, `sample ${a} ~ ${b}`))
  near3(clutSample(c3!, [0, 0, 0]), [0, 0, 0])
  near3(clutSample(c3!, [1, 1, 1]), [1, 1, 1])
  near3(clutSample(c3!, [0.25, 0.5, 0.75]), [0.25, 0.5, 0.75])
  const inv3 = clutInverseSample(c3!, [0.3, 0.6, 0.9])
  near3(clutSample(c3!, inv3), [0.3, 0.6, 0.9])
}

{
  const cm = iccProfileClutFromBytes(buildProfile(buildMft2({ inCh: 3, outCh: 3, pts: 2, inE: 2, outE: 2, samples: corners2, matrix: [2, 0, 0, 0, 1, 0, 0, 0, 1] })))
  assert.notEqual(cm, null, 'matrix CLUT parses')
  assert.ok(Math.abs(cm!.matrix![0] - 2) < 1e-6, 'matrix[0] = 2')
  const s = clutSample(cm!, [0.25, 0.7, 0.1])
  assert.ok(Math.abs(s[0] - 0.5) < 1e-3 && Math.abs(s[1] - 0.7) < 1e-3, 'matrix applied before CLUT')
}

{
  const truncated = mft2.slice(0, mft2.length - 4) // declared size no longer closes
  const pts1 = (() => { const d = buildMft2({ inCh: 3, outCh: 3, pts: 2, inE: 2, outE: 2, samples: corners2 }); d[10] = 1; return d })()
  const mixed = iccProfileClutFromBytes(buildProfileTags([['A2B0', truncated], ['A2B1', pts1], ['A2B2', mft2]]))
  assert.notEqual(mixed, null, 'malformed tags skipped, valid tag parsed')
  assert.deepEqual(mixed!.grid, [2, 2, 2], 'valid tag found after malformed ones')
  assert.equal(iccProfileClutFromBytes(buildProfileTags([['A2B0', truncated], ['A2B1', pts1]])), null, 'all-malformed profile returns null')
}

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, `sample ${a} ~ ${b}`))
near(clutSample(clut!, [0, 0, 0]), [0, 0, 0])
near(clutSample(clut!, [1, 0, 0]), [1, 0, 0])
near(clutSample(clut!, [0, 1, 1]), [0, 1, 1])
near(clutSample(clut!, [0.25, 0.5, 0.75]), [0.25, 0.5, 0.75])
near(clutSample(clut!, [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5])

const blend = clutSample(clut!, [0.3, 0.6, 0.9])
assert.ok(blend.some((v, i) => Math.abs(v - [0, 1][i % 2]) > 1e-3), 'interpolated values are not corner-snapped')

const target: [number, number, number] = [0.3, 0.6, 0.9]
const inv = clutInverseSample(clut!, target)
near(inv, target)
const roundTrip = clutSample(clut!, inv)
near(roundTrip, target)
const invBlack = clutInverseSample(clut!, [0, 0, 0])
near(invBlack, [0, 0, 0])

const D50: Mat3 = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733]
const withClut = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, null, 'relative', clut!)
const noClut = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, null, 'relative', null)
assert.ok(withClut.rgb.some((v, i) => Math.abs(v - noClut.rgb[i]) > 1e-4), 'CLUT destination changes the proof result')
assert.ok(withClut.rgb.every(v => v >= 0 && v <= 1), 'CLUT proof result stays in range')


// ---- iccProfileClutsByIntent: intent-keyed slots in one tag-table pass ----
{
  const byIntent = iccProfileClutsByIntent(buildProfileTags([
    ['A2B0', mft2], ['A2B1', mft2], ['A2B2', mft2],
  ]))
  assert.notEqual(byIntent.relative, null, 'A2B0 fills relative')
  assert.notEqual(byIntent.perceptual, null, 'A2B1 fills perceptual')
  assert.notEqual(byIntent.saturation, null, 'A2B2 fills saturation')
  assert.deepEqual(byIntent.relative!.grid, [2, 2, 2], 'relative grid')

  // first tag per slot wins: a second A2B0 with a different grid is ignored
  const pts3 = buildMft2({ inCh: 3, outCh: 3, pts: 3, inE: 2, outE: 2, samples: Array.from({ length: 27 }, (_, i) => [((i / 9) | 0) / 2, (((i / 3) | 0) % 3) / 2, (i % 3) / 2]) })
  const dup = iccProfileClutsByIntent(buildProfileTags([['A2B0', mft2], ['A2B0', pts3]]))
  assert.deepEqual(dup.relative!.grid, [2, 2, 2], 'the first A2B0 wins')

  // aToB fallback: an unnamed mft2 tag fills relative only
  const fallback = iccProfileClutsByIntent(buildProfileTags([['mft2', mft2]]))
  assert.notEqual(fallback.relative, null, 'an unnamed mft2 fills relative')
  assert.equal(fallback.perceptual, null, 'perceptual stays null')
  assert.equal(fallback.saturation, null, 'saturation stays null')

  // bToA: B2A0/B2A1/B2A2 keyed by tag-table name
  const b2a = iccProfileClutsByIntent(buildProfileTags([['B2A0', mft2], ['B2A1', mft2], ['B2A2', mft2]]), 'bToA')
  assert.notEqual(b2a.relative, null, 'B2A0 fills relative')
  assert.notEqual(b2a.perceptual, null, 'B2A1 fills perceptual')
  assert.notEqual(b2a.saturation, null, 'B2A2 fills saturation')

  // guards: short buffer, truncated tag data, undersized entry, truncated table
  assert.deepEqual(iccProfileClutsByIntent(new Uint8Array(100)), { relative: null, perceptual: null, saturation: null }, 'a short buffer yields nothing')
  const cut = iccProfileClutsByIntent(buildProfileTags([['A2B0', mft2], ['A2B1', mft2], ['A2B2', mft2]]).slice(0, 420))
  assert.notEqual(cut.relative, null, 'tag data inside the buffer still parses')
  assert.notEqual(cut.perceptual, null, 'second intact tag still parses')
  assert.equal(cut.saturation, null, 'truncated tag data is skipped')
  assert.equal(iccProfileClutsByIntent(buildProfileTags([['A2B0', new Uint8Array(10)]]))?.relative, null, 'an entry smaller than 48 bytes is skipped')
  assert.equal(iccProfileClutsByIntent(new Uint8Array(140)).relative, null, 'a tag table truncated before its first entry breaks out')
}
console.log('ICC CLUT: spec mft2 parse (2^3 + 3^3 grids, matrix, malformed-skip, A2B0 real-world tag naming), byte-offset cross-check, trilinear forward/inverse sampling, proofRgbIcc wiring and intent-keyed CLUT slots passed')