// Headless validation of the text preset constants in
// src/editor/plugins/gimp-text-tools.ts (TEXT_ON_PATH_PRESETS, TEXT_WARP_PRESETS).
// Pure data; the engine text-on-path rendering is covered by validate-text-on-path.ts.
import assert from 'node:assert/strict'
import { TEXT_ON_PATH_PRESETS, TEXT_WARP_PRESETS } from '../src/editor/plugins/gimp-text-tools'

// Six text-on-path presets covering circle/arc/wave/spiral placements.
{
  assert.strictEqual(TEXT_ON_PATH_PRESETS.length, 6, 'six on-path presets')
  assert.deepStrictEqual(TEXT_ON_PATH_PRESETS.map(p => p.name), ['Circle Top', 'Circle Bottom', 'Arc Up', 'Arc Down', 'Wave', 'Spiral'], 'on-path names')
  assert.strictEqual(TEXT_ON_PATH_PRESETS[0].path, 'circle', 'Circle Top uses a circle path')
}

// Thirteen warp presets; arc/arc-lower differ only in bend sign, wave uses distortions.
{
  assert.strictEqual(Object.keys(TEXT_WARP_PRESETS).length, 13, 'thirteen warp presets')
  assert.strictEqual(TEXT_WARP_PRESETS['arc'].bend, 50, 'arc bend')
  assert.strictEqual(TEXT_WARP_PRESETS['arc-lower'].bend, -50, 'arc-lower bend is negative')
  assert.strictEqual(TEXT_WARP_PRESETS['wave'].horizontalDistortion, 50, 'wave horizontal distortion')
  assert.strictEqual(TEXT_WARP_PRESETS['arch'].type, 'arch', 'arch type')
  assert.strictEqual(TEXT_WARP_PRESETS['twist'].type, 'twist', 'twist type')
}

console.log('text-tools: TEXT_ON_PATH_PRESETS and TEXT_WARP_PRESETS preset tables verified.')