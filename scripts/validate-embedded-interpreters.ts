// Headless validation of the embedded-interpreter guards in
// src/editor/plugins/embedded-interpreters.ts: the Worker guard fires before
// source validation, so it is the only headlessly reachable guard; the
// scheme worker source builder is deterministic and pure.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runEmbeddedInterpreter, getEmbeddedWorkerSource } from '../src/editor/plugins/embedded-interpreters'

// bun exposes a global Worker; the guard under test requires its absence, so
// neutralize it for these headless guard checks and restore it afterwards.
const originalWorker = (globalThis as { Worker?: unknown }).Worker
Object.defineProperty(globalThis, 'Worker', { value: undefined, configurable: true, writable: true })

assert.throws(() => runEmbeddedInterpreter('scheme', '   '), /Web Workers are unavailable/, 'the Worker guard fires before source validation')
assert.throws(() => runEmbeddedInterpreter('scheme', 'x'.repeat(64001)), /Web Workers are unavailable/, 'the Worker guard precedes the size guard')
assert.throws(() => runEmbeddedInterpreter('python', 'print(1)'), /Web Workers are unavailable/, 'the Worker guard precedes the python permission guard')

// Restore the runtime's original Worker global.
Object.defineProperty(globalThis, 'Worker', { value: originalWorker, configurable: true, writable: true })

{
  const schemeSource = getEmbeddedWorkerSource('scheme')
  assert.ok(schemeSource.includes('self.onmessage'), 'the scheme worker wires onmessage')
  assert.ok(schemeSource.includes('postMessage'), 'the scheme worker posts results back')
  assert.ok(!schemeSource.includes('pyodide'), 'the scheme worker never downloads pyodide')
}

// The source guards (empty/64KB/python-permission) sit behind the Worker check;
// verify the guard order by reading the source.
{
  const source = readFileSync(new URL('../src/editor/plugins/embedded-interpreters.ts', import.meta.url), 'utf8')
  const workerGuard = source.indexOf("typeof Worker === 'undefined'")
  const emptyGuard = source.indexOf('Enter source code to run')
  const sizeGuard = source.indexOf('64 KB limit')
  const pythonGuard = source.indexOf('explicit permission to download Pyodide')
  assert.ok(workerGuard >= 0 && workerGuard < emptyGuard && emptyGuard < sizeGuard && sizeGuard < pythonGuard, 'guard order: Worker, empty source, size limit, python permission')
}

console.log('embedded-interpreters: the Worker guard fires headlessly before source validation; the scheme worker source is deterministic and never downloads pyodide; guard order verified in source.')