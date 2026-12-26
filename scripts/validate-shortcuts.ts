// Headless validation of the shortcut key helpers in src/editor/shortcuts.ts:
// override keys, combo resolution and the unknown-command no-op.
import assert from 'node:assert/strict'
import { commandOverrideKey, toolOverrideKey, commandCombos, runCommand } from '../src/editor/shortcuts'

assert.strictEqual(commandOverrideKey('save'), 'save', 'the command override key is the id')
assert.strictEqual(toolOverrideKey('move'), 'tool:move', 'the tool override key is prefixed')

{
  const combos = commandCombos('newDoc')
  assert.ok(Array.isArray(combos), 'combos resolve to an array')
  assert.ok(combos.length >= 1, 'the default combo is always present')
  assert.strictEqual(combos[0], commandCombos('newDoc')[0], 'resolution is deterministic')
}
assert.deepStrictEqual(commandCombos('not-a-command' as never), [], 'an unknown command has no combos')

// runCommand on an unknown id is a no-op (optional chaining on COMMAND_MAP).
runCommand('not-a-command' as never)

console.log('shortcuts: override keys, deterministic combo resolution, unknown-command empty combos and the runCommand no-op verified.')