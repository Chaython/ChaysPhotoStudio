// Headless validation of the pure LUT core helpers in
// src/editor/image-ops/lut-core.ts: sampleShaper (1-D shaper curve with linear
// interpolation) and registerCustomLut (registry dedup by strided table compare).
import assert from 'node:assert/strict'
import { sampleShaper, registerCustomLut, LUT_REGISTRY } from '../src/editor/image-ops/lut-core'

// sampleShaper: an empty shaper is the identity (returns x unchanged).
assert.strictEqual(sampleShaper(new Float32Array(0), 0.37), 0.37, 'empty shaper is identity')

// sampleShaper: a single-sample shaper is a constant (clamped to 0..1).
assert.strictEqual(sampleShaper(new Float32Array([0.5]), 0.1), 0.5, 'single-sample shaper is constant')
assert.strictEqual(sampleShaper(new Float32Array([2.0]), 0.1), 1, 'single-sample clamps high')
assert.strictEqual(sampleShaper(new Float32Array([-1.0]), 0.1), 0, 'single-sample clamps low')

// sampleShaper: two samples interpolate linearly and clamp to endpoints.
{
  const s = new Float32Array([0, 1])
  assert.strictEqual(sampleShaper(s, 0), 0, 'shaper at 0 returns first sample')
  assert.strictEqual(sampleShaper(s, 0.5), 0.5, 'shaper midpoint interpolates linearly')
  assert.strictEqual(sampleShaper(s, 1), 1, 'shaper at 1 returns last sample')
  assert.strictEqual(sampleShaper(s, 1.4), 1, 'shaper clamps above range')
  assert.strictEqual(sampleShaper(s, -0.4), 0, 'shaper clamps below range')
}

// sampleShaper: interior knots are sampled with linear interpolation between them.
{
  const s = new Float32Array([0, 0.25, 1])
  assert.strictEqual(sampleShaper(s, 0.5), 0.25, 'x=0.5 lands on the middle knot (index 1 of 2)')
  assert.strictEqual(sampleShaper(s, 0.25), 0.125, 'x=0.25 is halfway between knot 0 and 1')
}

// registerCustomLut: registering a fresh table yields a new entry with a prefixed id.
{
  const before = LUT_REGISTRY.size
  const table = new Float32Array([0, 0.5, 1])
  const def = registerCustomLut(table, 1, 'MyLook', 'lut')
  assert.strictEqual(LUT_REGISTRY.size, before + 1, 'a fresh table grows the registry by one')
  assert.ok(def.id.startsWith('lut-'), 'registered id carries the supplied prefix')
  assert.strictEqual(def.builtin, false, 'custom entries are not builtin')
  assert.strictEqual(def.name, 'MyLook', 'name is preserved')
  assert.strictEqual(def.size, 1, 'size is preserved')
}

// registerCustomLut: re-registering an identical (same name/size/table) entry
// returns the EXISTING definition rather than piling up a duplicate.
{
  const table = new Float32Array([0, 0.5, 1])
  const first = registerCustomLut(table, 1, 'Dedupe', 'lut')
  const sizeBefore = LUT_REGISTRY.size
  const second = registerCustomLut(table, 1, 'Dedupe', 'lut')
  assert.strictEqual(second.id, first.id, 'identical re-import returns the same id')
  assert.strictEqual(LUT_REGISTRY.size, sizeBefore, 'identical re-import does not grow the registry')
}

// registerCustomLut: a differing table under the same name is a new entry.
// (The dedup uses a strided compare, so the difference is placed at index 0 and
// the last element, which the stride always inspects.)
{
  const t1 = new Float32Array(8); t1.fill(0.5)
  const t2 = new Float32Array(8); t2.fill(0.5); t2[0] = 0.1
  const a = registerCustomLut(t1, 2, 'Vary', 'lut')
  const sizeBefore = LUT_REGISTRY.size
  const b = registerCustomLut(t2, 2, 'Vary', 'lut')
  assert.notStrictEqual(a.id, b.id, 'a different table under the same name is a new entry')
  assert.strictEqual(LUT_REGISTRY.size, sizeBefore + 1, 'differing table grows the registry')
}

// sampleShaper clamps the interpolated result when the samples themselves are
// outside 0..1 (the earlier 2-sample case used in-range endpoints).
assert.strictEqual(sampleShaper(new Float32Array([-1, 2]), 0), 0, 'an out-of-range low sample clamps to 0')
assert.strictEqual(sampleShaper(new Float32Array([-1, 2]), 1), 1, 'an out-of-range high sample clamps to 1')

// registerCustomLut dedup considers the optional shaper: the same table with the
// same shaper dedupes, a different shaper is a new entry, and a shaper-less entry
// never matches one with a shaper.
{
  const t = new Float32Array([0, 0.5, 1])
  const s = new Float32Array([0, 1])
  const a = registerCustomLut(t, 1, 'ShapedDedup', 'lut', s)
  const sizeBefore = LUT_REGISTRY.size
  const b = registerCustomLut(t, 1, 'ShapedDedup', 'lut', new Float32Array([0, 1]))
  assert.strictEqual(b.id, a.id, 'the same table and shaper dedupe')
  assert.strictEqual(LUT_REGISTRY.size, sizeBefore, 'a shaper match does not grow the registry')
  const c = registerCustomLut(t, 1, 'ShapedDedup', 'lut', new Float32Array([0.2, 0.8]))
  assert.notStrictEqual(c.id, a.id, 'a different shaper is a new entry')
  assert.strictEqual(LUT_REGISTRY.size, sizeBefore + 1, 'a shaper mismatch grows the registry')
  const d = registerCustomLut(t, 1, 'ShapedNoMatch', 'lut')
  const e = registerCustomLut(t, 1, 'ShapedNoMatch', 'lut', new Float32Array([0, 1]))
  assert.notStrictEqual(e.id, d.id, 'a shaper never matches a shaper-less entry')
}

console.log('LUT core: sampleShaper interpolation/clamp and registerCustomLut dedup verified.')
