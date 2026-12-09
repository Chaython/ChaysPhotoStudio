import assert from 'node:assert/strict'
import { insertGradientMeshColumn, insertGradientMeshRow } from '../src/editor/engine/gradient-mesh'
import type { GradientMeshSpec } from '../src/editor/types'

const mesh: GradientMeshSpec = {
  rows: 2,
  columns: 2,
  nodes: [
    { u: 0, v: 0, color: '#000000', opacity: 0 },
    { u: 1, v: 0, color: '#ffffff', opacity: 100 },
    { u: 0, v: 1, color: '#ff0000', opacity: 40 },
    { u: 1, v: 1, color: '#0000ff', opacity: 80 },
  ],
}

const row = insertGradientMeshRow(mesh)
assert.ok(row)
assert.equal(row.rows, 3)
assert.equal(row.columns, 2)
assert.equal(row.nodes.length, 6)
assert.deepEqual(row.nodes.slice(2, 4), [
  { u: 0, v: 0.5, color: '#800000', opacity: 20 },
  { u: 1, v: 0.5, color: '#8080ff', opacity: 90 },
])
assert.equal(mesh.rows, 2, 'insertion must not mutate the source mesh')

const column = insertGradientMeshColumn(mesh)
assert.ok(column)
assert.equal(column.rows, 2)
assert.equal(column.columns, 3)
assert.equal(column.nodes.length, 6)
assert.deepEqual(column.nodes[1], { u: 0.5, v: 0, color: '#808080', opacity: 50 })
assert.deepEqual(column.nodes[4], { u: 0.5, v: 1, color: '#800080', opacity: 60 })

assert.equal(insertGradientMeshRow({ ...mesh, rows: 12, nodes: Array.from({ length: 24 }, () => mesh.nodes[0]) }), null,
  'row insertion must respect the 12-row limit')
assert.equal(insertGradientMeshColumn({ ...mesh, columns: 12, nodes: Array.from({ length: 24 }, () => mesh.nodes[0]) }), null,
  'column insertion must respect the 12-column limit')
assert.equal(insertGradientMeshRow({ ...mesh, nodes: mesh.nodes.slice(0, 3) }), null,
  'malformed row-major topology must be rejected')
assert.equal(insertGradientMeshColumn({ ...mesh, nodes: mesh.nodes.slice(0, 3) }), null,
  'malformed row-major topology must be rejected')

console.log('Gradient mesh topology insertion validation passed')
