// Headless validation of the IndexedDB guards in src/editor/library/photo-catalog.ts:
// with no indexedDB global, every catalog transaction rejects before touching storage.
import assert from 'node:assert/strict'
import { catalogList, catalogPut, catalogRemove } from '../src/editor/library/photo-catalog'

await assert.rejects(() => catalogList(), /IndexedDB unavailable/, 'catalogList rejects headlessly')
await assert.rejects(() => catalogPut({} as never), /IndexedDB unavailable/, 'catalogPut rejects headlessly')
await assert.rejects(() => catalogRemove('x'), /IndexedDB unavailable/, 'catalogRemove rejects headlessly')

console.log('photo-catalog: IndexedDB guards reject headlessly for list/put/remove.')