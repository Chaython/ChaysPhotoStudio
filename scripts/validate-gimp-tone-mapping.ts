// Headless validation of the real tone-mapping curves in
// src/editor/plugins/gimp-hdr-merge.ts: documented operators over 8-bit
// samples, recomputed independently here, plus loud rejection of the modes
// the 8-bit pipeline cannot represent.
import assert from 'node:assert/strict'
import { toneMapPixels } from '../src/editor/plugins/gimp-hdr-merge'

const px = (...vals: number[]) => {
  const data = new Uint8ClampedArray((vals.length / 3) * 4)
  for (let i = 0; i < vals.length; i += 3) {
    data[i] = vals[i]; data[i + 1] = vals[i + 1]; data[i + 2] = vals[i + 2]; data[i + 3] = 255
  }
  return data
}
const at = (out: Uint8ClampedArray, i: number) => out[i * 4]

// linear: exposure gain only, clamped.
{
  const input = px(10, 10, 10, 100, 100, 100, 200, 200, 200)
  const zero = toneMapPixels('linear', input, 0)
  assert.deepEqual([at(zero, 0), at(zero, 1), at(zero, 2)], [10, 100, 200], 'exposure 0 is identity')
  const one = toneMapPixels('linear', input, 1)
  assert.deepEqual([at(one, 0), at(one, 1), at(one, 2)], [20, 200, 255], 'exposure +1 doubles and clamps')
}

// reinhard: L/(1+L) on normalized values — recomputed here independently.
{
  const input = px(0, 0, 0, 64, 64, 64, 128, 128, 128, 255, 255, 255)
  const out = toneMapPixels('reinhard', input, 0)
  for (let i = 0; i < 4; i++) {
    const v = Math.min(1, input[i * 4] / 255)
    assert.equal(at(out, i), Math.round((v / (1 + v)) * 255), 'reinhard value ' + i)
  }
  assert.equal(at(out, 3), 128, 'reinhard white maps to mid grey')
  assert.ok(at(out, 1) > at(out, 0) && at(out, 2) > at(out, 1), 'reinhard is strictly monotonic')
}

// drago: adaptive log — recomputed with the same average-luminance rule.
{
  const input = px(0, 0, 0, 85, 85, 85, 170, 170, 170, 255, 255, 255)
  let sum = 0
  for (let i = 0; i < 4; i++) sum += 0.2126 * input[i * 4] + 0.7152 * input[i * 4 + 1] + 0.0722 * input[i * 4 + 2]
  const avg = sum / 4 / 255
  const w = 1 / Math.max(avg, 1e-6)
  const out = toneMapPixels('drago', input, 0)
  for (let i = 0; i < 4; i++) {
    const v = Math.min(1, input[i * 4] / 255)
    assert.equal(at(out, i), Math.round((Math.log(1 + w * v) / Math.log(1 + w)) * 255), 'drago value ' + i)
  }
  assert.equal(at(out, 0), 0, 'drago black stays black')
  assert.equal(at(out, 3), 255, 'drago white stays white')
}

// aces: Narkowicz fit — recomputed here independently.
{
  const input = px(0, 0, 0, 51, 51, 51, 128, 128, 128, 255, 255, 255)
  const out = toneMapPixels('aces', input, 0)
  for (let i = 0; i < 4; i++) {
    const v = Math.min(1, input[i * 4] / 255)
    const fit = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14)
    assert.equal(at(out, i), Math.round(fit * 255), 'aces value ' + i)
  }
  assert.equal(at(out, 0), 0, 'aces black maps to zero')
  assert.ok(at(out, 1) < at(out, 2) && at(out, 2) < at(out, 3), 'aces rises through the shoulder')
}

// alpha passes through untouched.
{
  const data = new Uint8ClampedArray([30, 60, 90, 12])
  const out = toneMapPixels('linear', data, 0)
  assert.equal(out[3], 12, 'alpha preserved')
}

// Unrepresentable modes reject loudly instead of faking a filter.
for (const mode of ['fattal', 'mantiuk', 'filmic'] as const) {
  assert.throws(() => toneMapPixels(mode, px(10, 20, 30), 0), /not implemented/, mode + ' rejects')
}

console.log('gimp-tone-mapping: linear/reinhard/drago/aces curves verified against independent recomputation; fattal/mantiuk/filmic reject loudly.')