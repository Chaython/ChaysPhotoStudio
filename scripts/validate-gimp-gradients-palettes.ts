// Headless validation of the gradient/palette asset parsers and exporters in
// src/editor/plugins/gimp-patterns.ts (referenced by the batch pipeline):
// format detection, GIMP .ggr/.gpl round trips, Adobe .aco/.ase parsing and
// the CSS gradient string.
import assert from 'node:assert/strict'
import {
  detectGradientFormat, parseGradient, exportGradientAsGgr, gradientToCss,
  detectPaletteFormat, parsePalette, exportPaletteAsGpl, exportPaletteAsAco,
  type GradientPreset, type PalettePreset,
} from '../src/editor/plugins/gimp-patterns'

const enc = new TextEncoder()

// ---- gradient format detection ----
assert.equal(detectGradientFormat(enc.encode('GIMP Gradient Fade\n').buffer as ArrayBuffer), 'gimp', 'a GIMP Gradient header is gimp')
assert.equal(detectGradientFormat(new ArrayBuffer(8)), 'unknown', 'an empty buffer is unknown')

// ---- gradient parse + unsupported rejection ----
await assert.rejects(parseGradient(new ArrayBuffer(8), 'x.grd'), /Unsupported gradient format/, 'a non-GIMP gradient rejects')

// ---- .ggr export + round trip ----
{
  const preset: GradientPreset = {
    name: 'Fade',
    stops: [
      { pos: 0, r: 1, g: 0, b: 0, a: 1 },
      { pos: 0.5, r: 128 / 255, g: 64 / 255, b: 32 / 255, a: 0.75 },
      { pos: 1, r: 0, g: 0, b: 1, a: 1 },
    ],
    source: 'custom',
  }
  const text = exportGradientAsGgr(preset)
  assert.ok(text.startsWith('GIMP Gradient Fade\n'), 'export header carries the name')
  assert.ok(text.includes('Segments: 2'), 'segment count is stops minus one')
  const back = await parseGradient(enc.encode(text).buffer as ArrayBuffer, 'fade.ggr')
  assert.equal(back.name, 'Fade', 'round-trip keeps the name')
  assert.equal(back.source, 'gimp', 'a reimported gradient is sourced gimp')
  assert.equal(back.stops.length, 5, 'each segment yields left, interpolated middle and right, deduplicated')
  const near = (a: number, b: number, eps = 1e-5) => Math.abs(a - b) < eps
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  assert.ok(near(back.stops[0].pos, 0) && near(back.stops[0].r, 1) && near(back.stops[0].g, 0) && near(back.stops[0].b, 0) && near(back.stops[0].a, 1), 'first stop round-trips exactly')
  assert.ok(near(back.stops[2].pos, 0.5) && near(back.stops[2].r, preset.stops[1].r) && near(back.stops[2].a, 0.75), 'the boundary stop keeps the middle color and alpha')
  assert.ok(near(back.stops[4].pos, 1) && near(back.stops[4].b, 1), 'last stop round-trips exactly')
  assert.ok(near(back.stops[1].r, lerp(preset.stops[0].r, preset.stops[1].r, 0.5)) && near(back.stops[1].g, lerp(preset.stops[0].g, preset.stops[1].g, 0.5)) && near(back.stops[1].b, lerp(preset.stops[0].b, preset.stops[1].b, 0.5)), 'interpolated middle stop')
  assert.ok(near(back.stops[3].r, lerp(preset.stops[1].r, preset.stops[2].r, 0.5)) && near(back.stops[3].b, lerp(preset.stops[1].b, preset.stops[2].b, 0.5)), 'second interpolated middle stop')
}

// ---- CSS gradient string ----
assert.equal(
  gradientToCss({ name: 'x', source: 'custom', stops: [{ pos: 0, r: 1, g: 0, b: 0, a: 1 }, { pos: 1, r: 0, g: 0, b: 1, a: 0.5 }] }),
  'linear-gradient(to right, rgba(255,0,0,1.000) 0.0%, rgba(0,0,255,0.500) 100.0%)',
  'stops become rgba percent stops',
)

// ---- palette format detection ----
assert.equal(detectPaletteFormat(enc.encode('GIMP Palette\nName: t\n').buffer as ArrayBuffer), 'gimp', 'a GIMP Palette header is gimp')
{
  const v1 = new ArrayBuffer(4)
  new DataView(v1).setUint16(0, 1, false)
  assert.equal(detectPaletteFormat(v1), 'photoshop-aco', 'version 1 is an ACO palette')
}
{
  const ase = new ArrayBuffer(8)
  const av = new DataView(ase)
  const bytes = new Uint8Array(ase)
  bytes.set(enc.encode('ASEF'), 0)
  av.setUint16(4, 1, false)
  assert.equal(detectPaletteFormat(ase), 'photoshop-ase', 'an ASEF signature is an ASE palette')
}
assert.equal(detectPaletteFormat(enc.encode('{"name":"t","colors":[]}').buffer as ArrayBuffer), 'json', 'a small JSON palette is json')
assert.equal(detectPaletteFormat(new ArrayBuffer(2)), 'unknown', 'a two-byte buffer is unknown')
assert.equal(detectPaletteFormat(enc.encode('not json at all!!').buffer as ArrayBuffer), 'unknown', 'garbage is unknown')

