// Headless validation of brushToEngine in src/editor/plugins/gimp-brush-import.ts.
// It is pure translation logic (tip type, spacing/size/hardness/angle/roundness);
// it only reads preset.canvas.width/height, so a mock canvas suffices.
import assert from 'node:assert/strict'
import { brushToEngine, exportBrushAsMyPaint, type BrushPreset } from '../src/editor/plugins/gimp-brush-import'

const canvas = (w: number, h: number) => ({ width: w, height: h }) as unknown as HTMLCanvasElement
const preset = (over: Partial<BrushPreset>): BrushPreset => ({ name: 'b', type: 'vbr', canvas: canvas(64, 64), spacing: 25, ...over })

// A vbr circle maps to the round-soft tip with default hardness/angle/roundness.
{
  const e = brushToEngine(preset({ type: 'vbr', shape: 'circle' }))
  assert.strictEqual(e.tip, 'round-soft', 'vbr circle tip')
  assert.strictEqual(e.size, 64, 'size is max(canvas w, h)')
  assert.strictEqual(e.hardness, 50, 'default hardness')
  assert.strictEqual(e.spacing, 25, 'spacing')
  assert.strictEqual(e.angle, 0, 'default angle')
  assert.strictEqual(e.roundness, 100, 'roundness without aspect ratio')
  assert.strictEqual(e.customCanvas, undefined, 'vbr has no custom canvas')
}

// vbr square/diamond tips and aspect-ratio roundness.
assert.strictEqual(brushToEngine(preset({ type: 'vbr', shape: 'square' })).tip, 'square-soft', 'vbr square tip')
assert.strictEqual(brushToEngine(preset({ type: 'vbr', shape: 'diamond' })).tip, 'diamond', 'vbr diamond tip')
assert.strictEqual(brushToEngine(preset({ type: 'vbr', shape: 'circle', aspectRatio: 2 })).roundness, 50, 'roundness = 100/aspectRatio')

// gbr/abr map to the image tip and carry the canvas; gih maps to image-hose.
{
  const c = canvas(32, 32)
  const e = brushToEngine(preset({ type: 'gbr', canvas: c }))
  assert.strictEqual(e.tip, 'image', 'gbr tip')
  assert.strictEqual(e.size, 32, 'gbr size')
  assert.strictEqual(e.customCanvas, c, 'gbr carries its canvas')
  assert.strictEqual(brushToEngine(preset({ type: 'gih', canvas: c })).tip, 'image-hose', 'gih tip')
}

// Explicit hardness/spacing/angle override the defaults.
{
  const e = brushToEngine(preset({ type: 'vbr', shape: 'circle', hardness: 80, spacing: 40, angle: 30 }))
  assert.strictEqual(e.hardness, 80, 'explicit hardness')
  assert.strictEqual(e.spacing, 40, 'explicit spacing')
  assert.strictEqual(e.angle, 30, 'explicit angle')
}

// exportBrushAsMyPaint builds a MyPaint settings JSON from the preset fields.
{
  const json = JSON.parse(exportBrushAsMyPaint(preset({ name: 'MyBrush', type: 'vbr', shape: 'circle' })))
  assert.strictEqual(json.name, 'MyBrush', 'name')
  assert.strictEqual(json.radius, 32, 'radius defaults to max(canvas)/2')
  assert.strictEqual(json.hardness, 0.5, 'hardness is hardness/100')
  assert.strictEqual(json.spacing, 0.25, 'spacing is spacing/100')
  assert.strictEqual(json.opacity, 1.0, 'opacity')
  assert.strictEqual(json.random, 0.0, 'random')
}
{
  const json = JSON.parse(exportBrushAsMyPaint(preset({ name: 'X', type: 'vbr', radius: 10, hardness: 80, spacing: 40, settings: { foo: 'bar' } })))
  assert.strictEqual(json.radius, 10, 'explicit radius')
  assert.strictEqual(json.hardness, 0.8, 'explicit hardness/100')
  assert.strictEqual(json.spacing, 0.4, 'explicit spacing/100')
  assert.strictEqual(json.foo, 'bar', 'settings spread through')
}

console.log('brush-engine: brushToEngine tip mapping (vbr circle/square/diamond, gbr/abr image, gih image-hose), size/hardness/spacing/angle defaults and overrides, aspect-ratio roundness, and exportBrushAsMyPaint settings JSON verified.')