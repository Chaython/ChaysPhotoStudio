// Headless validation of the LUT parsers in src/editor/plugins/gimp-lut.ts
// (parseCubeFile, parse3dlFile, createIdentityLut). Pure text/buffer parsing
// into Lut3D {size, title?, domainMin, domainMax, data:RGBA}. The image-ops
// LUT helpers are covered by validate-lut-formats.ts / validate-lut-core.ts.
import assert from 'node:assert/strict'
import { parseCubeFile, parse3dlFile, parseIccProfile, parseLookFile, createIdentityLut, createLutFromAdjustments, exportLutToCube, exportLutTo3dl, loadLut, CREATIVE_LUTS } from '../src/editor/plugins/gimp-lut'




// parseCubeFile reads TITLE / LUT_3D_SIZE / DOMAIN_MIN / DOMAIN_MAX and the RGB
// data lines, expanding each to RGBA with alpha 1.
{
  const cube = 'TITLE "Test"\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n1 1 0\n1 0 1\n0 1 1\n1 1 1\n'
  const lut = parseCubeFile(cube) as import('../src/editor/plugins/gimp-lut').Lut3D
  assert.strictEqual(lut.size, 2, 'cube size')
  assert.strictEqual(lut.title, 'Test', 'cube title (quotes stripped)')
  assert.deepStrictEqual(lut.domainMin, [0, 0, 0], 'domain min')
  assert.deepStrictEqual(lut.domainMax, [1, 1, 1], 'domain max')
  assert.strictEqual(lut.data.length, 2 * 2 * 2 * 4, 'RGBA length for size 2')
  assert.strictEqual(lut.data[3], 1.0, 'alpha is 1')
}

// parse3dlFile reads a leading size line then RGB data lines.
{
  const dl = '2\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n1 1 0\n1 0 1\n0 1 1\n1 1 1\n'
  const lut = parse3dlFile(dl)
  assert.strictEqual(lut.size, 2, '3dl size')
  assert.strictEqual(lut.data.length, 2 * 2 * 2 * 4, '3dl RGBA length')
  assert.deepStrictEqual(lut.domainMax, [1, 1, 1], '3dl default domain max')
}

// createIdentityLut maps each grid point to its normalized coordinate.
{
  const lut = createIdentityLut(2)
  assert.strictEqual(lut.size, 2, 'identity size')
  assert.strictEqual(lut.title, 'Identity', 'identity title')
  // r=1, g=0, b=0 at size 2 -> (1/(2-1), 0, 0) = (1, 0, 0).
  const idx = (1 * 2 * 2 + 0 * 2 + 0) * 4
  assert.strictEqual(lut.data[idx], 1, 'identity r component')
  assert.strictEqual(lut.data[idx + 1], 0, 'identity g component')
  assert.strictEqual(lut.data[idx + 2], 0, 'identity b component')
  assert.strictEqual(lut.data[idx + 3], 1.0, 'identity alpha')
}

// exportLutToCube / exportLutTo3dl serialize a Lut3D back to text and
// round-trip through the matching parser (identity LUT at size 2).
{
  const id = createIdentityLut(2)
  const cube = exportLutToCube(id)
  assert.ok(cube.startsWith('TITLE "Identity"'), 'cube keeps the title')
  assert.ok(cube.includes('LUT_3D_SIZE 2'), 'cube keeps the size')
  const back = parseCubeFile(cube) as import('../src/editor/plugins/gimp-lut').Lut3D
  assert.strictEqual(back.size, 2, 'cube round-trip size')
  assert.ok(Array.from(back.data).every((v, i) => Math.abs(v - id.data[i]) < 1e-6), 'cube round-trip data')
}
{
  const id = createIdentityLut(2)
  const dl = exportLutTo3dl(id)
  assert.strictEqual(dl.split('\n')[0], '2', '3dl leads with the size')
  const back = parse3dlFile(dl)
  assert.strictEqual(back.size, 2, '3dl round-trip size')
  assert.ok(Array.from(back.data).every((v, i) => Math.abs(v - id.data[i]) < 1e-6), '3dl round-trip data')
}
// exportLutToCube falls back to 'Untitled LUT' when the title is empty,
// and emits DOMAIN_MIN/DOMAIN_MAX only when a domain is present.
{
  const id = createIdentityLut(2) as import('../src/editor/plugins/gimp-lut').Lut3D
  const noTitle = exportLutToCube({ ...id, title: '' })
  assert.ok(noTitle.startsWith('TITLE "Untitled LUT"'), 'an empty title falls back to Untitled LUT')
  const dom = exportLutToCube({ ...id, domainMin: [0, 0.2, 0.4], domainMax: [0.8, 0.9, 1] })
  assert.ok(dom.includes('DOMAIN_MIN 0 0.2 0.4'), 'a domain min is emitted')
  assert.ok(dom.includes('DOMAIN_MAX 0.8 0.9 1'), 'a domain max is emitted')
  const plain = exportLutToCube(id)
  assert.ok(plain.includes('DOMAIN_MIN 0 0 0') && plain.includes('DOMAIN_MAX 1 1 1'), 'the identity LUT emits its own unit domain')
}

