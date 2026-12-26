// Headless validation of the pure brush-tip helpers in
// src/editor/tools/brush-tips.ts: tipExtentMul (per-tip extent multiplier) and
// jitterPalette (6-color per-dab palette; deterministic at jitter 0). Complements
// the canvas-drawing cursor paths, which are not headless-testable.
import assert from 'node:assert/strict'
import { tipExtentMul, jitterPalette, TIP_DEFS, getTip, tipIds, ERASER_TIP_IDS } from '../src/editor/tools/brush-tips'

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

// The built-in tip gallery, its id lookup, and the eraser subset.
assert.ok(TIP_DEFS.length > 0, 'tip gallery is not empty')
assert.strictEqual(TIP_DEFS[0].id, 'round-soft', 'first tip is round-soft')
assert.strictEqual(getTip('round-soft')?.label, 'Soft Round', 'getTip resolves a known tip')
assert.strictEqual(getTip('nope'), undefined, 'getTip returns undefined for unknown')
assert.strictEqual(tipIds().length, TIP_DEFS.length, 'tipIds matches the gallery')
assert.ok(tipIds().includes('round-soft'), 'tipIds includes round-soft')
assert.strictEqual(ERASER_TIP_IDS.length, 6, 'eraser tip count')
assert.ok(ERASER_TIP_IDS.includes('round-soft'), 'eraser subset includes round-soft')

console.log('Brush tips: tip gallery/getTip/tipIds, eraser subset, tipExtentMul multipliers and jitterPalette palette verified.')
