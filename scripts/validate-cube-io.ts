import assert from 'node:assert'
import { exportCubeLut1D, exportCubeLut3D } from '../src/editor/image-ops/cube-io'
import { parseCubeFile, createIdentityLut } from '../src/editor/plugins/gimp-lut'
import type { Lut1D, Lut3D } from '../src/editor/plugins/gimp-lut'

// 1-D shaper section: size 4, RGBA rows; round-trips through parseCubeFile.
{
  const lut: Lut1D = { size: 4, data: Float32Array.from([
    0.25, 0.5, 0.75, 1,  0.5, 0.25, 0, 1,  1, 0.5, 0.25, 1,  0, 1, 0.5, 1,
  ]) }
  const text = exportCubeLut1D(lut, { title: 'Shaper', fields: { LOOK_NAME: 'Test Look' } })
  assert.ok(text.includes('LUT_1D_SIZE 4'), '1-D size line')
  assert.ok(text.includes('TITLE "Shaper"'), '1-D title line')
  assert.ok(text.includes('LOOK_NAME "Test Look"'), '1-D metadata field line')
  const back = parseCubeFile(text) as Lut1D
  assert.strictEqual(back.size, 4, '1-D round-trip size')
  assert.ok(Array.from(back.data).every((v, i) => Math.abs(v - lut.data[i]) < 1e-6), '1-D round-trip data')
}
// 3-D export with metadata: identity LUT plus domain and extra fields.
{
  const lut = createIdentityLut(2)
  const text = exportCubeLut3D(lut, { domainMin: [0, 0, 0], domainMax: [1, 1, 1], fields: { COPYRIGHT: 'ACME' } })
  assert.ok(text.includes('LUT_3D_SIZE 2'), '3-D size line')
  assert.ok(text.includes('DOMAIN_MIN 0 0 0'), '3-D domain line')
  assert.ok(text.includes('COPYRIGHT "ACME"'), '3-D metadata field line')
  const back = parseCubeFile(text) as Lut3D
  assert.strictEqual(back.size, 2, '3-D round-trip size')
  assert.deepStrictEqual(back.domainMin, [0, 0, 0], '3-D round-trip domain min')
  assert.ok(Array.from(back.data).every((v, i) => Math.abs(v - lut.data[i]) < 1e-6), '3-D round-trip data')
}
console.log('cube io: 1-D/3-D .cube export with metadata and parser round trips verified.')
