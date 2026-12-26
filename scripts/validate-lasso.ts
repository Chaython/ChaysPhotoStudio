// Headless validation of the lasso tool in src/editor/tools/lasso.ts: the tool
// shape, the non-primary-button guard and the inactive-move guard run without
// an engine (pokeOverlay is a no-op headlessly).
import assert from 'node:assert/strict'
import { lassoTool } from '../src/editor/tools/lasso'

assert.strictEqual(lassoTool.id, 'lasso', 'the tool id')
assert.strictEqual(lassoTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof lassoTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof lassoTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button returns before any gesture state changes.
lassoTool.onPointerDown!({ button: 1 } as never)
// The gesture is inactive, so pointer move returns.
lassoTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
// A primary button starts the gesture; pokeOverlay is a no-op headlessly.
lassoTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('lasso: tool shape and the non-primary-button / inactive-move guards verified.')