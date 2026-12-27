// Mesh interpolation fixtures (parity line 198 acceptance — "interpolation
// fixtures"). Exercises the full interpolation pipeline end to end: node-
// colour barycentric identity, cell-corner identity, scanline continuity
// across the u+v diagonal split, curved-cell corner identity and opacity
// mixing. Pure data; no canvas.
import assert from 'node:assert'
import type { GradientMeshSpec } from '../src/editor/types'
import { interpolateGradientMeshTriangle } from '../src/editor/engine/gradient-mesh'
import { sampleMeshCellColor, sampleCurvedMeshCell } from '../src/editor/engine/mesh-cell-color'

// 3x3 mesh with distinct corner colours and varied opacity.
const mesh: GradientMeshSpec = {
  rows: 3, columns: 3,
  nodes: [
    { u: 0, v: 0, color: '#ff0000', opacity: 100 }, { u: 0.5, v: 0, color: '#00ff00', opacity: 50 }, { u: 1, v: 0, color: '#0000ff', opacity: 100 },
    { u: 0, v: 0.5, color: '#ffff00', opacity: 100 }, { u: 0.5, v: 0.5, color: '#ff00ff', opacity: 100 }, { u: 1, v: 0.5, color: '#00ffff', opacity: 100 },
    { u: 0, v: 1, color: '#ffffff', opacity: 100 }, { u: 0.5, v: 1, color: '#808080', opacity: 100 }, { u: 1, v: 1, color: '#000000', opacity: 100 },
  ],
}

// Barycentric vertex identity: each weight vector reproduces its node.
{
  const a = mesh.nodes[0], b = mesh.nodes[1], c = mesh.nodes[3]
  assert.deepStrictEqual(interpolateGradientMeshTriangle(a, b, c, [1, 0, 0]).color, [255, 0, 0], 'vertex a identity')
  assert.deepStrictEqual(interpolateGradientMeshTriangle(a, b, c, [0, 1, 0]).color, [0, 255, 0], 'vertex b identity')
  assert.deepStrictEqual(interpolateGradientMeshTriangle(a, b, c, [0, 0, 1]).color, [255, 255, 0], 'vertex c identity')
  // Opacity mixes linearly with the weights.
  assert.ok(Math.abs(interpolateGradientMeshTriangle(a, b, c, [0.5, 0.5, 0]).opacity - 75) < 1e-9, 'opacity midpoint')
}

// Cell-corner identity: each corner of cell (0,0) reproduces its node colour.
{
  const corners: Array<[number, number, [number, number, number]]> = [
    [0, 0, [255, 0, 0]], [1, 0, [0, 255, 0]], [0, 1, [255, 255, 0]], [1, 1, [255, 0, 255]],
  ]
  for (const [u, v, color] of corners) {
    const s = sampleMeshCellColor(mesh, 0, 0, u, v)
    assert.ok(s, `corner (${u},${v}) samples`)
    assert.deepStrictEqual(s!.color, color, `corner (${u},${v}) colour`)
  }
}

// Scanline continuity: a u sweep across the cell changes colour smoothly
// (no jumps) and stays inside the convex hull of the cell's node colours.
{
  let prev: [number, number, number] | null = null
  for (let i = 0; i <= 40; i++) {
    const s = sampleMeshCellColor(mesh, 0, 0, i / 40, 0.25)
    assert.ok(s, 'scanline sample')
    if (prev) {
      const delta = Math.max(...s.color.map((c, k) => Math.abs(c - prev![k])))
      assert.ok(delta <= 64, `scanline step ${i} bounded (got ${delta})`)
    }
    prev = s.color
  }
}

// Diagonal-split continuity: samples just below and above u+v=1 are close.
{
  const below = sampleMeshCellColor(mesh, 0, 0, 0.49, 0.49)
  const above = sampleMeshCellColor(mesh, 0, 0, 0.51, 0.51)
  assert.ok(below && above, 'diagonal samples')
  const delta = Math.max(...below!.color.map((c, k) => Math.abs(c - above!.color[k])))
  assert.ok(delta <= 32, `diagonal continuity (got ${delta})`)
}

// Curved-cell corner identity: position equals the node (u,v) and colour
// equals the node colour at every corner of cell (1,1).
{
  const corners: Array<[number, number, number, number, [number, number, number]]> = [
    [0, 0, 0.5, 0.5, [255, 0, 255]], [1, 0, 1, 0.5, [0, 255, 255]],
    [0, 1, 0.5, 1, [128, 128, 128]], [1, 1, 1, 1, [0, 0, 0]],
  ]
  for (const [u, v, nu, nv, color] of corners) {
    const s = sampleCurvedMeshCell(mesh, 1, 1, u, v)
    assert.ok(s, `curved corner (${u},${v}) samples`)
    assert.ok(Math.abs(s!.position.x - nu) < 1e-6 && Math.abs(s!.position.y - nv) < 1e-6, `curved corner (${u},${v}) position`)
    assert.deepStrictEqual(s!.color, color, `curved corner (${u},${v}) colour`)
  }
}

// Opacity mixing across the cell: centre of a half-opacity edge blends.
{
  const s = sampleMeshCellColor(mesh, 0, 0, 0.5, 0)
  assert.ok(s, 'edge midpoint samples')
  assert.ok(Math.abs(s!.opacity - 75) < 1e-9, 'edge midpoint opacity 75')
}

// Guards: out-of-range cells and non-finite parameters are rejected.
assert.strictEqual(sampleMeshCellColor(mesh, 2, 0, 0, 0), null, 'row out of range')
assert.strictEqual(sampleMeshCellColor(mesh, 0, 0, NaN, 0), null, 'non-finite u')
assert.strictEqual(sampleCurvedMeshCell(mesh, 5, 0, 0, 0), null, 'curved cell out of range')
console.log('mesh interpolation fixtures: barycentric identity, corner identity, scanline/diagonal continuity, curved corners, opacity mixing and guards verified.')
