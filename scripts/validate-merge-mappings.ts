import assert from 'node:assert'
import { resolveSlotMappings } from '../src/editor/library/merge-mappings'
import type { MergeTable } from '../src/editor/library/design-merge'

const table: MergeTable = {
  columns: ['name', 'hero', 'brand'],
  rows: [
    { name: 'Ada', hero: 'a.png', brand: 'serif' },
    { name: 'Grace', hero: 'b.png', brand: 'sans' },
  ],
}
const mappings = [
  { slot: 'hero-image', column: 'hero', kind: 'image' as const },
  { slot: 'brand-font', column: 'brand', kind: 'style' as const },
]
// Happy path: one resolved array per row, mapping order preserved.
{
  const resolved = resolveSlotMappings(table, mappings)
  assert.ok(resolved, 'resolved')
  assert.strictEqual(resolved!.length, 2, 'one array per row')
  assert.deepStrictEqual(resolved![0].map(s => s.value), ['a.png', 'serif'], 'row 0 values')
  assert.deepStrictEqual(resolved![1].map(s => s.value), ['b.png', 'sans'], 'row 1 values')
  assert.deepStrictEqual(resolved![0].map(s => s.slot), ['hero-image', 'brand-font'], 'slot order')
  assert.strictEqual(resolved![0][0].kind, 'image', 'image kind')
  assert.strictEqual(resolved![0][1].kind, 'style', 'style kind')
}
// Guards: unknown column, duplicate slot, empty table.
assert.strictEqual(resolveSlotMappings(table, [{ slot: 'x', column: 'missing', kind: 'image' }]), null, 'unknown column')
assert.strictEqual(resolveSlotMappings(table, [
  { slot: 'dup', column: 'hero', kind: 'image' }, { slot: 'dup', column: 'brand', kind: 'style' },
]), null, 'duplicate slot')
assert.strictEqual(resolveSlotMappings({ columns: ['a'], rows: [] }, mappings), null, 'empty table')
// Missing cell value resolves to empty string rather than throwing.
{
  const partial: MergeTable = { columns: ['a', 'b'], rows: [{ a: 'x' }] }
  const resolved = resolveSlotMappings(partial, [{ slot: 's', column: 'b', kind: 'style' }])
  assert.ok(resolved, 'partial row resolves')
  assert.strictEqual(resolved![0][0].value, '', 'missing cell is empty')
}
console.log('merge mappings: slot resolution, ordering, kinds, missing cells and guards verified.')
