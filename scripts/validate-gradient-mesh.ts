import assert from 'node:assert/strict'
import { insertGradientMeshColumn, insertGradientMeshRow, removeGradientMeshColumn, removeGradientMeshRow, interpolateGradientMeshTriangle } from '../src/editor/engine/gradient-mesh'
import type { GradientMeshSpec } from '../src/editor/types'

const transparentBlue = { u: 0, v: 0, color: '#0000ff', opacity: 0 }
const opaqueRed = { u: 1, v: 0, color: '#ff0000', opacity: 100 }
assert.deepEqual(interpolateGradientMeshTriangle(
  opaqueRed, transparentBlue, opaqueRed, [0.5, 0.5, 0],
), { color: [255, 0, 0], opacity: 50 },
  'transparent node RGB must not bleed into visible interpolated colour')
assert.deepEqual(interpolateGradientMeshTriangle(
  transparentBlue, { ...transparentBlue, color: '#00ff00' }, transparentBlue, [0.2, 0.3, 0.5],
), { color: [0, 0, 0], opacity: 0 },
  'fully transparent samples must not retain coloured RGB fringes')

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

const expanded = insertGradientMeshRow(insertGradientMeshColumn(mesh)!)!
assert.equal(expanded.rows, 3)
assert.equal(expanded.columns, 3)
const reducedRow = removeGradientMeshRow(expanded)
assert.ok(reducedRow)
assert.equal(reducedRow.rows, 2)
assert.equal(reducedRow.columns, 3)
const reducedColumn = removeGradientMeshColumn(expanded)
assert.ok(reducedColumn)
assert.equal(reducedColumn.rows, 3)
assert.equal(reducedColumn.columns, 2)
assert.equal(removeGradientMeshRow(mesh), null, 'the minimum two-row topology cannot be reduced')
assert.equal(removeGradientMeshColumn(mesh), null, 'the minimum two-column topology cannot be reduced')
assert.equal(removeGradientMeshRow({ ...mesh, nodes: mesh.nodes.slice(0, 3) }), null)
assert.equal(removeGradientMeshColumn({ ...mesh, nodes: mesh.nodes.slice(0, 3) }), null)

console.log('Gradient mesh topology topology validation passed')
