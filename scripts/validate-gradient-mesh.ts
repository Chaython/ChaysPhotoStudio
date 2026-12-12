import assert from 'node:assert/strict'
import {
  GRADIENT_MESH_TILE_SIZE,
  gradientMeshBounds,
  insertGradientMeshColumn,
  insertGradientMeshRow,
  interpolateGradientMeshCell,
  interpolateGradientMeshTriangle,
  isValidGradientMeshSpec,
  prepareGradientMeshSamples,
  removeGradientMeshColumn,
  removeGradientMeshRow,
  renderGradientMeshTile,
} from '../src/editor/engine/gradient-mesh'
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


const smoothMesh: GradientMeshSpec = {
  rows: 3, columns: 3,
  nodes: [
    { u: 0, v: 0, color: '#000000', opacity: 100 },
    { u: 0.5, v: 0, color: '#ff0000', opacity: 100 },
    { u: 1, v: 0, color: '#ffffff', opacity: 100 },
    { u: 0, v: 0.5, color: '#00ff00', opacity: 100 },
    { u: 0.5, v: 0.5, color: '#0000ff', opacity: 100 },
    { u: 1, v: 0.5, color: '#00ffff', opacity: 100 },
    { u: 0, v: 1, color: '#ffffff', opacity: 100 },
    { u: 0.5, v: 1, color: '#ff00ff', opacity: 100 },
    { u: 1, v: 1, color: '#000000', opacity: 100 },
  ],
}
assert.equal(isValidGradientMeshSpec(smoothMesh), true)
assert.equal(isValidGradientMeshSpec({ ...smoothMesh, nodes: smoothMesh.nodes.slice(0, -1) }), false,
  'malformed node counts must be rejected before rendering')
assert.equal(isValidGradientMeshSpec({ ...smoothMesh, nodes: smoothMesh.nodes.map((node, index) => index === 4 ? { ...node, u: Number.NaN } : node) }), false,
  'non-finite node positions must be rejected before rendering')
assert.equal(isValidGradientMeshSpec({ ...smoothMesh, nodes: smoothMesh.nodes.map((node, index) => index === 4 ? { ...node, color: 'not-a-color' } : node) }), false,
  'invalid node colors must be rejected before rendering')
assert.equal(isValidGradientMeshSpec({ ...smoothMesh, nodes: smoothMesh.nodes.map((node, index) => index === 4 ? { ...node, opacity: Number.NaN } : node) }), false,
  'non-finite node opacity must be rejected before rendering')
assert.deepEqual(prepareGradientMeshSamples({ ...smoothMesh, nodes: smoothMesh.nodes.slice(0, -1) }), [],
  'prepared samples must be empty for malformed mesh topology')
const preparedSmooth = prepareGradientMeshSamples(smoothMesh)
assert.equal(preparedSmooth.length, smoothMesh.nodes.length)
const smoothCenter = interpolateGradientMeshCell(smoothMesh, 0, 0, 1, 1, preparedSmooth)
assert.deepEqual(smoothCenter, interpolateGradientMeshCell(smoothMesh, 0, 0, 1, 1),
  'precomputed samples must exactly match the direct sampler')
assert.deepEqual(smoothCenter, { color: [0, 0, 255], opacity: 100 },
  'bicubic sampling must pass exactly through the mesh node at a cell corner')
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0, 0, -5, 0),
  interpolateGradientMeshCell(smoothMesh, 0, 0, 0, 0),
  'local coordinates below the cell must clamp to its edge')
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0, 0, Number.NaN, 1),
  interpolateGradientMeshCell(smoothMesh, 0, 0, 0, 1),
  'non-finite local coordinates must resolve deterministically')
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0, 0, Number.POSITIVE_INFINITY, 1),
  interpolateGradientMeshCell(smoothMesh, 0, 0, 1, 1),
  'positive infinite local coordinates must clamp to the far cell edge')
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0, 0, Number.NEGATIVE_INFINITY, 1),
  interpolateGradientMeshCell(smoothMesh, 0, 0, 0, 1),
  'negative infinite local coordinates must clamp to the near cell edge')
const damagedPrepared = preparedSmooth.map(sample => [...sample] as [number, number, number, number])
damagedPrepared[4][0] = Number.NaN
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0, 0, 1, 1, damagedPrepared), smoothCenter,
  'invalid cached samples must fall back to source node data')
assert.deepEqual(interpolateGradientMeshCell(smoothMesh, 0.5, 0, 0.5, 0.5),
  { color: [0, 0, 0], opacity: 0 },
  'fractional cell indices must be rejected instead of reading an invalid node')
