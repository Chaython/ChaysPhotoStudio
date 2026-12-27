import assert from 'node:assert'
import { labelConnectedComponents } from '../src/editor/image-ops/connected-components'

// Two diagonal pixels are NOT 4-connected: two components.',
{
  const mask = new Uint8Array(9)
  mask[0] = 255; mask[8] = 255
  const { labels, count } = labelConnectedComponents(mask, 3, 3)!
  assert.strictEqual(count, 2, 'diagonal pixels separate')
  assert.strictEqual(labels[0], 1, 'first labelled 1')
  assert.strictEqual(labels[8], 2, 'second labelled 2')
}
// Two adjacent pixels are one component.',
{
  const mask = new Uint8Array(9)
  mask[0] = 255; mask[1] = 255
  const { count } = labelConnectedComponents(mask, 3, 3)!
  assert.strictEqual(count, 1, 'adjacent pixels merge')
}
// All-unset mask has zero components; guards reject bad dims/short mask.',
assert.strictEqual(labelConnectedComponents(new Uint8Array(9), 3, 3)!.count, 0, 'no set pixels')
assert.strictEqual(labelConnectedComponents(new Uint8Array(4), 0, 3), null, 'zero width')
assert.strictEqual(labelConnectedComponents(new Uint8Array(4), 3, 3), null, 'short mask')
console.log('connected components: diagonal separation, adjacency merge, empty mask and guards verified.')
