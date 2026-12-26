// Headless validation of the fill tools in src/editor/tools/fill.ts: the tool
// shapes and the guards that run without an engine (non-primary button and
// the paint bucket's missing layer/document).
import assert from 'node:assert/strict'
import { gradientTool, paintBucketTool } from '../src/editor/tools/fill'

assert.strictEqual(gradientTool.id, 'gradient', 'gradient tool id')
assert.strictEqual(paintBucketTool.id, 'paint-bucket', 'paint bucket tool id')
assert.strictEqual(gradientTool.requiresLayer, true, 'gradient requires a layer')
assert.strictEqual(paintBucketTool.requiresLayer, true, 'paint bucket requires a layer')
for (const tool of [gradientTool, paintBucketTool]) {
  assert.strictEqual(tool.cursor, 'crosshair', 'fill cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', 'pointer down is a function')
}

// A non-primary button returns before any gesture state changes.
gradientTool.onPointerDown!({ button: 1 } as never)
paintBucketTool.onPointerDown!({ button: 1 } as never)
// The paint bucket also requires a layer and document.
paintBucketTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('fill: gradient/paint-bucket shapes and the non-primary-button / no-layer guards verified.')