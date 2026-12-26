// Headless validation of the Script-Fu registry in
// src/editor/plugins/gimp-script-fu.ts. The registry is in-memory and keyed by
// script.name / procedure name; the module loads headlessly (its Scheme import
// is side-effect free at load). Each run is a fresh process, so registrations
// do not leak across validators.
import assert from 'node:assert/strict'
import {
  listBuiltInScripts, getBuiltInScript,
  registerScriptFu, getScriptFu, listScriptFu,
  registerScriptFuProcedure, callScriptFuProcedure, SCHEME_LIBRARY,
  runScriptFu, runBuiltInScript,
} from '../src/editor/plugins/gimp-script-fu'



// Built-in scripts: a fixed set of names, each resolving to its source string.
{
  const names = listBuiltInScripts()
  assert.ok(names.includes('script-fu-drop-shadow'), 'drop-shadow is built in')
  assert.ok(names.includes('script-fu-chrome'), 'chrome is built in')
  assert.strictEqual(typeof getBuiltInScript('script-fu-drop-shadow'), 'string', 'built-in script is source text')
  assert.strictEqual(getBuiltInScript('nope'), undefined, 'missing built-in is undefined')
}

// The script registry is keyed by name and lists sorted alphabetically.
{
  registerScriptFu({ name: 'Zebra', blurb: 'a' } as never)
  registerScriptFu({ name: 'Apple', blurb: 'b' } as never)
  assert.strictEqual(getScriptFu('Zebra')?.blurb, 'a', 'lookup by name')

  assert.strictEqual(getScriptFu('missing-name'), undefined, 'unknown name is undefined')
  assert.deepStrictEqual(listScriptFu().map(s => s.name), ['Apple', 'Zebra'], 'list sorted by name')
}

// Procedures: register a function, call it, and throw on an unknown name.
{
  registerScriptFuProcedure('test-double', (n: number) => n * 2)
  assert.strictEqual(callScriptFuProcedure('test-double', 21), 42, 'registered procedure runs')
  assert.throws(() => callScriptFuProcedure('nope'), /not found/, 'unknown procedure throws')
}

// A built-in image procedure reads a field off the passed image object.
assert.strictEqual(callScriptFuProcedure('gimp-image-width', { width: 5 }), 5, 'built-in gimp-image-width')

// SCHEME_LIBRARY ships the Script-Fu utility definitions scripts can call.
{
  assert.strictEqual(typeof SCHEME_LIBRARY, 'string', 'scheme library is a string')
  assert.ok(SCHEME_LIBRARY.includes('(define'), 'library defines procedures')
  assert.ok(SCHEME_LIBRARY.includes('script-fu-util-layer-copy'), 'layer-copy utility present')
  assert.ok(SCHEME_LIBRARY.includes('script-fu-util-selection-bounds'), 'selection-bounds utility present')
}

// runScriptFu evaluates Scheme through the embedded interpreter; a syntax error
// is reported as a failed run, and runBuiltInScript rejects an unknown name.
{
  const arithmetic = await runScriptFu('(+ 1 2)', {})
  assert.strictEqual(arithmetic.success, true, 'arithmetic succeeds')
  assert.strictEqual(String(arithmetic.result), '3', 'arithmetic result')

  const bad = await runScriptFu('(define', {})
  assert.strictEqual(bad.success, false, 'syntax error fails')
  assert.ok(/Missing \)/.test(bad.error ?? ''), 'syntax error message')
  const missing = await runBuiltInScript('nope', {})
  assert.strictEqual(missing.success, false, 'unknown built-in fails')
  assert.ok(/not found/.test(missing.error ?? ''), 'not-found message')
}

console.log('script-fu: built-in script registry, name-keyed script register/get/list, procedure register/call/throw, built-in image procedure, SCHEME_LIBRARY, and runScriptFu/runBuiltInScript verified.')

