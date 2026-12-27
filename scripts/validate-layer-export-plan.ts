import assert from 'node:assert'
import { planLayerExports } from '../src/editor/engine/layer-export-plan'

// Three layers: two share a name (collision suffix), one has reserved chars.
{
  const layers = [
    { name: 'Hero Shot', format: 'png' as const, x: 0, y: 0, width: 100, height: 50 },
    { name: 'Hero Shot', format: 'png' as const, x: 10, y: 20, width: 30, height: 40 },
    { name: 'a/b:c*d?e"f<g>h|i', format: 'webp' as const, x: 1, y: 2, width: 5, height: 6 },
  ]
  const plan = planLayerExports(layers)
  assert.ok(plan, 'plan built')
  assert.strictEqual(plan!.length, 3, 'one entry per layer')
  assert.strictEqual(plan![0].fileName, 'Hero_Shot.png', 'sanitized first name')
  assert.strictEqual(plan![1].fileName, 'Hero_Shot-2.png', 'collision suffix')
  assert.strictEqual(plan![2].fileName, 'a_b_c_d_e_f_g_h_i.webp', 'reserved chars replaced')
  assert.deepStrictEqual(plan![0].bounds, { x: 0, y: 0, width: 100, height: 50 }, 'bounds carried')
  assert.strictEqual(plan![2].format, 'webp', 'format carried')
  assert.strictEqual(plan![1].source, 'Hero Shot', 'source name kept')
}
// Custom pattern with {name}/{ext}.
{
  const plan = planLayerExports([{ name: 'Logo', format: 'gif', x: 0, y: 0, width: 8, height: 8 }], '{name}-{ext}')
  assert.ok(plan, 'pattern plan')
  assert.strictEqual(plan![0].fileName, 'Logo-gif', 'custom pattern')
}
// Guards: empty list, bad bounds, unknown format.
assert.strictEqual(planLayerExports([]), null, 'empty list')
assert.strictEqual(planLayerExports([{ name: 'a', format: 'png', x: 0, y: 0, width: 0, height: 5 }]), null, 'zero width')
assert.strictEqual(planLayerExports([{ name: 'a', format: 'tiff' as 'png', x: 0, y: 0, width: 5, height: 5 }]), null, 'unknown format')
console.log('layer export plan: sanitization, collision suffixes, patterns, bounds and guards verified.')
