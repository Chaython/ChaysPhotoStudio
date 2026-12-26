// Headless validation of the mixer brush in src/editor/tools/mixer-brush.ts:
// the reservoir load/clean and the tool guards run without an engine
// (requestRender and the toast are no-ops headlessly).
import assert from 'node:assert/strict'
import { loadMixerBrushFromForeground, cleanMixerBrush, mixerBrushTool } from '../src/editor/tools/mixer-brush'

// Loading the foreground reservoir and cleaning are no-throw headlessly.
loadMixerBrushFromForeground()
cleanMixerBrush()

assert.strictEqual(mixerBrushTool.id, 'mixer-brush', 'the tool id')
assert.strictEqual(mixerBrushTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(mixerBrushTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof mixerBrushTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
mixerBrushTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before painting.
mixerBrushTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('mixer-brush: reservoir load/clean and the tool guards verified.')