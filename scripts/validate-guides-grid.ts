// Headless validation of the guide-layout helpers in
// src/editor/plugins/gimp-guides-grid.ts (createRuleOfThirdsGuides,
// createCenterGuides, createGoldenRatioGuides). They read manager.canvasSize
// and call manager.addGuide, so a mock GuideManager suffices. validate-guides.ts
// covers the separate engine/guides.ts screen/snap geometry.
import assert from 'node:assert/strict'
import { createRuleOfThirdsGuides, createCenterGuides, createGoldenRatioGuides, GuideManager, createGuidesFromSelection } from '../src/editor/plugins/gimp-guides-grid'

const mgr = (width: number, height: number) => ({
  canvasSize: { width, height },
  addGuide: (orientation: string, position: number, opts: Record<string, unknown>) => ({ orientation, position, ...opts }),
}) as unknown as import('../src/editor/plugins/gimp-guides-grid').GuideManager

// Rule of thirds: verticals at w/3 and 2w/3, horizontals at h/3 and 2h/3.
{
  const guides = createRuleOfThirdsGuides(mgr(900, 600))
  assert.deepStrictEqual(guides.map(g => g.position), [300, 600, 200, 400], 'thirds positions')
  assert.deepStrictEqual(guides.map(g => g.orientation), ['vertical', 'vertical', 'horizontal', 'horizontal'], 'thirds orientations')
}

// Center guides: one vertical and one horizontal through the middle.
{
  const guides = createCenterGuides(mgr(900, 600))
  assert.deepStrictEqual(guides.map(g => [g.orientation, g.position]), [['vertical', 450], ['horizontal', 300]], 'center positions')
}

// Golden ratio: eight guides at width/phi, width-width/phi, width/phi^2, ...
{
  const phi = 1.618033988749895
  const guides = createGoldenRatioGuides(mgr(900, 600))
  assert.strictEqual(guides.length, 8, 'eight golden guides')
  assert.ok(Math.abs(guides[0].position - 900 / phi) < 1e-6, 'first vertical at width/phi')
  assert.ok(Math.abs(guides[2].position - 900 / (phi * phi)) < 1e-6, 'third vertical at width/phi^2')
}


// Real GuideManager: addGuide clamps to the canvas and applies defaults.
{
  const m = new GuideManager()
  m.setCanvasSize(800, 600)
  const below = m.addGuide('vertical', -50)
  const above = m.addGuide('vertical', 900)
  const hOver = m.addGuide('horizontal', 700)
  assert.strictEqual(below.position, 0, 'negative vertical clamps to 0')
  assert.strictEqual(above.position, 800, 'oversized vertical clamps to width')
  assert.strictEqual(hOver.position, 600, 'oversized horizontal clamps to height')
  assert.strictEqual(below.color, '#00ffff', 'default colour')
  assert.strictEqual(below.visible, true, 'default visibility')
  assert.strictEqual(below.locked, false, 'default lock')
}

// moveGuide clamps, locked guides refuse, unknown ids refuse.
{
  const m = new GuideManager()
  m.setCanvasSize(800, 600)
  const free = m.addGuide('vertical', 100)
  assert.strictEqual(m.moveGuide(free.id, 900), true, 'moving succeeds')
  assert.strictEqual(m.getGuides().find(g => g.id === free.id)!.position, 800, 'move clamps to width')
  const locked = m.addGuide('vertical', 100, { locked: true })
  assert.strictEqual(m.moveGuide(locked.id, 200), false, 'locked guides refuse moves')
  assert.strictEqual(m.moveGuide('nope', 10), false, 'unknown ids refuse')
}

// Visibility/lock toggles, the visible filter, clear and grid copy semantics.
{
  const m = new GuideManager()
  m.setCanvasSize(800, 600)
  const a = m.addGuide('vertical', 100)
  const b = m.addGuide('vertical', 200)
  assert.strictEqual(m.setGuideVisibility(a.id, false), true, 'visibility toggles')
  assert.strictEqual(m.getVisibleGuides().length, 1, 'hidden guide filtered')
  assert.strictEqual(m.setGuideLock(b.id, true), true, 'lock toggles')
  assert.strictEqual(m.getGuides().find(g => g.id === b.id)!.locked, true, 'lock stored')
  assert.strictEqual(m.setGuideVisibility('nope', true), false, 'unknown id refuses visibility')
  m.clearGuides()
  assert.strictEqual(m.getGuides().length, 0, 'clear empties the manager')
  m.setGrid({ spacingX: 25, snapToGrid: false })
  const grid = m.getGrid()
  assert.strictEqual(grid.spacingX, 25, 'merged spacing')
  assert.strictEqual(grid.spacingY, 50, 'untouched field keeps its default')
  grid.spacingX = 999
  assert.strictEqual(m.getGrid().spacingX, 25, 'getGrid returns a copy')
}

// createGuidesFromSelection places edge and centre guides from bounds.
{
  const m = new GuideManager()
  m.setCanvasSize(1000, 1000)
  const bounds = { x: 10, y: 20, width: 100, height: 50 }
  const all = createGuidesFromSelection(m, bounds, { center: true })
  assert.strictEqual(all.length, 6, 'four edges plus two centers')
  const pos = (o: string, l: string) => all.find(g => g.orientation === o && g.label === l)!.position
  assert.strictEqual(pos('vertical', 'Left'), 10, 'left edge')
  assert.strictEqual(pos('vertical', 'Right'), 110, 'right edge')
  assert.strictEqual(pos('horizontal', 'Top'), 20, 'top edge')
  assert.strictEqual(pos('horizontal', 'Bottom'), 70, 'bottom edge')
  assert.strictEqual(pos('vertical', 'Center X'), 60, 'center X')
  assert.strictEqual(pos('horizontal', 'Center Y'), 45, 'center Y')
  const noEdges = createGuidesFromSelection(new GuideManager(), bounds, { edges: false, center: true })
  assert.strictEqual(noEdges.length, 2, 'edges:false keeps only centers')
}
console.log('gimp-guides-grid: thirds/center/golden positions via mock manager, plus real-manager clamping/state and selection guides verified.')