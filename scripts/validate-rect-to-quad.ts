// Headless validation of mapRectPointToQuad (src/editor/image-ops/transform.ts)
// — maps a point from a source rectangle into a destination quad via a solved
// homography (used by quad/perspective transforms). Pure, deterministic.
import assert from 'node:assert/strict'
import { mapRectPointToQuad } from '../src/editor/image-ops/transform'

function near(a: { x: number; y: number }, x: number, y: number): boolean {
  return Math.abs(a.x - x) < 1e-9 && Math.abs(a.y - y) < 1e-9
}

// Identity: rect equal to the quad maps a point to itself.
{
  const rect = { x: 0, y: 0, w: 10, h: 10 }
  const quad = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  assert.ok(near(mapRectPointToQuad({ x: 5, y: 5 }, rect, quad), 5, 5), 'identity rect->quad maps a point to itself')
}

// Translation: a quad shifted by (+5,+5) shifts the mapped point.
{
  const rect = { x: 0, y: 0, w: 10, h: 10 }
  const quad = [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }]
  assert.ok(near(mapRectPointToQuad({ x: 0, y: 0 }, rect, quad), 5, 5), 'rect origin maps to the shifted quad origin')
  assert.ok(near(mapRectPointToQuad({ x: 10, y: 10 }, rect, quad), 15, 15), 'rect corner maps to the shifted quad corner')
}

// Uniform 2x scale: a doubled quad scales the mapped point.
{
  const rect = { x: 0, y: 0, w: 10, h: 10 }
  const quad = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]
  assert.ok(near(mapRectPointToQuad({ x: 5, y: 5 }, rect, quad), 10, 10), 'scale-by-2 maps (5,5) to (10,10)')
}

console.log('mapRectPointToQuad: identity, translation, and uniform-scale rect->quad mappings verified.')
