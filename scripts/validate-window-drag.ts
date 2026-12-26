// Headless validation of the floating-window drag bridge in
// src/editor/components/panels/window-drag.ts. The module has no imports;
// registerWindowDragStarter installs the panel controller's starter and
// beginWindowDrag delegates to it. The unregistered fallback dynamically
// imports the React panel module, which is not exercised headlessly.
import assert from 'node:assert/strict'
import { registerWindowDragStarter, beginWindowDrag, type WindowDragHint } from '../src/editor/components/panels/window-drag'

const calls: { id: string; e: unknown; hint?: WindowDragHint }[] = []
registerWindowDragStarter((id, e, hint) => { calls.push({ id, e, hint }) })

// The registered starter receives the drag arguments verbatim.
const e = { clientX: 12, clientY: 34, pointerId: 7 }
beginWindowDrag('layers', e)
assert.strictEqual(calls.length, 1, 'the registered starter is called')
assert.deepStrictEqual(calls[0], { id: 'layers', e, hint: undefined }, 'drag arguments pass through')

// A hint is forwarded by reference.
const hint = { defaultFloat: { w: 300, h: 200 }, home: true }
beginWindowDrag('history', e, hint)
assert.strictEqual(calls[1].hint, hint, 'the hint passes through by reference')

// Re-registering overwrites the previous starter.
const second: string[] = []
registerWindowDragStarter(id => { second.push(id) })
beginWindowDrag('color', e)
assert.deepStrictEqual(second, ['color'], 'the new starter replaces the old one')
assert.strictEqual(calls.length, 2, 'the old starter is no longer called')

console.log('window-drag: starter registration, delegation, hint pass-through and overwrite verified.')