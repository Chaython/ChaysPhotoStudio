// Headless validation of the cn() class-name helper in src/lib/utils.ts:
// clsx joins truthy values and tailwind-merge collapses conflicting utilities.
import assert from 'node:assert/strict'
import { cn } from '../src/lib/utils'

assert.strictEqual(cn('a', 'b'), 'a b', 'joins plain classes')
assert.strictEqual(cn('p-2', 'p-3'), 'p-3', 'tailwind-merge keeps the last padding')
assert.strictEqual(cn(null, undefined, false, 'x'), 'x', 'falsy inputs are dropped')
assert.strictEqual(cn(['a', 'b'], { c: true }), 'a b c', 'arrays and objects are flattened')
assert.strictEqual(cn(), '', 'no inputs yields an empty string')

console.log('lib utils: cn joins classes, merges conflicting tailwind utilities, and drops falsy inputs.')