// Headless validation of composePrompt (src/editor/image-ops/generate.ts) —
// joins a user prompt with the modifier text of selected style chips, in
// AI_STYLE_PRESETS order. Pure string function, deterministic.
import assert from 'node:assert/strict'
import { composePrompt, AI_STYLE_PRESETS } from '../src/editor/image-ops/generate'

function modOf(id: string): string {
  const p = AI_STYLE_PRESETS.find(x => x.id === id)
  assert.ok(p, 'preset ' + id + ' exists')
  return p!.mod
}

// No styles: the prompt alone, trimmed.
assert.strictEqual(composePrompt('a cat', []), 'a cat', 'no styles yields the trimmed prompt')
assert.strictEqual(composePrompt('  a cat  ', []), 'a cat', 'the prompt is trimmed')

// One style: prompt then that style's modifier.
assert.strictEqual(composePrompt('a cat', ['photo']), 'a cat, ' + modOf('photo'), 'one style appends its modifier')

// Multiple styles: modifiers follow AI_STYLE_PRESETS order, not the input order.
// 'photo' precedes 'oil' in the preset list, so photo comes first even though
// the caller listed oil first.
assert.strictEqual(
  composePrompt('a cat', ['oil', 'photo']),
  'a cat, ' + modOf('photo') + ', ' + modOf('oil'),
  'modifiers are emitted in preset order, not input order',
)

// Unknown style ids are ignored.
assert.strictEqual(composePrompt('a cat', ['not-a-style']), 'a cat', 'unknown style ids are ignored')

// An empty (or whitespace-only) prompt is dropped, leaving just the modifiers.
assert.strictEqual(composePrompt('', ['photo']), modOf('photo'), 'an empty prompt is dropped')
assert.strictEqual(composePrompt('   ', ['photo']), modOf('photo'), 'a whitespace-only prompt is dropped')
assert.strictEqual(composePrompt('   ', []), '', 'a whitespace-only prompt with no styles is empty')

// Duplicate style ids collapse to a single modifier (the preset list is iterated
// once, so repeats in the input do not repeat the modifier).
assert.strictEqual(composePrompt('a cat', ['photo', 'photo']), 'a cat, ' + modOf('photo'), 'duplicate style ids collapse to one modifier')
assert.strictEqual(
  composePrompt('a cat', ['photo', 'oil', 'photo']),
  'a cat, ' + modOf('photo') + ', ' + modOf('oil'),
  'interleaved duplicates still emit each style once in preset order',
)

console.log('composePrompt: trim, single/multi style (preset order), unknown-id ignore, and empty-prompt drop verified.')
