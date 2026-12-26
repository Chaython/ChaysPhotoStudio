// Headless validation of the plugin worker source and its object URL in
// src/editor/plugins/plugin-worker.ts: the source is a strict-mode worker
// script and its blob URL is built once and cached.
import assert from 'node:assert/strict'
import { PLUGIN_WORKER_SOURCE, getPluginWorkerURL } from '../src/editor/plugins/plugin-worker'

assert.ok(PLUGIN_WORKER_SOURCE.includes("'use strict'"), 'the worker source is strict mode')
assert.ok(PLUGIN_WORKER_SOURCE.includes('self.onmessage'), 'the worker listens for messages')
assert.ok(PLUGIN_WORKER_SOURCE.includes('postMessage'), 'the worker posts results back')

const url = getPluginWorkerURL()
assert.ok(url.startsWith('blob:'), 'the worker URL is an object URL')
assert.strictEqual(getPluginWorkerURL(), url, 'the worker URL is cached')

console.log('plugin-worker: the worker source is a strict-mode message script and its blob URL is built once and cached.')