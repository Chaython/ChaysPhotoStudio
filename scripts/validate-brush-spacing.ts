// Headless validation of brushStampSpacing in src/editor/engine/brush-spacing.ts —
// brush engine spacing (parity line 188). Pure arc-length sampling; no canvas.
import assert from 'node:assert/strict'
import { brushStampSpacing } from '../src/editor/engine/brush-spacing'

function P(x: number, y: number) { return { x, y } }

// --- straight line: stamps at even spacing, endpoints covered ---
{
  const s = brushStampSpacing([P(0, 0), P(10, 0)], 2.5)
  assert.strictEqual(s.length, 5, 'ten units at 2.5 spacing gives five stamps')
  assert.deepStrictEqual(s.map(x => x.point.x), [0, 2.5, 5, 7.5, 10], 'stamp x positions')
  assert.deepStrictEqual(s.map(x => x.distance), [0, 2.5, 5, 7.5, 10], 'stamp distances')
  assert.ok(s.every(x => x.angle === 0), 'straight line stamps run along +x')
}

// --- spacing larger than the path: only start and end ---
{
  const s = brushStampSpacing([P(0, 0), P(10, 0)], 20)
  assert.strictEqual(s.length, 2, 'oversized spacing yields start and end only')
  assert.strictEqual(s[0].distance, 0, 'first stamp at start')
  assert.strictEqual(s[1].distance, 10, 'last stamp at the end')
}

// --- exact multiple: no duplicate end stamp ---
{
  const s = brushStampSpacing([P(0, 0), P(10, 0)], 5)
  assert.strictEqual(s.length, 3, '0,5 then the end 10 — no duplicate at 10')
  assert.deepStrictEqual(s.map(x => x.distance), [0, 5, 10], 'distance sequence')
}

// --- angles follow the segment direction on an L-shape ---
{
  const s = brushStampSpacing([P(0, 0), P(3, 0), P(3, 4)], 2)
  assert.strictEqual(s.length, 5, 'seven units at 2 spacing gives five stamps')
  assert.ok(s[0].angle === 0 && s[1].angle === 0, 'first leg stamps run along +x')
  assert.ok(Math.abs(s[2].angle - Math.PI / 2) < 1e-9, 'vertical leg tangent is 90 degrees')
  assert.deepStrictEqual(s[4].point, P(3, 4), 'last stamp is the path end')
}

// --- degenerate inputs ---
{
  assert.deepStrictEqual(brushStampSpacing([], 3), [], 'empty path yields no stamps')
  assert.deepStrictEqual(brushStampSpacing([P(2, 3)], 3), [], 'single point has zero length')
}

console.log('brush spacing: even arc-length stamps, endpoint coverage, no-duplicate end, L-shape angles and degenerate guards verified.')
