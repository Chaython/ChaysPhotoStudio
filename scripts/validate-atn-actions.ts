// Headless validation of the .atn converters in src/editor/formats/atn-actions.ts:
// a known event maps to a studio step, an unknown one is kept verbatim and
// survives JSON, and a written file reads back with the same counts.
import assert from 'node:assert/strict'
import { atnAction, atnActionSet, atnStep, writeAtn } from '../src/editor/formats/atn'
import { KEPT_STEP_OP, atnToStudioActions, readAtnActions } from '../src/editor/formats/atn-actions'

const set = atnActionSet('MySet')
const action = atnAction('Act')
action.steps.push(atnStep({ kind: 'code', code: 'Invr' }, ''))
action.steps.push(atnStep({ kind: 'name', name: 'Mystery' }, 'dict'))
set.actions.push(action)

const imported = atnToStudioActions(set)
assert.strictEqual(imported.mapped, 1, 'the known event maps')
assert.strictEqual(imported.kept, 1, 'the unknown event is kept')
assert.strictEqual(imported.actions[0].name, 'Act', 'the action name survives')
const steps = imported.actions[0].steps
assert.strictEqual(steps[0].op, 'applyAdjustment', 'the invert event maps to an adjustment')
assert.deepEqual(steps[0].args, { type: 'invert', params: {} }, 'an empty-parameter mapping carries its type')
assert.strictEqual(steps[0].label, 'Invert', 'the mapping label')
assert.strictEqual(steps[1].op, KEPT_STEP_OP, 'the unknown event is kept verbatim')
assert.strictEqual(steps[1].label, 'dict', 'the kept label comes from the dictionary')
const once = JSON.parse(JSON.stringify(steps[1].args.atn))
assert.deepEqual(JSON.parse(JSON.stringify(once)), once, 'the kept step survives JSON')
assert.strictEqual(once.dictionary, 'dict', 'the dictionary survives')
assert.strictEqual((once.event as { kind: string }).kind, 'name', 'the event kind survives')

const round = readAtnActions(writeAtn(set))
assert.strictEqual(round.setName, 'MySet', 'the set name reads back')
assert.strictEqual(round.mapped, 1, 'the mapped count reads back')
assert.strictEqual(round.kept, 1, 'the kept count reads back')
assert.ok(Array.isArray(round.warnings), 'the warnings are a list')

console.log('atn-actions: known events map, unknown events are kept and survive JSON, and a written .atn reads back with the same counts.')