// createLutFromAdjustments currently seeds an identity grid (adjustments are a
// no-op in this simplified builder), so it matches createIdentityLut data.
{
  const lut = createLutFromAdjustments(2, {})
  assert.strictEqual(lut.title, 'Generated LUT', 'generated title')
  assert.strictEqual(lut.size, 2, 'generated size')
  const id = createIdentityLut(2)
  assert.ok(Array.from(lut.data).every((v, i) => v === id.data[i]), 'adjustment LUT matches identity data')
}

// parseIccProfile is explicitly unimplemented and throws, documenting the gap.
assert.throws(() => parseIccProfile(new ArrayBuffer(8)), /not fully implemented/, 'parseIccProfile throws')

// parseLookFile: header u32 size + RGB float triples -> RGBA (alpha 1). Fixed:
// it used to build the RGBA buffer then return an EMPTY one.
{
  const triples = [[0.25, 0.5, 0.75], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0.5], [0.1, 0.2, 0.3], [0.9, 0.8, 0.7], [0.5, 0.25, 0.75]]
  const buf = new ArrayBuffer(4 + triples.length * 3 * 4)
  const view = new DataView(buf)
  view.setUint32(0, 2, false)
  triples.forEach((t, i) => t.forEach((v, j) => view.setFloat32(4 + (i * 3 + j) * 4, v, true)))
  const lut = parseLookFile(buf)
  assert.strictEqual(lut.size, 2, 'look size from cube root')
  assert.strictEqual(lut.data.length, 32, 'look RGBA length')
  assert.strictEqual(lut.data[0], 0.25, 'look first red')
  assert.strictEqual(lut.data[1], 0.5, 'look first green')
  assert.strictEqual(lut.data[2], 0.75, 'look first blue')
  assert.strictEqual(lut.data[3], 1, 'look alpha forced to 1')
  assert.strictEqual(lut.data[28], 0.5, 'look last red')
  assert.throws(() => parseLookFile(new ArrayBuffer(2)), /Truncated \.look file/, 'tiny .look buffer throws')
}

// loadLut reads a .cube file through a File headlessly.
{
  const text = ['# comment', 'TITLE "My LUT"', 'LUT_3D_SIZE 2', '0 0 0', '1 0 0', '0 1 0', '1 1 1'].join('\n')
  const loaded = await loadLut(new File([text], 'x.cube')) as { size: number; title: string; data: Float32Array }
  assert.strictEqual(loaded.size, 2, 'the cube size is read')
  assert.strictEqual(loaded.title, 'My LUT', 'the title is read')
  assert.strictEqual(loaded.data.length, 32, 'the RGBA grid is expanded')
  assert.strictEqual(loaded.data[15], 1, 'the last entry alpha')
}

// Every creative LUT builds a finite 33-cube RGBA grid.
{
  const keys = Object.keys(CREATIVE_LUTS)
  assert.ok(keys.length >= 8, 'the creative catalog is populated')
  for (const key of keys) {
    const lut = CREATIVE_LUTS[key]() as { size: number; data: Float32Array }
    assert.strictEqual(lut.size, 33, key + ' grid size')
    assert.strictEqual(lut.data.length, 33 * 33 * 33 * 4, key + ' grid length')
    assert.ok(lut.data.every(value => Number.isFinite(value)), key + ' values are finite')
  }
}

console.log('gimp-lut: parseCubeFile/parse3dlFile RGB->RGBA parsing, createIdentityLut normalized grid, createLutFromAdjustments identity seed, exportLutToCube/3dl round-trips, parseIccProfile not-implemented throw, loadLut File reads and the creative LUT catalog verified.')