const leftEdge = interpolateGradientMeshCell(smoothMesh, 0, 0, 1, 0.37)
const rightEdge = interpolateGradientMeshCell(smoothMesh, 0, 1, 0, 0.37)
assert.deepEqual(leftEdge, rightEdge, 'adjacent cells must agree exactly along their shared mesh edge')
const transparentSmooth: GradientMeshSpec = {
  rows: 2, columns: 2,
  nodes: [
    { u: 0, v: 0, color: '#0000ff', opacity: 0 },
    { u: 1, v: 0, color: '#ff0000', opacity: 100 },
    { u: 0, v: 1, color: '#00ff00', opacity: 0 },
    { u: 1, v: 1, color: '#ffffff', opacity: 100 },
  ],
}
const smoothAlpha = interpolateGradientMeshCell(transparentSmooth, 0, 0, 0.5, 0.5)
assert.equal(smoothAlpha.opacity, 50, 'bicubic sampling preserves a linear alpha ramp on a 2x2 edge-clamped mesh')
assert.ok(smoothAlpha.color[0] >= 0 && smoothAlpha.color[0] <= 255)
assert.ok(smoothAlpha.color[1] >= 0 && smoothAlpha.color[1] <= 255)
assert.ok(smoothAlpha.color[2] >= 0 && smoothAlpha.color[2] <= 255)

// ---------- bounded tile rendering ----------
const displacedMesh: GradientMeshSpec = {
  rows: 3,
  columns: 3,
  nodes: [
    { u: 0, v: 0, color: '#0000ff', opacity: 0 },
    { u: 0.52, v: 0.04, color: '#ff0000', opacity: 100 },
    { u: 1, v: 0, color: '#ffffff', opacity: 80 },
    { u: 0.03, v: 0.48, color: '#00ff00', opacity: 35 },
    { u: 0.57, v: 0.44, color: '#0000ff', opacity: 100 },
    { u: 0.96, v: 0.52, color: '#ffff00', opacity: 65 },
    { u: 0, v: 1, color: '#ffffff', opacity: 100 },
    { u: 0.48, v: 0.94, color: '#ff00ff', opacity: 70 },
    { u: 1, v: 1, color: '#000000', opacity: 100 },
  ],
}
const displacedFrame = { x: 37, y: 19, width: 600, height: 520 }
const displacedBounds = gradientMeshBounds(displacedMesh, displacedFrame)
assert.deepEqual(displacedBounds, { left: 37, top: 19, right: 637, bottom: 539 },
  'mesh bounds must use document-space node positions')
assert.equal(GRADIENT_MESH_TILE_SIZE, 512)

const regionWidth = 700
const regionHeight = 600
const fullMeshPixels = new Uint8ClampedArray(regionWidth * regionHeight * 4)
assert.equal(renderGradientMeshTile(
  displacedMesh,
  displacedFrame,
  { x: 0, y: 0, width: regionWidth, height: regionHeight },
  fullMeshPixels,
), true, 'a valid mesh region must render')

const tiledMeshPixels = new Uint8ClampedArray(regionWidth * regionHeight * 4)
const tileSize = 128
for (let tileY = 0; tileY < regionHeight; tileY += tileSize) {
  const tileHeight = Math.min(tileSize, regionHeight - tileY)
  for (let tileX = 0; tileX < regionWidth; tileX += tileSize) {
    const tileWidth = Math.min(tileSize, regionWidth - tileX)
    const tilePixels = new Uint8ClampedArray(tileWidth * tileHeight * 4)
    assert.equal(renderGradientMeshTile(
      displacedMesh,
      displacedFrame,
      { x: tileX, y: tileY, width: tileWidth, height: tileHeight },
      tilePixels,
    ), true, 'every bounded mesh tile must render')
    for (let y = 0; y < tileHeight; y++) {
      const sourceStart = y * tileWidth * 4
      const targetStart = ((tileY + y) * regionWidth + tileX) * 4
      tiledMeshPixels.set(
        tilePixels.subarray(sourceStart, sourceStart + tileWidth * 4),
        targetStart,
      )
    }
  }
}
assert.deepEqual(tiledMeshPixels, fullMeshPixels,
  'tiled and single-region mesh rendering must be byte-for-byte equivalent')
assert.ok(Array.from(fullMeshPixels).some((value, index) => index % 4 === 3 && value === 0),
  'transparent mesh nodes must retain fully transparent pixels')
assert.ok(Array.from(fullMeshPixels).some((value, index) => index % 4 === 3 && value > 0),
  'opaque mesh regions must retain visible pixels')

const staleTile = new Uint8ClampedArray(16).fill(255)
assert.equal(renderGradientMeshTile(
  displacedMesh,
  displacedFrame,
  { x: 1000, y: 1000, width: 2, height: 2 },
  staleTile,
), true)
assert.deepEqual(Array.from(staleTile), new Array(16).fill(0),
  'reused tile buffers must be cleared before rendering')

