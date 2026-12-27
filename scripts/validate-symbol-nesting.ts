// Headless validation of nested symbol instance resolution in
// src/editor/engine/symbol-nesting.ts (parity line 204: nested instances).
// Pure data; no canvas.
import assert from 'node:assert/strict'
import { resolveInstanceTree, type SymbolInstance } from '../src/editor/engine/symbol-nesting'
import type { MasterElement } from '../src/editor/engine/symbol-instances'

const masters = new Map<string, readonly MasterElement[]>([
  ['sym-a', [{ id: 'e1', x: 0, y: 0, fill: 'red' }, { id: 'e2', x: 4, y: 4, fill: 'blue' }]],
  ['sym-b', [{ id: 'e1', x: 9, y: 9, fill: 'green' }]],
])

// --- flat instance applies its overrides ---
{
  const inst: SymbolInstance = { symbolId: 'sym-a', overrides: [{ elementId: 'e1', x: 5 }], children: [] }
  const r = resolveInstanceTree(inst, masters)
  assert.equal(r.elements.length, 2)
  assert.deepStrictEqual(r.elements[0], { id: 'e1', x: 5, y: 0, fill: 'red' })
  assert.deepStrictEqual(r.elements[1], { id: 'e2', x: 4, y: 4, fill: 'blue' }, 'untouched element inherited')
}

// --- nested instance resolves independently ---
{
  const inst: SymbolInstance = {
    symbolId: 'sym-a',
    overrides: [],
    children: [{ symbolId: 'sym-b', overrides: [{ elementId: 'e1', fill: 'gold' }], children: [] }],
  }
  const r = resolveInstanceTree(inst, masters)
  assert.equal(r.children.length, 1)
  assert.deepStrictEqual(r.children[0].elements[0], { id: 'e1', x: 9, y: 9, fill: 'gold' })
}

// --- unknown symbol resolves empty ---
{
  const inst: SymbolInstance = { symbolId: 'nope', overrides: [], children: [] }
  assert.deepStrictEqual(resolveInstanceTree(inst, masters), { symbolId: 'nope', elements: [], children: [] })
}

// --- cycles resolve as empty subtrees ---
{
  const inst: SymbolInstance = { symbolId: 'sym-a', overrides: [], children: [] }
  inst.children = [{ symbolId: 'sym-a', overrides: [], children: [] }]
  const r = resolveInstanceTree(inst, masters)
  assert.deepStrictEqual(r.children[0].elements, [], 'self-reference cut')
}

// --- depth cap truncates deep chains (distinct symbols avoid cycles) ---
{
  const lib = new Map<string, readonly MasterElement[]>()
  let deep: SymbolInstance = { symbolId: 's0', overrides: [], children: [] }
  for (let i = 1; i <= 10; i++) {
    lib.set(`s${i - 1}`, [{ id: `e${i}`, x: i, y: 0, fill: 'red' }])
    deep = { symbolId: `s${i}`, overrides: [], children: [deep] }
  }
  lib.set('s10', [{ id: 'e10', x: 10, y: 0, fill: 'red' }])
  const r = resolveInstanceTree(deep, lib, 3)
  let node = r, depth = 0
  while (node.children.length > 0) { node = node.children[0]; depth++ }
  assert.equal(depth, 3, 'chain truncated at maxDepth')
}

console.log('symbol nesting: flat overrides, nested resolution, unknown symbols, cycle cuts and depth cap verified.')
