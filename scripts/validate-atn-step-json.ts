// Headless validation of the Photoshop Action step JSON round-trip in
// src/editor/formats/atn-actions.ts: atnStepToJson (step -> JSON-safe form) and
// atnStepFromJson (rebuild, or null when malformed). Complements
// validate-atn-json.ts (descriptor level). Imports are pure constants/types.
import assert from 'node:assert/strict'
import { atnStepToJson, atnStepFromJson } from '../src/editor/formats/atn-actions'
import { atnDescriptor } from '../src/editor/formats/atn-descriptor'
import type { AtnStep } from '../src/editor/formats/atn'

const base: AtnStep = {
  expanded: true,
  enabled: true,
  withDialog: false,
  dialogOptions: 0,
  event: { kind: 'code', code: 'setB' },
  dictionary: 'Brightness/Contrast',
  descriptor: atnDescriptor('Adjm'),
}

// atnStepToJson carries the panel flags, the event, and the descriptor.
{
  const json = atnStepToJson(base)
  assert.strictEqual(json.expanded, true, 'expanded is carried')
  assert.strictEqual(json.enabled, true, 'enabled is carried')
  assert.strictEqual(json.withDialog, false, 'withDialog is carried')
  assert.strictEqual((json.event as any).code, 'setB', 'the code event is carried')
  assert.ok(json.descriptor, 'the descriptor is present')
}

// atnStepFromJson rebuilds the step faithfully (code event + descriptor).
{
  const back = atnStepFromJson(atnStepToJson(base))
  assert.ok(back, 'a well-formed step rebuilds')
  assert.strictEqual(back!.expanded, true, 'expanded survives')
  assert.strictEqual(back!.enabled, true, 'enabled survives')
  assert.strictEqual((back!.event as any).code, 'setB', 'the code event survives')
  assert.strictEqual(back!.dictionary, 'Brightness/Contrast', 'the dictionary survives')
  assert.strictEqual(back!.descriptor?.classId.text, 'Adjm', 'the descriptor survives')
}

// A name event and a descriptor-less step also round-trip.
{
  const named: AtnStep = { ...base, event: { kind: 'name', name: 'setBrightness' }, descriptor: undefined }
  const back = atnStepFromJson(atnStepToJson(named))
  assert.ok(back, 'a name-event step rebuilds')
  assert.strictEqual((back!.event as any).name, 'setBrightness', 'the name event survives')
  assert.strictEqual(back!.descriptor, undefined, 'a descriptor-less step stays descriptor-less')
}

// atnStepFromJson rejects malformed input.
assert.strictEqual(atnStepFromJson(null), null, 'null is malformed')
assert.strictEqual(atnStepFromJson({}), null, 'missing booleans are malformed')
assert.strictEqual(atnStepFromJson({ ...base, event: { kind: 'bogus' } }), null, 'an unknown event kind is malformed')
assert.strictEqual(atnStepFromJson({ ...base, event: { kind: 'code', code: 'xy' } }), null, 'a short code event is malformed')

console.log('ATN step JSON: atnStepToJson shape, code/name/descriptor-less round-trips, and malformed rejection verified.')
