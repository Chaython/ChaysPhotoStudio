// Headless validation of loadCustomGenConfig/saveCustomGenConfig in
// src/editor/image-ops/generate.ts. With no localStorage in Node, load falls
// back to empty defaults and save is a guarded no-op — graceful degradation.
import assert from 'node:assert/strict'
import { loadCustomGenConfig, saveCustomGenConfig } from '../src/editor/image-ops/generate'

// Storage unavailable -> empty-default config.
assert.deepStrictEqual(loadCustomGenConfig(), { baseUrl: '', apiKey: '', model: '' }, 'default config')

// Saving never throws when storage is unavailable, and a reload still reads defaults.
{
  saveCustomGenConfig({ baseUrl: 'http://example.test', apiKey: 'k', model: 'm' })
  assert.deepStrictEqual(loadCustomGenConfig(), { baseUrl: '', apiKey: '', model: '' }, 'reload after no-op save')
}

console.log('generate: loadCustomGenConfig defaults and saveCustomGenConfig no-op fallback verified.')