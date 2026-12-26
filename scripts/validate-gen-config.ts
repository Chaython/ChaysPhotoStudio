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

console.log('generate: loadCustomGenConfig defaults, saveCustomGenConfig no-op fallback, and AI gen presets verified.')