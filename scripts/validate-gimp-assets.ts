// Headless validation of the GIMP asset parsers in
// src/editor/plugins/gimp-assets.ts: parseGimpPalette (.gpl text format) and
// stopsToGradientMapParams (gradient stops -> sorted hex stops).
import assert from 'node:assert/strict'
import { parseGimpPalette, stopsToGradientMapParams, parseGgrGradient, gradientCss, parseGimpPattern, parseVbrBrush, parseGbr, exportGgrGradient, exportGplPalette } from '../src/editor/plugins/gimp-assets'
import { exportPaletteAsGpl, exportPaletteAsAco } from '../src/editor/plugins/gimp-patterns'

const NL = String.fromCharCode(10)

// A valid .gpl palette: header, optional Name/Columns, then R G B name rows.
{
  const text = ['GIMP Palette', 'Name: My Palette', '#', '0 0 0 Black', '255 128 0 Orange'].join(NL)
  const p = parseGimpPalette(text)
  assert.strictEqual(p.name, 'My Palette', 'the Name line is used')
  assert.strictEqual(p.columns, 0, 'columns default to 0')
  assert.strictEqual(p.colors.length, 2, 'both color rows parse')
  assert.strictEqual(p.colors[0].hex, '#000000', 'black hex')
  assert.strictEqual(p.colors[0].name, 'Black', 'black name')
  assert.strictEqual(p.colors[1].hex, '#ff8000', 'orange hex')
}

// Columns are parsed when present.
{
  const p = parseGimpPalette(['GIMP Palette', 'Columns: 4', '10 20 30'].join(NL))
  assert.strictEqual(p.columns, 4, 'the Columns line is parsed')
  assert.strictEqual(p.colors[0].hex, '#0a141e', 'rgb 10,20,30 hex')
}

// The fallback name is used when no Name line is present.
{
  const p = parseGimpPalette(['GIMP Palette', '1 2 3'].join(NL), 'Fallback')
  assert.strictEqual(p.name, 'Fallback', 'the fallback name is used')
}

// Malformed input throws.
assert.throws(() => parseGimpPalette('not a palette'), /Not a GIMP/, 'a missing header throws')
assert.throws(() => parseGimpPalette(['GIMP Palette', 'abc'].join(NL)), /Malformed/, 'a malformed color row throws')
assert.throws(() => parseGimpPalette(['GIMP Palette', '256 0 0'].join(NL)), /must be/, 'an out-of-range channel throws')
assert.throws(() => parseGimpPalette(['GIMP Palette', '# only a comment'].join(NL)), /no colors/, 'a palette with no colors throws')
assert.throws(() => parseGimpPalette(['GIMP Palette', 'Columns: abc', '1 2 3'].join(NL)), /column count/, 'a non-numeric Columns throws')

// stopsToGradientMapParams sorts by position and converts 0..1 floats to hex.
{
  const out = stopsToGradientMapParams([
    { pos: 1, r: 1, g: 1, b: 1, a: 1 },
    { pos: 0, r: 0, g: 0, b: 0, a: 1 },
  ])
  assert.strictEqual(out.stops.length, 2, 'both stops are kept')
  assert.strictEqual(out.stops[0].pos, 0, 'stops are sorted by position')
  assert.strictEqual(out.stops[0].color, '#000000', 'black stop hex')
  assert.strictEqual(out.stops[1].color, '#ffffff', 'white stop hex')
}

// parseGgrGradient: a single linear segment with a midpoint interpolates the
// middle stop and keeps the endpoint stops.
{
  const g = parseGgrGradient(['GIMP Gradient', 'Segments: 1', '0 0.5 1 0 0 0 1 1 1 1 1 0 0'].join(NL))
  assert.strictEqual(g.stops.length, 3, 'left, interpolated middle, and right stops')
  assert.strictEqual(g.stops[0].pos, 0, 'first stop at 0')
  assert.ok(Math.abs(g.stops[1].pos - 0.5) < 1e-9, 'middle stop at 0.5')
  assert.ok(Math.abs(g.stops[1].r - 0.5) < 1e-9, 'middle red interpolates to 0.5')
  assert.strictEqual(g.stops[2].pos, 1, 'last stop at 1')
}

// A gradient with too few usable segments throws.
assert.throws(() => parseGgrGradient(['GIMP Gradient', 'Segments: 0'].join(NL)), /no usable segments/, 'no segments throws')

