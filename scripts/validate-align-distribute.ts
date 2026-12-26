// Headless validation of the align helpers in
// src/editor/plugins/gimp-align-distribute.ts. The align* wrappers feed
// alignAndDistribute with selection-relative bounds (the default
// relativeTo), so alignment deltas are exact coordinate math. The module's
// utils/canvas import is headless-safe.
import assert from 'node:assert/strict'
import { alignLeft, alignRight, alignCenter, alignTop, alignMiddle, alignBottom } from '../src/editor/plugins/gimp-align-distribute'

interface T { id: string; x: number; y: number; width: number; height: number; selected: boolean }
const t = (id: string, x: number, y: number, w: number, h: number): T => ({ id, x, y, width: w, height: h, selected: true })

// Three selected boxes: A(10,10,20x20), B(50,30,30x30), C(0,0,10x10).
// Selection bounds: left 0, top 0, right 80, bottom 60, centerX 40, centerY 30.
const boxes = () => [t('a', 10, 10, 20, 20), t('b', 50, 30, 30, 30), t('c', 0, 0, 10, 10)]
const pos = (r: { targets: T[] }, id: string) => { const x = r.targets.find(v => v.id === id)!; return { x: x.x, y: x.y } }

// Left alignment pins every selected box to the selection's left edge (0).
{
  const r = alignLeft(boxes())
  assert.strictEqual(pos(r, 'a').x, 0, 'a left')
  assert.strictEqual(pos(r, 'b').x, 0, 'b left')
  assert.strictEqual(pos(r, 'c').x, 0, 'c left')
  assert.strictEqual(pos(r, 'a').y, 10, 'y is untouched by horizontal align')
  assert.strictEqual(r.transforms.get('a')!.x, -10, 'a shifted by -10')
  assert.strictEqual(r.transforms.get('b')!.x, -50, 'b shifted by -50')
}

// Right alignment pins right edges to the selection's right edge (80).
{
  const r = alignRight(boxes())
  assert.strictEqual(pos(r, 'a').x, 60, 'a right: 80 - 20')
  assert.strictEqual(pos(r, 'b').x, 50, 'b right: 80 - 30')
  assert.strictEqual(pos(r, 'c').x, 70, 'c right: 80 - 10')
}

// Center alignment centers each box on the selection's centerX (40).
{
  const r = alignCenter(boxes())
  assert.strictEqual(pos(r, 'a').x, 30, 'a center: 40 - 10')
  assert.strictEqual(pos(r, 'b').x, 25, 'b center: 40 - 15')
  assert.strictEqual(pos(r, 'c').x, 35, 'c center: 40 - 5')
}

// Top / middle / bottom align the vertical axis against top 0, centerY 30, bottom 60.
{
  assert.strictEqual(pos(alignTop(boxes()), 'a').y, 0, 'a top')
  assert.strictEqual(pos(alignMiddle(boxes()), 'a').y, 20, 'a middle: 30 - 10')
  assert.strictEqual(pos(alignBottom(boxes()), 'a').y, 40, 'a bottom: 60 - 20')
  assert.strictEqual(pos(alignMiddle(boxes()), 'b').y, 15, 'b middle: 30 - 15')
  assert.strictEqual(pos(alignTop(boxes()), 'a').x, 10, 'x untouched by vertical align')
}

// An empty selection is returned unchanged with no transforms.
{
  const r = alignLeft([{ id: 'a', x: 10, y: 10, width: 20, height: 20, selected: false }])
  assert.strictEqual(r.transforms.size, 0, 'no transforms for an empty selection')
  assert.strictEqual(r.targets[0].x, 10, 'the lone unselected box is unchanged')
}

console.log('align: left/right/center/top/middle/bottom selection-relative alignment, transform deltas, and empty-selection no-op verified.')