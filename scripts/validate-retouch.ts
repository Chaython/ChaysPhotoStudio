// Headless validation of the six retouch tools in src/editor/tools/retouch.ts:
// the tool shapes and the non-primary-button / no-document guards run without
// an engine.
import assert from 'node:assert/strict'
import { blurTool, sharpenTool, smudgeTool, dodgeTool, burnTool, spongeTool } from '../src/editor/tools/retouch'

const tools = [blurTool, sharpenTool, smudgeTool, dodgeTool, burnTool, spongeTool]
assert.deepStrictEqual(tools.map(t => t.id), ['blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.requiresLayer, true, tool.id + ' requires a layer')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any stroke state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before retouching.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('retouch: six tool shapes and the non-primary-button / no-document guards verified.')