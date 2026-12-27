import assert from 'node:assert'
import { filterTemplates } from '../src/editor/library/template-filter'
import type { TemplateEntry } from '../src/editor/library/design-library'

const t = (id: string, name: string, category: string, createdAt: number, updatedAt: number): TemplateEntry =>
  ({ id, name, category, createdAt, updatedAt, width: 100, height: 100, thumbnail: '', projectJson: '{}' })

const a = t('1', 'Summer Poster', 'poster', 100, 300)
const b = t('2', 'Winter Card', 'card', 200, 200)
const c = t('3', 'Autumn Poster', 'poster', 300, 100)
const all = [a, b, c]
// Category filter; 'all' keeps everything.
assert.deepStrictEqual(filterTemplates(all, { category: 'poster' }).map(x => x.id), ['1', '3'], 'poster category, newest first')
assert.strictEqual(filterTemplates(all, { category: 'all' }).length, 3, "'all' keeps every category")
// Query matches name and category, case-insensitively.
assert.deepStrictEqual(filterTemplates(all, { query: 'WINTER' }).map(x => x.id), ['2'], 'query hits name')
assert.deepStrictEqual(filterTemplates(all, { query: 'card' }).map(x => x.id), ['2'], 'query hits category')
assert.deepStrictEqual(filterTemplates(all, { query: 'zzz' }).length, 0, 'no match -> empty')
// Sort orders: updated (default), created, name.
assert.deepStrictEqual(filterTemplates(all).map(x => x.id), ['1', '2', '3'], 'default updated desc')
assert.deepStrictEqual(filterTemplates(all, { sort: 'created' }).map(x => x.id), ['3', '2', '1'], 'created desc')
assert.deepStrictEqual(filterTemplates(all, { sort: 'name' }).map(x => x.id), ['3', '1', '2'], 'name asc')
// Input is never mutated.
{
  const src = [c, a, b]
  filterTemplates(src, { sort: 'name' })
  assert.deepStrictEqual(src.map(x => x.id), ['3', '1', '2'], 'source order preserved')
}
console.log('template filter: category/query filtering, sort orders, empty result and immutability verified.')
