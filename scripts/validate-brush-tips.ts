// Headless validation of the pure brush-tip helpers in
// src/editor/tools/brush-tips.ts: tipExtentMul (per-tip extent multiplier) and
// jitterPalette (6-color per-dab palette; deterministic at jitter 0). Complements
// the canvas-drawing cursor paths, which are not headless-testable.
import assert from 'node:assert/strict'
import { tipExtentMul, jitterPalette } from '../src/editor/tools/brush-tips'

// tipExtentMul: known tips carry their tabled multiplier; unknown falls back to 1.1.
assert.strictEqual(tipExtentMul('round-soft'), 1.02, 'round-soft extent multiplier')
assert.strictEqual(tipExtentMul('flat'), 1.45, 'flat extent multiplier')
assert.strictEqual(tipExtentMul('hair'), 1.6, 'hair extent multiplier')
assert.strictEqual(tipExtentMul('not-a-tip'), 1.1, 'an unknown tip falls back to 1.1')

// jitterPalette at jitter 0 is deterministic: every entry is the exact base color.
{
  const pal = jitterPalette('#FF8000', 0)
  assert.strictEqual(pal.length, 6, 'the palette has six entries')
  assert.strictEqual(pal[0].toLowerCase(), '#ff8000', 'entry 0 is the exact base color')
  assert.ok(pal.every(c => c.toLowerCase() === pal[0].toLowerCase()), 'jitter 0 yields six identical base entries')
}

// jitterPalette at jitter 50 keeps entry 0 exact and produces six valid hex colors.
{
  const pal = jitterPalette('#FF8000', 50)
  assert.strictEqual(pal.length, 6, 'the palette has six entries')
  assert.strictEqual(pal[0].toLowerCase(), '#ff8000', 'entry 0 stays the exact base color')
  assert.ok(pal.every(c => /^#[0-9a-f]{6}$/.test(c.toLowerCase())), 'every entry is a valid #rrggbb hex')
}

// jitter is clamped to 0..100 (a huge value still yields six valid entries).
{
  const pal = jitterPalette('#00FF00', 500)
  assert.strictEqual(pal.length, 6, 'an over-range jitter still yields six entries')
  assert.strictEqual(pal[0].toLowerCase(), '#00ff00', 'entry 0 stays the exact base color')
}

console.log('Brush tips: tipExtentMul tabled/fallback multipliers and jitterPalette six-entry palette (deterministic at jitter 0) verified.')
