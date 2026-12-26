// Headless validation of getSkyFromLibrary in src/editor/plugins/gimp-sky-replacement.ts.
// A pure lookup into the SKY_LIBRARY table; generateProceduralSky is canvas-bound.
import assert from 'node:assert/strict'
import { getSkyFromLibrary } from '../src/editor/plugins/gimp-sky-replacement'

// Known keys resolve to their library entry with name, tags, and timeOfDay.
{
  const sunset = getSkyFromLibrary('sunset')
  assert.strictEqual(sunset?.name, 'Sunset', 'sunset name')
  assert.deepStrictEqual(sunset?.tags, ['orange', 'red', 'sunset'], 'sunset tags')
  assert.strictEqual(sunset?.timeOfDay, 'sunset', 'sunset timeOfDay')
  const night = getSkyFromLibrary('starry-night')
  assert.strictEqual(night?.timeOfDay, 'night', 'starry-night timeOfDay')
}

// An unknown key resolves to null.
assert.strictEqual(getSkyFromLibrary('nope'), null, 'unknown key is null')

console.log('sky-replacement: getSkyFromLibrary library lookup and null for unknown keys verified.')