// Headless validation of the GPU filter-pipeline table in
// src/editor/plugins/gimp-gpu.ts (GPU_PIPELINES). The module is import-free,
// so the data table loads cleanly; compileShader/createProgram need WebGL and
// are out of scope here.
import assert from 'node:assert/strict'
import { GPU_PIPELINES } from '../src/editor/plugins/gimp-gpu'

// Six named pipelines, each a non-empty stack of { filter, params } steps.
{
  const keys = Object.keys(GPU_PIPELINES)
  assert.deepStrictEqual(keys, ['vintage', 'high-contrast-bw', 'cinematic', 'dreamy', 'sharpen', 'denoise'], 'six named pipelines')
  assert.ok(Object.values(GPU_PIPELINES).every(stack => Array.isArray(stack) && stack.length > 0), 'every pipeline is a non-empty stack')
  assert.ok(Object.values(GPU_PIPELINES).flat().every(f => typeof f.filter === 'string' && typeof f.params === 'object'), 'every step has a filter name and params')
}

// The vintage pipeline chains four ordered passes.
{
  const vintage = GPU_PIPELINES['vintage']
  assert.strictEqual(vintage.length, 4, 'vintage has four passes')
  assert.deepStrictEqual(vintage.map(f => f.filter), ['hue-saturation', 'vignette', 'noise', 'levels'], 'vintage pass order')
}

console.log('gimp gpu: GPU_PIPELINES named filter stacks and the vintage pass order verified.')