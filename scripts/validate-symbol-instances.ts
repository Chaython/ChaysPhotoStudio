// Headless validation of the symbol instance override model in
// src/editor/engine/symbol-instances.ts (parity line 204: master updates
// preserve local overrides). Pure data; no canvas.
import assert from 'node:assert/strict'
import { resolveElement, reconcileOverrides, type MasterElement, type ElementOverride } from '../src/editor/engine/symbol-instances'

// --- overrides patch fields; later overrides win ---
{
  const base: MasterElement = { id: 'a', x: 0, y: 0, fill: 'red' }
  const o1: ElementOverride = { elementId: 'a', x: 5 }
  const o2: ElementOverride = { elementId: 'a', x: 9, fill: 'blue' }
  const other: ElementOverride = { elementId: 'b', x: 99 }
  const resolved = resolveElement(base, [o1, o2, other])
  assert.deepStrictEqual(resolved, { id: 'a', x: 9, y: 0, fill: 'blue' })
  assert.deepStrictEqual(base, { id: 'a', x: 0, y: 0, fill: 'red' }, 'base untouched')
}

// --- reconcile drops removed-element overrides, keeps survivors ---
{
  const overrides: ElementOverride[] = [
    { elementId: 'a', x: 3 },
    { elementId: 'gone', fill: 'x' },
  ]
  const kept = reconcileOverrides(overrides, new Set(['a', 'b']))
  assert.deepStrictEqual(kept, [{ elementId: 'a', x: 3 }])
}

// --- master update preserves the local override end to end ---
{
  const base: MasterElement = { id: 'a', x: 0, y: 0, fill: 'red' }
  const overrides: ElementOverride[] = [{ elementId: 'a', x: 7 }]
  // master update moves element a and adds element b
  const updated: MasterElement = { id: 'a', x: 100, y: 100, fill: 'red' }
  const ids = new Set(['a', 'b'])
  const kept = reconcileOverrides(overrides, ids)
  assert.deepStrictEqual(kept, [{ elementId: 'a', x: 7 }], 'override survives update')
  const resolved = resolveElement(updated, kept)
  assert.deepStrictEqual(resolved, { id: 'a', x: 7, y: 100, fill: 'red' }, 'local x wins over updated master x')
}

console.log('symbol instances: override patching, reconcile pruning and update-preserving resolution verified.')