// gradientCss renders a CSS linear-gradient from the stops.
{
  const css = gradientCss([{ pos: 0, r: 0, g: 0, b: 0, a: 1 }, { pos: 1, r: 1, g: 1, b: 1, a: 1 }])
  assert.ok(css.startsWith('linear-gradient(to right,'), 'a right-facing linear gradient')
  assert.ok(css.includes('rgba(0,0,0,1.000) 0.0%'), 'the black stop renders')
  assert.ok(css.includes('rgba(255,255,255,1.000) 100.0%'), 'the white stop renders')
}

// exportPaletteAsGpl is the inverse of parseGimpPalette: a round trip recovers
// the name, columns, and per-color hex.
{
  const preset = { name: 'Test', columns: 2, source: 'custom' as const, colors: [{ name: 'Red', hex: '#ff0000' }, { name: 'Blue', hex: '#0000ff' }] }
  const gpl = exportPaletteAsGpl(preset)
  assert.ok(gpl.startsWith('GIMP Palette'), 'the .gpl header')
  assert.ok(gpl.includes('Name: Test'), 'the Name line')
  assert.ok(gpl.includes('255 0 0 Red'), 'the red row')
  assert.ok(gpl.includes('0 0 255 Blue'), 'the blue row')
  const back = parseGimpPalette(gpl)
  assert.strictEqual(back.name, 'Test', 'round-trip name')
  assert.strictEqual(back.columns, 2, 'round-trip columns')
  assert.strictEqual(back.colors[0].hex, '#ff0000', 'round-trip red hex')
  assert.strictEqual(back.colors[1].hex, '#0000ff', 'round-trip blue hex')
}

// exportPaletteAsAco writes version 1, the color count, then per-color 16-bit BE
// RGB with a zero color space and padding (10 bytes per color).
{
  const preset = { name: 'Test', columns: 1, source: 'aco' as const, colors: [{ name: 'Red', hex: '#ff0000' }, { name: 'Blue', hex: '#0000ff' }] }
  const buf = exportPaletteAsAco(preset)
  const view = new DataView(buf)
  assert.strictEqual(buf.byteLength, 24, '4-byte header + 2 * 10-byte colors')
  assert.strictEqual(view.getUint16(0, false), 1, 'version 1')
  assert.strictEqual(view.getUint16(2, false), 2, 'two colors')
  assert.strictEqual(view.getUint16(4, false), 0, 'first color space is RGB (0)')
  assert.strictEqual(view.getUint16(6, false), 65535, 'red 16-bit is max')
  assert.strictEqual(view.getUint16(8, false), 0, 'red green is 0')
  assert.strictEqual(view.getUint16(10, false), 0, 'red blue is 0')
  assert.strictEqual(view.getUint16(14, false), 0, 'second color space is RGB (0)')
  assert.strictEqual(view.getUint16(16, false), 0, 'blue red is 0')
  assert.strictEqual(view.getUint16(18, false), 0, 'blue green is 0')
  assert.strictEqual(view.getUint16(20, false), 65535, 'blue blue is max')
}

// parseGimpPattern / parseVbrBrush input-safety guards. The pixel/canvas render
// needs a DOM, so only the pre-render validation paths are headless-testable.
{
  const be = (u, off, val) => { u[off] = (val >>> 24) & 255; u[off + 1] = (val >>> 16) & 255; u[off + 2] = (val >>> 8) & 255; u[off + 3] = val & 255 }
  const le = (u, off, val) => { u[off] = val & 255; u[off + 1] = (val >>> 8) & 255; u[off + 2] = (val >>> 16) & 255; u[off + 3] = (val >>> 24) & 255 }
  const pat = (o: { headerSize?: number; version?: number; width?: number; height?: number; bpp?: number; magic?: string } = {}) => {
    const u = new Uint8Array(32)
    be(u, 0, o.headerSize ?? 25); be(u, 4, o.version ?? 1); be(u, 8, o.width ?? 2)
    be(u, 12, o.height ?? 2); be(u, 16, o.bpp ?? 4)
    const magic = o.magic ?? 'GPAT'
    for (let i = 0; i < 4; i++) u[20 + i] = magic.charCodeAt(i)
    return u.buffer
  }
  assert.throws(() => parseGimpPattern(new Uint8Array(10).buffer), /Truncated GIMP pattern/, 'a truncated .pat throws')
  assert.throws(() => parseGimpPattern(pat({ magic: 'XXXX' })), /Not a supported GIMP \.pat pattern/, 'a bad magic throws')
  assert.throws(() => parseGimpPattern(pat({ version: 2 })), /Not a supported GIMP \.pat pattern/, 'a wrong version throws')
  assert.throws(() => parseGimpPattern(pat({ width: 0 })), /dimensions exceed safety limits/, 'a zero width throws')
  assert.throws(() => parseGimpPattern(pat({ bpp: 5 })), /Unsupported GIMP pattern color depth/, 'an unsupported bpp throws')
  assert.throws(() => parseVbrBrush(new Uint8Array(10).buffer), /Truncated GIMP vector brush/, 'a truncated .vbr throws')
  const v = new Uint8Array(32); le(v, 0, 1)
  assert.throws(() => parseVbrBrush(v.buffer), /Unsupported GIMP \.vbr version 1/, 'a wrong .vbr version throws')
}

