// Headless validation of gradient-mesh interchange (import/export) in
// src/editor/engine/gradient-mesh.ts — the mesh import/export primitive that parity
// line 198 lists as remaining. Covers a byte-stable export/import round trip, valid
// hand-built JSON acceptance and rejection of malformed interchange payloads so a
// corrupt mesh never reaches pixel sampling. Pure, headless.
import assert from 'node:assert/strict'
import {
  exportGradientMeshJSON,
  importGradientMeshJSON,
  isValidGradientMeshSpec,
} from '../src/editor/engine/gradient-mesh'
import type { GradientMeshSpec } from '../src/editor/types'

const mesh: GradientMeshSpec = {
  rows: 2,
  columns: 2,
  nodes: [
    { u: 0, v: 0, color: '#ff0000', opacity: 100 },
    { u: 1, v: 0, color: '#00ff00', opacity: 100 },
    { u: 0, v: 1, color: '#0000ff', opacity: 100 },
    { u: 1, v: 1, color: '#ffffff', opacity: 50 },
  ],
}

// --- byte-stable export ---
const json = exportGradientMeshJSON(mesh)
assert.strictEqual(exportGradientMeshJSON(mesh), json, 'export is byte-stable')
assert.ok(json.startsWith('{') && json.endsWith('}'), 'export is a JSON object')

// --- round trip preserves the mesh ---
const back = importGradientMeshJSON(json)
assert.ok(back !== null, 'round trip imports')
assert.deepStrictEqual(back, mesh, 'round trip preserves rows/columns/nodes')
assert.ok(isValidGradientMeshSpec(back), 'imported spec is valid')

// --- valid hand-built JSON (numbers, fixed key order) ---
const hand = JSON.stringify({ rows: 2, columns: 2, nodes: mesh.nodes })
assert.deepStrictEqual(importGradientMeshJSON(hand), mesh, 'hand-built JSON imports')

// --- malformed payloads are rejected ---
assert.strictEqual(importGradientMeshJSON('not json'), null, 'invalid JSON rejected')
assert.strictEqual(importGradientMeshJSON('[]'), null, 'array root rejected')
assert.strictEqual(importGradientMeshJSON('null'), null, 'null root rejected')
assert.strictEqual(importGradientMeshJSON('{"rows":2,"columns":2}'), null, 'missing nodes rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, rows: 1 })), null, 'rows < 2 rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, columns: 13 })), null, 'columns > 12 rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, rows: 2.5 })), null, 'non-integer rows rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, nodes: mesh.nodes.slice(0, 3) })), null, 'node count mismatch rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, nodes: mesh.nodes.map((n, i) => i === 0 ? { ...n, color: 'red' } : n) })), null, 'non-hex color rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, nodes: mesh.nodes.map((n, i) => i === 1 ? { ...n, u: 'x' } : n) })), null, 'non-finite u rejected')
assert.strictEqual(importGradientMeshJSON(JSON.stringify({ ...mesh, nodes: [null, ...mesh.nodes.slice(1)] })), null, 'null node rejected')

console.log('gradient mesh interchange: byte-stable export, round trip, valid hand-built import and malformed-payload rejection verified.')