// Headless validation of colorRange (src/editor/image-ops/selection.ts) — the
// PS Color Range luminance bands (highlights / midtones / shadows). These
// branches are pure luma math, so a plain-object ImageData shim suffices.
import assert from 'node:assert/strict'
import { colorRange } from '../src/editor/image-ops/selection'

function shim(w: number, h: number, px: number[]): ImageData {
  return { width: w, height: h, data: new Uint8ClampedArray(px) } as unknown as ImageData
}

// A white / mid-gray / black strip; fuzz 40 -> band width wd = 50.
const strip = shim(1, 3, [255, 255, 255, 255, 128, 128, 128, 255, 0, 0, 0, 255])

// Highlights: only the bright end ramps in (white in, gray/black out).
{
  const out = colorRange(strip, { range: 'highlights', fuzziness: 40 })
  assert.strictEqual(out[0], 255, 'white is fully in highlights')
  assert.strictEqual(out[1], 0, 'mid-gray is out of highlights')
  assert.strictEqual(out[2], 0, 'black is out of highlights')
}

// Shadows: only the dark end ramps in (black in, gray/white out).
{
  const out = colorRange(strip, { range: 'shadows', fuzziness: 40 })
  assert.strictEqual(out[0], 0, 'white is out of shadows')
  assert.strictEqual(out[1], 0, 'mid-gray is out of shadows')
  assert.strictEqual(out[2], 255, 'black is fully in shadows')
}

// Midtones: only the middle ramps in (gray in, white/black out).
{
  const out = colorRange(strip, { range: 'midtones', fuzziness: 40 })
  assert.strictEqual(out[0], 0, 'white is out of midtones')
  assert.strictEqual(out[1], 255, 'mid-gray is fully in midtones')
  assert.strictEqual(out[2], 0, 'black is out of midtones')
}

console.log('colorRange: highlights/shadows/midtones luminance bands verified on a white-gray-black strip.')
