// Headless validation of the pure guides/rulers geometry helpers in
// src/editor/engine/guides.ts: docToScreen (doc->screen), hitGuide (nearest
// guide within a screen threshold), snapToGuides (snap a doc point to nearby
// guides), and gridStep (fixed or zoom-adaptive grid step). All pure.
import assert from 'node:assert/strict'
import { docToScreen, hitGuide, snapToGuides, gridStep, RULER_W } from '../src/editor/engine/guides'
import type { Guide, ViewportState } from '../src/editor/types'

function view(zoom: number, panX = 0, panY = 0): ViewportState { return { zoom, panX, panY } }
function doc(guides: Guide[]): any { return { guides } }

// docToScreen: screen = pan + doc * zoom.
{
  const p = docToScreen(view(2, 10, 20), 5, 5)
  assert.strictEqual(p.x, 20, 'doc x 5 at zoom 2 pan 10 -> screen 20')
  assert.strictEqual(p.y, 30, 'doc y 5 at zoom 2 pan 20 -> screen 30')
}

// hitGuide: the nearest guide within the threshold wins; far/empty -> null.
{
  const guides: Guide[] = [
    { id: 'h', orientation: 'h', pos: 50 },
    { id: 'v', orientation: 'v', pos: 30 },
  ]
  const d = doc(guides)
  const v = view(1)
  assert.strictEqual(hitGuide(d, v, 10, 50, 5)?.id, 'h', 'a point on the horizontal guide hits it')
  assert.strictEqual(hitGuide(d, v, 30, 10, 5)?.id, 'v', 'a point on the vertical guide hits it')
  assert.strictEqual(hitGuide(d, v, 500, 500, 5), null, 'a far point hits nothing')
  assert.strictEqual(hitGuide(doc([]), v, 0, 0, 5), null, 'an empty guide list hits nothing')
}

// snapToGuides: a doc point within the screen threshold snaps to each guide axis.
{
  const guides: Guide[] = [
    { id: 'gv', orientation: 'v', pos: 40 },
    { id: 'gh', orientation: 'h', pos: 60 },
  ]
  const d = doc(guides)
  const v = view(1)
  const near = snapToGuides(d, v, 42, 61, 6)
  assert.strictEqual(near.x, 40, 'x snaps to the vertical guide at 40')
  assert.strictEqual(near.y, 60, 'y snaps to the horizontal guide at 60')
  assert.ok(near.snappedX && near.snappedY, 'both axes report snapping')
  const far = snapToGuides(d, v, 100, 100, 6)
  assert.strictEqual(far.x, 100, 'a far point keeps its x')
  assert.ok(!far.snappedX && !far.snappedY, 'a far point snaps nothing')
}

// gridStep: a positive gridSize is used as-is; otherwise the first step whose
// screen size reaches 64 px, falling back to the largest step at low zoom.
{
  assert.strictEqual(gridStep(view(1), 25), 25, 'a fixed gridSize is used directly')
  assert.strictEqual(gridStep(view(1), 0), 64, 'at zoom 1 the first >=64px step is 64')
  assert.strictEqual(gridStep(view(0.5), 0), 200, 'at zoom 0.5 the first >=64px step is 200')
  assert.strictEqual(gridStep(view(0.05), 0), 1000, 'at very low zoom the largest step wins')
}

// The ruler strip is a fixed 18 px wide in screen space.
assert.strictEqual(RULER_W, 18, 'ruler strip width')

console.log('guides: docToScreen, hitGuide, snapToGuides, gridStep and RULER_W verified.')
