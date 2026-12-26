// Headless validation of the empty-input guards in
// src/editor/plugins/gimp-hdr-merge.ts: alignImages passes short lists
// through untouched and detectBrackets finds nothing in an empty file list.
import assert from 'node:assert/strict'
import { alignImages, detectBrackets } from '../src/editor/plugins/gimp-hdr-merge'

// A single image (or none) is returned as-is without any alignment work.
const single = [{ width: 10, height: 10 }] as never
assert.deepStrictEqual(await alignImages([]), [], 'an empty list stays empty')
assert.strictEqual(await alignImages(single), single, 'a single image is returned untouched')
assert.strictEqual(await alignImages(single, 'feature'), single, 'the alignment method does not change the short-circuit')

// No files means no bracket sets.
assert.deepStrictEqual(await detectBrackets([]), [], 'an empty file list yields no brackets')

console.log('gimp-hdr-merge-guards: alignImages short-circuit and detectBrackets empty-list guards verified.')