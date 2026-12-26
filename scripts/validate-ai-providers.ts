// Headless validation of the AI provider registry and ComfyUI helpers in
// src/editor/ai/providers.ts. With no localStorage in Node, loadComfyConfig falls
// back to its defaults; inspectComfyWorkflow scans a workflow for placeholder
// tokens; AI_PROVIDERS is the static descriptor list.
import assert from 'node:assert/strict'
import { AI_PROVIDERS, loadComfyConfig, inspectComfyWorkflow, runComfyWorkflow, saveComfyConfig } from '../src/editor/ai/providers'

// The static provider registry: builtin, ComfyUI and an OpenAI-compatible endpoint.
assert.strictEqual(AI_PROVIDERS.length, 3, 'three AI providers')
assert.deepStrictEqual(AI_PROVIDERS.map(p => p.id), ['builtin', 'comfyui', 'openai-compatible'], 'provider ids')
assert.strictEqual(AI_PROVIDERS[0].local, true, 'the builtin provider is local')

// Storage unavailable -> ComfyUI config falls back to its defaults.
assert.deepStrictEqual(loadComfyConfig(), {
  baseUrl: 'http://127.0.0.1:8188', workflow: '', workflows: {}, negativePrompt: '',
}, 'default ComfyUI config')

// inspectComfyWorkflow recursively collects the placeholder tokens a workflow uses.
assert.deepStrictEqual(
  inspectComfyWorkflow(JSON.stringify({ a: 'use {{PROMPT}} and {{IMAGE}}', b: ['{{MASK}}'] })),
  ['{{PROMPT}}', '{{IMAGE}}', '{{MASK}}'],
  'placeholder tokens are collected in encounter order',
)
assert.deepStrictEqual(inspectComfyWorkflow('not json'), [], 'invalid JSON yields no tokens')

// runComfyWorkflow guards fire before any fetch; saveComfyConfig is storage-guarded.
await assert.rejects(() => runComfyWorkflow({ baseUrl: '  ', workflow: '', negativePrompt: '' }, { prompt: 'x' }), /Set the ComfyUI base URL first/, 'an empty base URL is refused')
await assert.rejects(() => runComfyWorkflow({ baseUrl: 'http://x', workflow: '', negativePrompt: '' }, { prompt: 'x' }), /Import or paste a ComfyUI API workflow first/, 'a missing workflow is refused')
await assert.rejects(() => runComfyWorkflow({ baseUrl: 'http://x', workflow: 'not json', negativePrompt: '' }, { prompt: 'x' }), /must be valid API-format JSON/, 'an invalid workflow JSON is refused')
assert.doesNotThrow(() => saveComfyConfig({ baseUrl: 'http://x', workflow: '{}', negativePrompt: '' }), 'saveComfyConfig is a guarded no-op without localStorage')

console.log('ai providers: AI_PROVIDERS registry, loadComfyConfig defaults, inspectComfyWorkflow tokens, runComfyWorkflow guards and saveComfyConfig verified.')