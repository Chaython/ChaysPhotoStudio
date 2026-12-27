// Headless validation of sampleTextureTile in src/editor/engine/texture-tile.ts —
// layer-effect texture sampling (parity line 184). Pure math; no canvas.
import assert from 'node:assert/strict'
import { sampleTextureTile, type Texel } from '../src/editor/engine/texture-tile'

function t(r: number, g: number, b: number, a = 255): Texel { return { r, g, b, a } }

// --- 2x2 tile samples its texels ---
{
  const tile = [t(10, 0, 0), t(0, 10, 0), t(0, 0, 10), t(255, 255, 0)]
  assert.deepStrictEqual(sampleTextureTile(tile, 2, 2, 0, 0), t(10, 0, 0))
  assert.deepStrictEqual(sampleTextureTile(tile, 2, 2, 1, 0), t(0, 10, 0))
  assert.deepStrictEqual(sampleTextureTile(tile, 2, 2, 1, 1), t(255, 255, 0))
}

// --- coordinates wrap modulo the tile ---
{
  const tile = [t(1, 2, 3)]
  assert.deepStrictEqual(sampleTextureTile(tile, 1, 1, 3, 5), t(1, 2, 3), 'wraps to the single texel')
}

// --- scale enlarges the texture ---
{
  const tile = [t(200, 0, 0), t(0, 200, 0)]
  assert.deepStrictEqual(sampleTextureTile(tile, 2, 1, 0, 0, 2), t(200, 0, 0), 'scale 2 keeps first texel at x=0')
  assert.deepStrictEqual(sampleTextureTile(tile, 2, 1, 2, 0, 2), t(0, 200, 0), 'scale 2 reaches second texel at x=2')
}

// --- empty tile yields transparent ---
assert.deepStrictEqual(sampleTextureTile([], 0, 0, 0, 0), { r: 0, g: 0, b: 0, a: 0 })

console.log('texture tile: texel sampling, wrapping, scaling and empty guards verified.')