const invalidBuffer = new Uint8ClampedArray(3).fill(7)
assert.equal(renderGradientMeshTile(
  displacedMesh,
  displacedFrame,
  { x: 0, y: 0, width: 2, height: 2 },
  invalidBuffer,
), false)
assert.deepEqual(Array.from(invalidBuffer), [7, 7, 7],
  'invalid target buffers must be rejected without writes')

const malformedBuffer = new Uint8ClampedArray(16).fill(7)
assert.equal(renderGradientMeshTile(
  { ...displacedMesh, nodes: displacedMesh.nodes.slice(0, -1) },
  displacedFrame,
  { x: 0, y: 0, width: 2, height: 2 },
  malformedBuffer,
), false)
assert.deepEqual(Array.from(malformedBuffer), new Array(16).fill(7),
  'malformed meshes must be rejected without writes')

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
  { u: 0, v: 0.5, color: '#ff0000', opacity: 20 },
  { u: 1, v: 0.5, color: '#8e8eff', opacity: 90 },
])
const midpointCases: GradientMeshSpec = {
  rows: 2, columns: 2,
  nodes: [
    { u: 0, v: 0, color: '#000000', opacity: 0 },
    { u: 1, v: 0, color: '#ff0000', opacity: 40 },
    { u: 0, v: 1, color: '#ffffff', opacity: 100 },
    { u: 1, v: 1, color: '#0000ff', opacity: 80 },
  ],
}
const midpointRow = insertGradientMeshRow(midpointCases)
assert.ok(midpointRow)
assert.deepEqual(midpointRow.nodes.slice(2, 4).map(({ u, v, color }) => ({ u, v, color })), [
  { u: 0, v: 0.5, color: '#ffffff' },
  { u: 1, v: 0.5, color: '#5500aa' },
], 'midpoint interpolation must use premultiplied alpha for transparent and translucent endpoints')
assert.ok(Math.abs(midpointRow.nodes[2].opacity - 50) < 1e-9)
assert.ok(Math.abs(midpointRow.nodes[3].opacity - 60) < 1e-9,
  'midpoint opacity must average translucent endpoint alpha within floating-point tolerance')
assert.equal(mesh.rows, 2, 'insertion must not mutate the source mesh')

const selectedTopRow = insertGradientMeshRow(smoothMesh, 0)
assert.ok(selectedTopRow)
assert.equal(selectedTopRow.rows, 4)
assert.deepEqual(selectedTopRow.nodes.slice(3, 6).map(node => [node.u, node.v]),
  [[0, 0.25], [0.5, 0.25], [1, 0.25]],
  'selected row interval zero must split the top pair, not the center pair')
const selectedRightColumn = insertGradientMeshColumn(smoothMesh, 1)
assert.ok(selectedRightColumn)
assert.equal(selectedRightColumn.columns, 4)
assert.deepEqual(selectedRightColumn.nodes.slice(2, 4).map(node => [node.u, node.v]),
  [[0.75, 0], [1, 0]],
  'selected column interval one must split the right pair')
assert.equal(insertGradientMeshRow(smoothMesh, -1), null, 'negative row intervals must be rejected')
assert.equal(insertGradientMeshRow(smoothMesh, 2), null, 'out-of-range row intervals must be rejected')
assert.equal(insertGradientMeshColumn(smoothMesh, 1.5), null, 'fractional column intervals must be rejected')
assert.equal(insertGradientMeshRow({ ...smoothMesh, rows: 2.5 }), null, 'fractional row counts must be rejected')
assert.equal(insertGradientMeshColumn({ ...smoothMesh, columns: 3.5 }), null, 'fractional column counts must be rejected')
assert.equal(removeGradientMeshRow({ ...smoothMesh, rows: 2.5 }), null, 'row removal must reject fractional topology')
assert.equal(removeGradientMeshColumn({ ...smoothMesh, columns: 3.5 }), null, 'column removal must reject fractional topology')

const column = insertGradientMeshColumn(mesh)
assert.ok(column)
assert.equal(column.rows, 2)
assert.equal(column.columns, 3)
assert.equal(column.nodes.length, 6)
assert.deepEqual(column.nodes[1], { u: 0.5, v: 0, color: '#ffffff', opacity: 50 })
assert.deepEqual(
  { u: column.nodes[4].u, v: column.nodes[4].v, color: column.nodes[4].color },
  { u: 0.5, v: 1, color: '#5500aa' },
)
assert.ok(Math.abs(column.nodes[4].opacity - 60) < 1e-9,
  'column midpoint opacity must average translucent endpoint alpha within floating-point tolerance')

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
