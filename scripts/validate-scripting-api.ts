// Headless validation of the scripting API in
// src/editor/engine/scripting-api.ts: getScriptApi over a stub engine and the
// hook wiring in setScriptHooks run without a real engine.
import assert from 'node:assert/strict'
import { getScriptApi, setScriptHooks } from '../src/editor/engine/scripting-api'

const stub = { docs: [], activeDoc: null, layerById: () => null } as never
const api = getScriptApi(stub)

assert.strictEqual(api.version, '1.0', 'the API version')
assert.strictEqual(api.app.name, "Chay's Photo Studio", 'the app name')
assert.strictEqual(api.app.version, '1.0.0', 'the app version')
assert.deepStrictEqual(api.app.documents, [], 'no documents headlessly')
assert.strictEqual(api.app.activeDocument, null, 'no active document headlessly')
assert.strictEqual(api.app.foregroundColor.hex, '#ffffff', 'the default foreground hook')
assert.strictEqual(api.app.backgroundColor.hex, '#000000', 'the default background hook')

// The log hook captures the open() refusal.
{
  const logs: string[] = []
  setScriptHooks({ log: (msg) => { logs.push(msg) } })
  assert.strictEqual(api.app.open(), null, 'open refuses without browsing')
  assert.strictEqual(logs.length, 1, 'open logs once')
  assert.match(logs[0]!, /File > Open/, 'the log names the UI path')
}

// The colour hooks override the defaults.
setScriptHooks({ fg: () => '#ff0000', bg: () => '#00ff00' })
assert.strictEqual(api.app.foregroundColor.hex, '#ff0000', 'the foreground hook overrides')
assert.strictEqual(api.app.backgroundColor.hex, '#00ff00', 'the background hook overrides')

console.log('scripting-api: version/app surface, empty documents, open refusal logging and colour hook overrides verified.')