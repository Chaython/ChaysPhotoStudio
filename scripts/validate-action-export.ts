// Headless validation of exportActionAsJS in src/editor/plugins/gimp-actions.ts
// — the pure Action -> JavaScript serializer. Disabled steps are emitted as
// skipped comments and never executed. The module is self-contained (no DOM or
// store imports), so it is safe to import headlessly.
import assert from 'node:assert/strict'
import { exportActionAsJS } from '../src/editor/plugins/gimp-actions'
import type { Action } from '../src/editor/plugins/gimp-actions'

const action: Action = {
  id: 'a1',
  name: 'My Action',
  description: 'Does things',
  category: 'test',
  steps: [
    { id: 's1', command: 'setBrightness', params: { level: 50 }, enabled: true, description: 'Set brightness' },
    { id: 's2', command: 'applyFilter', params: {}, enabled: false, description: 'Skipped step' },
  ],
  version: 1,
  created: 0,
  modified: 0,
}

const code = exportActionAsJS(action)

// Header comments carry the action name and description.
assert.ok(code.startsWith('// My Action'), 'the output starts with the action name comment')
assert.ok(code.includes('// Does things'), 'the description comment is present')

// The function name is the action name with whitespace folded to underscores.
assert.ok(code.includes('async function My_Action()'), 'the function name folds whitespace to underscores')

// The enabled step is emitted with its command and serialized params.
assert.ok(code.includes("await executeCommand('setBrightness'"), 'the enabled step calls executeCommand')
assert.ok(code.includes('"level": 50'), 'the step params are JSON-serialized')
assert.ok(code.includes('await waitForCompletion()'), 'each enabled step waits for completion')

// The disabled step is a skipped comment and is never executed.
assert.ok(code.includes('// Skipped: Skipped step'), 'the disabled step is a skipped comment')
assert.ok(!code.includes("executeCommand('applyFilter'"), 'the disabled step is not executed')

// The trailing invocation calls the generated function.
assert.ok(code.trimEnd().endsWith('My_Action()'), 'the output ends by invoking the function')

console.log('action export: exportActionAsJS header, function name, enabled/disabled steps, and invocation verified.')