// exportGgrGradient is the .ggr serializer; parseGgrGradient reads it back.
{
  const stops = [{ pos: 0, r: 0, g: 0, b: 0, a: 1 }, { pos: 1, r: 1, g: 1, b: 1, a: 1 }]
  const ggr = exportGgrGradient(stops, 'MyGradient')
  assert.ok(ggr.startsWith('GIMP Gradient MyGradient'), 'the .ggr header carries the name')
  assert.ok(ggr.includes('Segments: 1'), 'two stops give one segment')
  const back = parseGgrGradient(ggr)
  assert.strictEqual(back.stops.length, 3, 'a single segment parses to left/middle/right stops')
  assert.strictEqual(back.stops[0].pos, 0, 'first stop at 0')
  assert.ok(Math.abs(back.stops[1].pos - 0.5) < 1e-6, 'middle stop at 0.5')
  assert.strictEqual(back.stops[2].pos, 1, 'last stop at 1')
  assert.ok(exportGgrGradient([stops[0], { pos: 0.5, r: 0.5, g: 0.5, b: 0.5, a: 1 }, stops[1]]).includes('Segments: 2'), 'three stops give two segments')
}

// exportGplPalette writes a .gpl that parseGimpPalette reads back.
{
  const gpl = exportGplPalette([{ name: 'Red', hex: '#ff0000' }, { name: 'Blue', hex: '#0000ff' }], 'MyPalette', 4)
  assert.ok(gpl.startsWith('GIMP Palette'), 'the .gpl header')
  assert.ok(gpl.includes('Name: MyPalette'), 'the Name line')
  assert.ok(gpl.includes('Columns: 4'), 'the Columns line')
  const back = parseGimpPalette(gpl)
  assert.strictEqual(back.name, 'MyPalette', 'round-trip name')
  assert.strictEqual(back.columns, 4, 'round-trip columns')
  assert.strictEqual(back.colors[0].hex, '#ff0000', 'round-trip red')
  assert.strictEqual(back.colors[1].hex, '#0000ff', 'round-trip blue')
}

// parseGbr input-safety guards (the pixel render needs a DOM, so only the
// pre-render validation paths are headless-testable).
{
  const be = (u, off, val) => { u[off] = (val >>> 24) & 255; u[off + 1] = (val >>> 16) & 255; u[off + 2] = (val >>> 8) & 255; u[off + 3] = val & 255 }
  const gbr = (o: { headerSize?: number; version?: number; width?: number; height?: number; depth?: number; magic?: string } = {}) => {
    const u = new Uint8Array(32)
    be(u, 0, o.headerSize ?? 29); be(u, 4, o.version ?? 2); be(u, 8, o.width ?? 2)
    be(u, 12, o.height ?? 2); be(u, 16, o.depth ?? 1)
    const magic = o.magic ?? 'GIMP'
    for (let i = 0; i < 4; i++) u[20 + i] = magic.charCodeAt(i)
    return u.buffer
  }
  assert.throws(() => parseGbr(new Uint8Array(10).buffer), /Truncated GIMP brush header/, 'a truncated .gbr throws')
  assert.throws(() => parseGbr(gbr({ magic: 'XXXX' })), /Unsupported GIMP brush header\/version/, 'a bad magic throws')
  assert.throws(() => parseGbr(gbr({ version: 1 })), /Unsupported GIMP brush header\/version/, 'a wrong version throws')
  assert.throws(() => parseGbr(gbr({ headerSize: 10 })), /Invalid GIMP brush header size/, 'a too-small header size throws')
  assert.throws(() => parseGbr(gbr({ width: 0 })), /dimensions exceed safety limits/, 'a zero width throws')
  assert.throws(() => parseGbr(gbr({ depth: 3 })), /Unsupported GIMP brush pixel format 3/, 'an unsupported pixel format throws')
}

console.log('gimp assets: parseGimpPalette, parseGgrGradient, stopsToGradientMapParams, gradientCss, exportPaletteAsGpl/Aco, exportGgrGradient/exportGplPalette round-trips, and parseGimpPattern/parseVbrBrush/parseGbr input guards verified.')