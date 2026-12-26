// Headless validation of the live-paint-bucket tool in
// src/editor/tools/live-paint-bucket.ts: the tool shape, activate/deactivate
// and the no-layer / non-primary-button guards run without an engine.
import assert from 'node:assert/strict'
import { livePaintBucketTool } from '../src/editor/tools/live-paint-bucket'

assert.strictEqual(livePaintBucketTool.id, 'live-paint-bucket', 'the tool id')
assert.strictEqual(livePaintBucketTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof livePaintBucketTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof livePaintBucketTool.onPointerMove, 'function', 'pointer move is a function')

// Activation reads the active layer (none headlessly) and toasts a no-op.
livePaintBucketTool.onActivate!()
livePaintBucketTool.onDeactivate!()

// A non-primary button returns before any region hit test.
livePaintBucketTool.onPointerDown!({ button: 1 } as never)
livePaintBucketTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
livePaintBucketTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('live-paint-bucket: tool shape, activate/deactivate and the no-layer / non-primary-button guards verified.')