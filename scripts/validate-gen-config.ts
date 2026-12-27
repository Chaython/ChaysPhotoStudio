// Headless validation of loadCustomGenConfig/saveCustomGenConfig in
// src/editor/image-ops/generate.ts. With no localStorage in Node, load falls
// back to empty defaults and save is a guarded no-op — graceful degradation.
import assert from 'node:assert/strict'
import { loadCustomGenConfig, saveCustomGenConfig, AI_GEN_SIZES, AI_GEN_MAX_PROMPT, AI_FREE_MODELS } from '../src/editor/image-ops/generate'

// Storage unavailable -> empty-default config.
assert.deepStrictEqual(loadCustomGenConfig(), { baseUrl: '', apiKey: '', model: '' }, 'default config')

// Saving never throws when storage is unavailable, and a reload still reads defaults.
{
  saveCustomGenConfig({ baseUrl: 'http://example.test', apiKey: 'k', model: 'm' })
  assert.deepStrictEqual(loadCustomGenConfig(), { baseUrl: '', apiKey: '', model: '' }, 'reload after no-op save')
}

// AI generation presets: aspect-ratio sizes, prompt cap, and free model list.
assert.strictEqual(AI_GEN_SIZES.length, 7, 'seven aspect-ratio sizes')
assert.strictEqual(AI_GEN_SIZES[0].size, '1024x1024', 'first size is square')
assert.strictEqual(AI_GEN_SIZES[AI_GEN_SIZES.length - 1].label, 'Tall', 'last size is Tall')
assert.strictEqual(AI_GEN_MAX_PROMPT, 600, 'prompt character cap')
assert.strictEqual(AI_FREE_MODELS.length, 3, 'three free models')
assert.strictEqual(AI_FREE_MODELS[0].id, 'flux', 'first free model is flux')

// With a localStorage double, the parse branches are exercised: a valid entry is
// returned, missing apiKey/model default to '', and a non-string baseUrl, a
// corrupted entry or a null parse all fall back to empty defaults.
{
  const withLS = (getItem: () => string | null, fn: () => unknown): unknown => {
    (globalThis as any).localStorage = { getItem, setItem: () => {} }
    try { return fn() } finally { delete (globalThis as any).localStorage }
  }
  assert.deepStrictEqual(withLS(() => '{"baseUrl":"http://x","apiKey":"k","model":"m"}', loadCustomGenConfig),
    { baseUrl: 'http://x', apiKey: 'k', model: 'm' }, 'a valid entry is parsed')
  assert.deepStrictEqual(withLS(() => '{"baseUrl":"http://x"}', loadCustomGenConfig),
    { baseUrl: 'http://x', apiKey: '', model: '' }, 'missing apiKey/model default to empty strings')
  assert.deepStrictEqual(withLS(() => '{"baseUrl":123}', loadCustomGenConfig),
    { baseUrl: '', apiKey: '', model: '' }, 'a non-string baseUrl falls back to defaults')
  assert.deepStrictEqual(withLS(() => 'not json', loadCustomGenConfig),
    { baseUrl: '', apiKey: '', model: '' }, 'a corrupted entry falls back to defaults')
  assert.deepStrictEqual(withLS(() => 'null', loadCustomGenConfig),
    { baseUrl: '', apiKey: '', model: '' }, 'a null parse falls back to defaults')
}

console.log('generate: loadCustomGenConfig defaults, saveCustomGenConfig no-op fallback, and AI gen presets verified.')