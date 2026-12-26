// Headless validation of gaussianMaker (Box-Muller gaussian sampler) in
// src/editor/image-ops/interp.ts. It wraps any uniform RNG into standard-normal
// samples (used by crystallize / clouds / inpaint noise). Deterministic given a
// seeded mulberry32, so the distribution check is reproducible.
import assert from 'node:assert/strict'
import { mulberry32, gaussianMaker } from '../src/editor/image-ops/interp'

// Determinism: two identically-seeded streams yield the same gaussian sequence.
{
  const a = gaussianMaker(mulberry32(12345))
  const b = gaussianMaker(mulberry32(12345))
  for (let i = 0; i < 50; i++) {
    assert.strictEqual(a(), b(), 'seeded gaussian streams match at sample ' + i)
  }
}

// Distribution: with a fixed seed, many samples are standard-normal-ish.
{
  const g = gaussianMaker(mulberry32(987654321))
  const n = 20000
  let sum = 0, sumSq = 0, maxAbs = 0
  for (let i = 0; i < n; i++) {
    const v = g()
    assert.ok(Number.isFinite(v), 'sample ' + i + ' is finite')
    sum += v
    sumSq += v * v
    maxAbs = Math.max(maxAbs, Math.abs(v))
  }
  const mean = sum / n
  const variance = sumSq / n - mean * mean
  const std = Math.sqrt(Math.max(0, variance))
  assert.ok(Math.abs(mean) < 0.06, 'mean ~ 0 (got ' + mean.toFixed(4) + ')')
  assert.ok(std > 0.85 && std < 1.15, 'std ~ 1 (got ' + std.toFixed(4) + ')')
  assert.ok(maxAbs < 10, 'no extreme outliers (max |v| = ' + maxAbs.toFixed(2) + ')')
}

console.log('gaussian: seeded determinism and standard-normal distribution verified.')
