// Headless validation of applyColorTemperature in
// src/editor/engine/color-temperature.ts — pure warming/cooling shift.
import assert from 'node:assert/strict'
import { applyColorTemperature } from '../src/editor/engine/color-temperature'

function rgb(r: number, g: number, b: number) { return { r, g, b } }

// --- neutral temperature leaves the color untouched ---
{
  assert.deepStrictEqual(applyColorTemperature(rgb(100, 128, 50), 0), rgb(100, 128, 50), 't=0 is a no-op')
}

// --- warm (+100) boosts red, reduces blue, keeps green ---
{
  const r = applyColorTemperature(rgb(100, 128, 50), 100)
  assert.strictEqual(r.r, 160, 'red scales by 1.6')
  assert.strictEqual(r.g, 128, 'green untouched')
  assert.strictEqual(r.b, 20, 'blue scales by 0.4')
}

// --- cool (-100) reduces red, boosts blue ---
{
  const r = applyColorTemperature(rgb(100, 128, 50), -100)
  assert.strictEqual(r.r, 40, 'red scales by 0.4')
  assert.strictEqual(r.b, 80, 'blue scales by 1.6')
}

// --- channel results clamp to 0-255 ---
{
  const r = applyColorTemperature(rgb(200, 128, 200), 100)
  assert.strictEqual(r.r, 255, 'over-boosted red clamps to 255')
  assert.strictEqual(r.b, 80, 'reduced blue stays in range')
}

// --- temperature input clamps to +/-100 ---
{
  assert.deepStrictEqual(applyColorTemperature(rgb(100, 128, 50), 200), applyColorTemperature(rgb(100, 128, 50), 100), 't=200 clamps to warm max')
}

console.log('color temperature: neutral, warm, cool, clamping and input-range verified.')
