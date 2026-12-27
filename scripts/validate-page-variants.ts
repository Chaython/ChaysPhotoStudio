import assert from 'node:assert'
import { generatePageVariants } from '../src/editor/library/page-variants'
import type { MergeTable } from '../src/editor/library/design-merge'

type Layer = { kind: string; text?: { content: string } | null; _v: number }
const template: Layer[] = [
  { kind: 'text', text: { content: 'Hello {{name}} — {{hero}}' }, _v: 1 },
  { kind: 'shape', _v: 1 },
]
const table: MergeTable = {
  columns: ['name', 'hero'],
  rows: [
    { name: 'Ada', hero: 'a.png' },
    { name: 'Grace', hero: 'b.png' },
  ],
}
// One variant per row with per-row substitution and index names.
{
  const variants = generatePageVariants(template, table)
  assert.ok(variants, 'variants generated')
  assert.strictEqual(variants!.length, 2, 'one variant per row')
  assert.strictEqual(variants![0].name, 'Variant 1', 'index name row 0')
  assert.strictEqual(variants![1].name, 'Variant 2', 'index name row 1')
  assert.strictEqual(variants![0].layers[0].text!.content, 'Hello Ada — a.png', 'row 0 substitution')
  assert.strictEqual(variants![1].layers[0].text!.content, 'Hello Grace — b.png', 'row 1 substitution')
  assert.strictEqual(variants![0].layers[1].kind, 'shape', 'non-text layer preserved')
  assert.strictEqual(variants![0].layers[0]._v, 2, 'version bumped')
}
// Name column overrides the index name when the cell is non-empty.
{
  const named: MergeTable = { columns: ['name', 'hero', 'label'], rows: [{ name: 'Ada', hero: 'a.png', label: 'Cover' }] }
  const variants = generatePageVariants(template, named, 'label')
  assert.ok(variants, 'named variants')
  assert.strictEqual(variants![0].name, 'Cover', 'name column used')
}
// Source immutability: the template layers are untouched.
assert.strictEqual(template[0].text!.content, 'Hello {{name}} — {{hero}}', 'template untouched')
assert.strictEqual(template[0]._v, 1, 'template version untouched')
// Guard: empty table yields null.
assert.strictEqual(generatePageVariants(template, { columns: ['a'], rows: [] }), null, 'empty table')
console.log('page variants: per-row generation, naming, substitution, immutability and guards verified.')
