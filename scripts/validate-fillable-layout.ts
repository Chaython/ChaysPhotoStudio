import assert from 'node:assert'
import { fillLayout } from '../src/editor/library/fillable-layout'

const layout = {
  regions: [
    { name: 'title', kind: 'text' as const },
    { name: 'hero', kind: 'image' as const, fallback: 'placeholder.png' },
    { name: 'brand', kind: 'style' as const },
  ],
}
// Happy path: title filled, hero falls back, brand missing.
{
  const filled = fillLayout(layout, { title: 'Summer Sale', hero: '' })
  assert.ok(filled, 'filled')
  assert.deepStrictEqual(filled!.values, { title: 'Summer Sale', hero: 'placeholder.png' }, 'values with fallback')
  assert.deepStrictEqual(filled!.missing, ['brand'], 'missing reported')
}
// Data value wins over fallback when non-empty.
{
  const filled = fillLayout(layout, { title: 'X', hero: 'real.png', brand: 'serif' })
  assert.ok(filled, 'full fill')
  assert.deepStrictEqual(filled!.values.hero, 'real.png', 'data beats fallback')
  assert.deepStrictEqual(filled!.missing, [], 'nothing missing')
}
// Empty-string data value is treated as missing (falls back).
{
  const filled = fillLayout({ regions: [{ name: 'a', kind: 'text' as const }] }, { a: '' })
  assert.ok(filled, 'empty string fill')
  assert.deepStrictEqual(filled!.missing, ['a'], 'empty string is missing')
}
// Guard: duplicate region names rejected.
assert.strictEqual(fillLayout({ regions: [{ name: 'x', kind: 'text' }, { name: 'x', kind: 'image' }] }, {}), null, 'duplicate names')
console.log('fillable layout: region filling, fallbacks, missing reporting, empty-string and duplicate guards verified.')
