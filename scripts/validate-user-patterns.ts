// Headless validation of the user-pattern store in src/editor/tools/patterns.ts:
// the localStorage guards make the store empty headlessly and import refuses a
// garbage .pat through the GIMP parser guard.
import assert from 'node:assert/strict'
import { listUserPatterns, hydrateUserPatterns, removeUserPattern, importPatternFile } from '../src/editor/tools/patterns'

assert.deepEqual(listUserPatterns(), [], 'the headless store is empty')
await hydrateUserPatterns()
assert.deepEqual(listUserPatterns(), [], 'hydration headlessly is a no-op')
removeUserPattern('missing')
assert.deepEqual(listUserPatterns(), [], 'removing headlessly is a no-op')
await assert.rejects(
  () => importPatternFile(new File([Uint8Array.from(new Array(10).fill(0))], 'x.pat')),
  /GIMP/,
  'a garbage .pat import is refused by the parser guard',
)

console.log('user-patterns: the headless store stays empty, hydration and removal are no-ops, and a garbage .pat import is refused.')