// Headless validation of the plugin-side liquify mesh math in
// src/editor/plugins/gimp-liquify.ts (createLiquifyMesh, getVertexAt,
// getMeshBounds). The image-ops/liquify.ts mesh helpers are covered by
// validate-liquify-mesh.ts.
import assert from 'node:assert/strict'
import { createLiquifyMesh, getVertexAt, getMeshBounds, saveMeshState, restoreMeshState, resetMesh } from '../src/editor/plugins/gimp-liquify'
import type { LiquifyMesh } from '../src/editor/plugins/gimp-liquify'

// createLiquifyMesh builds a (cols x rows) grid of x/y/u/v vertices.
{
  const mesh = createLiquifyMesh(32, 32, 16)
  assert.strictEqual(mesh.width, 32, 'width')
  assert.strictEqual(mesh.spacing, 16, 'spacing')
  // cols = floor(32/16)+1 = 3, rows = 3 -> 9 vertices * 4 = 36 floats.
  assert.strictEqual(mesh.vertices.length, 36, 'vertex float count')
  assert.strictEqual(mesh.vertices[0], 0, 'first vertex x')
  assert.strictEqual(mesh.vertices[1], 0, 'first vertex y')
  assert.strictEqual(mesh.vertices[32], 32, 'last vertex x')
  assert.strictEqual(mesh.vertices[33], 32, 'last vertex y')
}

// getVertexAt rounds x/y to the grid; out-of-range returns null.
{
  const mesh = createLiquifyMesh(32, 32, 16)
  assert.strictEqual(getVertexAt(mesh, 0, 0), 0, 'origin vertex')
  assert.strictEqual(getVertexAt(mesh, 16, 16), 17, 'mid vertex (row*spacing+col)')
  assert.strictEqual(getVertexAt(mesh, 100, 100), null, 'out of range is null')
}

// getMeshBounds spans the full grid extent.
{
  const mesh = createLiquifyMesh(32, 32, 16)
  assert.deepStrictEqual(getMeshBounds(mesh), { minX: 0, minY: 0, maxX: 32, maxY: 32 }, 'bounds')
}

// Mesh state round-trips: save/restore and reset behave on a mutated mesh.
{
  const mesh = createLiquifyMesh(64, 64, 16)
  const before = saveMeshState(mesh)
  mesh.vertices[0] = 999
  restoreMeshState(mesh, before)
  assert.strictEqual(mesh.vertices[0], before[0], 'restoreMeshState puts the vertex back')
  mesh.vertices[0] = -123
  resetMesh(mesh)
  assert.strictEqual(mesh.vertices[0], mesh.originalVertices[0], 'resetMesh restores the original vertex')
}

console.log('gimp-liquify: createLiquifyMesh grid, getVertexAt lookup, getMeshBounds extent and mesh state round-trips verified.')