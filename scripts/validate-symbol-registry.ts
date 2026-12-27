// Headless validation of the cross-document symbol registry in
// src/editor/engine/symbol-registry.ts (parity line 204: cross-document
// symbols). Pure data; no canvas.
import assert from 'node:assert/strict'
import { registerLibrary, lookupSymbol, buildCrossDocInstance, type SymbolLibrary } from '../src/editor/engine/symbol-registry'
import type { MasterElement } from '../src/editor/engine/symbol-instances'

const libA: SymbolLibrary = { documentId: 'doc-a', symbols: new Map([['sym-1', [{ id: 'e1', x: 1, y: 2, fill: 'red' }]]]) }
const libB: SymbolLibrary = { documentId: 'doc-b', symbols: new Map([['sym-2', [{ id: 'e2', x: 3, y: 4, fill: 'blue' }]]]) }

// --- registers and looks up across documents ---
{
  let reg = registerLibrary(new Map(), libA)
  reg = registerLibrary(reg, libB)
  assert.equal(reg.size, 2)
  assert.deepStrictEqual(lookupSymbol(reg, 'doc-a', 'sym-1'), [{ id: 'e1', x: 1, y: 2, fill: 'red' }])
  assert.deepStrictEqual(lookupSymbol(reg, 'doc-b', 'sym-2'), [{ id: 'e2', x: 3, y: 4, fill: 'blue' }])
  assert.equal(lookupSymbol(reg, 'doc-a', 'missing'), null, 'missing symbol null')
  assert.equal(lookupSymbol(reg, 'doc-z', 'sym-1'), null, 'missing document null')
}

// --- re-registration replaces; original registry untouched ---
{
  const base = registerLibrary(new Map(), libA)
  const replacedLib: SymbolLibrary = { documentId: 'doc-a', symbols: new Map([['sym-1', [{ id: 'e1', x: 9, y: 9, fill: 'green' }]]]) }
  const next = registerLibrary(base, replacedLib)
  assert.deepStrictEqual(lookupSymbol(next, 'doc-a', 'sym-1'), [{ id: 'e1', x: 9, y: 9, fill: 'green' }])
  assert.deepStrictEqual(lookupSymbol(base, 'doc-a', 'sym-1'), [{ id: 'e1', x: 1, y: 2, fill: 'red' }], 'base immutable')
}

// --- cross-doc instance reference builds with overrides ---
{
  const inst = buildCrossDocInstance({ documentId: 'doc-b', symbolId: 'sym-2' }, [{ elementId: 'e2', x: 0 }])
  assert.deepStrictEqual(inst, { symbolId: 'sym-2', overrides: [{ elementId: 'e2', x: 0 }], children: [] })
  assert.deepStrictEqual(buildCrossDocInstance({ documentId: 'doc-b', symbolId: 'sym-2' }), { symbolId: 'sym-2', overrides: [], children: [] })
}

console.log('symbol registry: cross-doc lookup, replacement immutability and instance references verified.')
