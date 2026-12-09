import assert from 'node:assert/strict'
import {
  renderGradientMeshPixels,
  renderGradientMeshTile,
  sampleGradientMesh,
  validateGradientMesh,
} from '../src/editor/engine/gradient-mesh'

const mesh = {
  rows: 2,
  columns: 2,
  nodes: [
    { color: '#ff0000' }, { color: '#00ff00' },
    { color: '#0000ff' }, { color: '#ffffff' },
  ],
}
validateGradientMesh(mesh)
assert.equal(sampleGradientMesh(mesh, 0, 0), '#ff0000', 'top-left node remains exact')
assert.equal(sampleGradientMesh(mesh, 1, 0), '#00ff00', 'top-right node remains exact')
assert.equal(sampleGradientMesh(mesh, 0, 1), '#0000ff', 'bottom-left node remains exact')
assert.equal(sampleGradientMesh(mesh, 1, 1), '#ffffff', 'bottom-right node remains exact')
assert.equal(sampleGradientMesh(mesh, -1, 0), '#ff0000', 'sampling clamps outside the mesh')
assert.equal(sampleGradientMesh(mesh, 2, 1), '#ffffff', 'sampling clamps beyond the right edge')

const pixels = renderGradientMeshPixels(mesh, 3, 3)
assert.equal(pixels.length, 3 * 3 * 4, 'mesh rasterization returns RGBA pixels')
assert.deepEqual([...pixels.slice(0, 4)], [255, 0, 0, 255], 'raster top-left matches node color')
assert.deepEqual([...pixels.slice(8, 12)], [0, 255, 0, 255], 'raster top-right matches node color')
assert.deepEqual([...pixels.slice(24, 28)], [0, 0, 255, 255], 'raster bottom-left matches node color')
assert.deepEqual([...pixels.slice(32, 36)], [255, 255, 255, 255], 'raster bottom-right matches node color')
const tilePixels = renderGradientMeshTile(mesh, 3, 3, 1, 1, 2, 2)
assert.deepEqual([...tilePixels], [
  ...pixels.slice((1 * 3 + 1) * 4, (1 * 3 + 2) * 4),
  ...pixels.slice((1 * 3 + 2) * 4, (1 * 3 + 3) * 4),
  ...pixels.slice((2 * 3 + 1) * 4, (2 * 3 + 2) * 4),
  ...pixels.slice((2 * 3 + 2) * 4, (2 * 3 + 3) * 4),
], 'bounded tile rendering matches the corresponding full-raster region')

assert.throws(() => validateGradientMesh({ ...mesh, rows: 1 }), /between 2 and 32/)
assert.throws(() => validateGradientMesh({ ...mesh, nodes: mesh.nodes.slice(0, 3) }), /node count/)
assert.throws(() => validateGradientMesh({ ...mesh, nodes: [{ color: 'red' }, ...mesh.nodes.slice(1)] }), /Invalid gradient mesh color/)

console.log('Gradient mesh validation, linear-light interpolation and RGBA rasterization validated')
