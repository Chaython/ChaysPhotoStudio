// Headless validation of isChunkLoadError in src/editor/utils/
// chunk-recovery.ts (no imports — headless-safe). The predicate classifies a
// failed dynamic import from a string, an Error message, or a digest.
import assert from 'node:assert/strict'
import { isChunkLoadError, reloadOnceForChunkError, clearChunkReloadGuard } from '../src/editor/utils/chunk-recovery'

// A matching message string, Error message, and digest all classify as chunk errors.
assert.strictEqual(isChunkLoadError('ChunkLoadError: boom'), true, 'a ChunkLoadError string matches')
assert.strictEqual(isChunkLoadError(new Error('Failed to fetch dynamically imported module')), true, 'an Error message matches')
assert.strictEqual(isChunkLoadError({ digest: 'Loading chunk 3 failed' }), true, 'a digest matches')
assert.strictEqual(isChunkLoadError('Loading chunk 42 failed'), true, 'a numbered chunk failure matches')
assert.strictEqual(isChunkLoadError('unable to preload CSS'), true, 'matching is case-insensitive')

// Non-matching and empty inputs are not chunk errors.
assert.strictEqual(isChunkLoadError(new Error('network down')), false, 'an unrelated error is not a chunk error')
assert.strictEqual(isChunkLoadError(null), false, 'null is not a chunk error')
assert.strictEqual(isChunkLoadError(undefined), false, 'undefined is not a chunk error')
assert.strictEqual(isChunkLoadError(''), false, 'an empty string is not a chunk error')
assert.strictEqual(isChunkLoadError({}), false, 'an object without message/digest is not a chunk error')

// Headless: with no window the reload guard refuses and the clear is a no-op.
assert.strictEqual(reloadOnceForChunkError(), false, 'no window headlessly -> no reload')
assert.doesNotThrow(() => clearChunkReloadGuard(), 'clearChunkReloadGuard is a no-op headlessly')

console.log('chunk recovery: isChunkLoadError message/digest matching, empty/non-match rejection, and the headless reload/clear guards verified.')
