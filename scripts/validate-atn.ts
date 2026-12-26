// Headless validation of the ATN event/step helpers in src/editor/formats/atn.ts
// (the module's atn-descriptor import chain is headless-safe).
import assert from 'node:assert/strict'
import { atnEventId, atnEventIs, atnStepLabel, type AtnStep } from '../src/editor/formats/atn'
import { atnDescriptor } from '../src/editor/formats/atn-descriptor'

// atnEventId returns the code for code events and the name for name events.
assert.strictEqual(atnEventId({ kind: 'code', code: 'setLayerOpacity' }), 'setLayerOpacity', 'code event id')
assert.strictEqual(atnEventId({ kind: 'name', name: 'LevelAdjustment' }), 'LevelAdjustment', 'name event id')

// atnEventIs compares the event id to a target.
assert.strictEqual(atnEventIs({ kind: 'code', code: 'setLayerOpacity' }, 'setLayerOpacity'), true, 'matching code')
assert.strictEqual(atnEventIs({ kind: 'code', code: 'setLayerOpacity' }, 'levels'), false, 'non-matching code')

const step = (over: Partial<AtnStep>): AtnStep => ({ expanded: false, enabled: true, withDialog: false, dialogOptions: 0, event: { kind: 'code', code: 'setLevelAdjustment' }, dictionary: '', ...over })

// atnStepLabel prefers the descriptor class name, then the dictionary bytes,
// then falls back to the event id.
assert.strictEqual(atnStepLabel(step({ descriptor: atnDescriptor('Adj', 'Levels') })), 'Levels', 'descriptor class name wins')
assert.strictEqual(atnStepLabel(step({ dictionary: 'Levels' })), 'Levels', 'dictionary bytes are decoded')
assert.strictEqual(atnStepLabel(step({})), 'setLevelAdjustment', 'empty name/dictionary falls back to the event id')

console.log('atn: atnEventId (code/name), atnEventIs, and atnStepLabel (descriptor name -> dictionary -> event-id fallback) verified.')