// ---- .gpl export + round trip ----
{
  const palette: PalettePreset = {
    name: 'Test',
    colors: [{ name: 'Red', hex: '#ff0000' }, { name: 'Blue', hex: '#0000ff' }],
    columns: 4,
    source: 'custom',
  }
  const gpl = exportPaletteAsGpl(palette)
  assert.ok(gpl.startsWith('GIMP Palette\nName: Test\nColumns: 4\n#\n255 0 0 Red\n0 0 255 Blue\n'), 'gpl text layout')
  const back = await parsePalette(enc.encode(gpl).buffer as ArrayBuffer, 'test.gpl')
  assert.equal(back.name, 'Test', 'gpl round-trip keeps the name')
  assert.equal(back.columns, 4, 'gpl round-trip keeps columns')
  assert.equal(back.source, 'gimp', 'a reimported palette is sourced gimp')
  assert.equal(back.colors.length, 2, 'both colors survive')
  assert.equal(back.colors[0].hex.toLowerCase(), '#ff0000', 'first color hex')
}

// ---- .aco export + round trip (65535/255 = 257 keeps it exact) ----
{
  const palette: PalettePreset = {
    name: 'aco',
    colors: [{ name: 'A', hex: '#ff0000' }, { name: 'B', hex: '#804020' }],
    columns: 16,
    source: 'custom',
  }
  const aco = exportPaletteAsAco(palette)
  const back = await parsePalette(aco, 'p.aco')
  assert.equal(back.source, 'aco', 'an ACO reimport is sourced aco')
  assert.equal(back.name, 'p', 'the file name minus extension seeds the palette name')
  assert.deepEqual(back.colors.map(c => c.hex.toLowerCase()), ['#ff0000', '#804020'], 'hex values round trip exactly')
}

// ---- .ase parsing (hand-built single RGB color block) ----
{
  const nameUtf16 = new Uint8Array([0x00, 0x52, 0x00, 0x65, 0x00, 0x64]) // 'Red' in UTF-16BE
  const blockLen = nameUtf16.length + 4 + 12 + 2
  const buf = new ArrayBuffer(48)
  const v = new DataView(buf)
  const u8 = new Uint8Array(buf)
  u8.set(enc.encode('ASEF'), 0)
  let off = 4
  v.setUint16(off, 1, false); off += 2
  v.setUint16(off, 0, false); off += 2
  v.setUint32(off, 1, false); off += 4
  v.setUint16(off, 0x0001, false); off += 2
  v.setUint32(off, blockLen, false); off += 4
  v.setUint16(off, 3, false); off += 2
  u8.set(nameUtf16, off); off += nameUtf16.length
  u8.set(enc.encode('RGB '), off); off += 4
  v.setFloat32(off, 1, false); off += 4
  v.setFloat32(off, 0, false); off += 4
  v.setFloat32(off, 0, false); off += 4
  v.setUint16(off, 0, false); off += 2
  const back = await parsePalette(buf, 'swatches.ase')
  assert.equal(back.source, 'ase', 'an ASE reimport is sourced ase')
  assert.equal(back.name, 'swatches', 'the file name seeds the palette name')
  assert.equal(back.colors.length, 1, 'one color block parses')
  assert.equal(back.colors[0].name, 'Red', 'the UTF-16 name decodes')
  assert.equal(back.colors[0].hex.toLowerCase(), '#ff0000', 'float RGB maps to hex')
}

// ---- JSON palette parsing with fallbacks ----
{
  const json = JSON.stringify({ name: 'J', colors: [{ name: 'A', hex: '#123456' }], columns: 8 })
  const back = await parsePalette(enc.encode(json).buffer as ArrayBuffer, 'j.json')
  assert.equal(back.name, 'J', 'json name wins')
  assert.equal(back.columns, 8, 'json columns win')
  assert.equal(back.source, 'custom', 'json palettes are custom')
  const noName = await parsePalette(enc.encode(JSON.stringify({ colors: [] })).buffer as ArrayBuffer, 'fallback.json')
  assert.equal(noName.name, 'fallback', 'the file name seeds a missing json name')
  assert.equal(noName.columns, 16, 'columns default to 16')
}

// ---- unsupported palette rejection ----
await assert.rejects(parsePalette(new ArrayBuffer(8), 'x.pal'), /Unsupported palette format/, 'an unknown palette rejects')

console.log('gimp-gradients-palettes: format detection, ggr/gpl/aco round trips, ase and json parsing and the CSS gradient string verified.')