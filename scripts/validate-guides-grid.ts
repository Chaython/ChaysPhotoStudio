// Headless validation of the guide-layout helpers in
// src/editor/plugins/gimp-guides-grid.ts (createRuleOfThirdsGuides,
// createCenterGuides, createGoldenRatioGuides). They read manager.canvasSize
// and call manager.addGuide, so a mock GuideManager suffices. validate-guides.ts
// covers the separate engine/guides.ts screen/snap geometry.
import assert from 'node:assert/strict'
import { createRuleOfThirdsGuides, createCenterGuides, createGoldenRatioGuides } from '../src/editor/plugins/gimp-guides-grid'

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

console.log('gimp-guides-grid: rule-of-thirds, center, and golden-ratio guide positions verified via a mock GuideManager.')