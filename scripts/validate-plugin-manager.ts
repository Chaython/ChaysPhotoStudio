// Headless validation of parsePluginSource in src/editor/plugins/plugin-manager.ts.
// Pure text parsing: a JSON {manifest, code} bundle, a /*@zphoto {...}*/ header
// manifest, or a default manifest derived from the fallback file name.
import assert from 'node:assert/strict'
import { parsePluginSource, pluginManager } from '../src/editor/plugins/plugin-manager'

// A JSON bundle supplies both the manifest and the code verbatim.
{
  const plugin = parsePluginSource(JSON.stringify({ manifest: { id: 'x', name: 'X', permissions: [] }, code: 'console.log(1)' }), 'fallback.js')
  assert.strictEqual(plugin.manifest.id, 'x', 'json manifest id')
  assert.strictEqual(plugin.code, 'console.log(1)', 'json code passthrough')
}

// A /*@zphoto {...}*/ header provides the manifest; the code is the rest.
{
  const plugin = parsePluginSource('/* @zphoto {"id":"hdr","name":"H"} */\nconsole.log(2)', 'x.js')
  assert.strictEqual(plugin.manifest.id, 'hdr', 'header manifest id')
  assert.strictEqual(plugin.manifest.name, 'H', 'header manifest name')
  assert.ok(plugin.code.includes('console.log(2)'), 'code preserved')
}

// With no manifest, a default is derived from the fallback name: slug id and the
// extension stripped from the name.
{
  const plugin = parsePluginSource('plain code', 'My Plugin.js')
  assert.strictEqual(plugin.manifest.id, 'user-my-plugin-js', 'slugified fallback id')
  assert.strictEqual(plugin.manifest.name, 'My Plugin', 'extension stripped from name')
  assert.strictEqual(parsePluginSource('code', 'Plugin').manifest.id, 'user-plugin', 'no-extension fallback id')
}

// The manager surface is inert headlessly: an empty list, a subscribe that
// unsubscribes, and no-ops for unknown plugins.
assert.deepStrictEqual(pluginManager.list(), [], 'no plugins are installed headlessly')
{
  let calls = 0
  const off = pluginManager.onChange(() => { calls++ })
  assert.strictEqual(typeof off, 'function', 'onChange returns an unsubscribe')
  off()
  assert.strictEqual(calls, 0, 'an unsubscribed listener never fires')
}
await pluginManager.runCommand('missing-plugin', null)
await pluginManager.setPermissions('missing-plugin', [])
assert.deepStrictEqual(pluginManager.list(), [], 'unknown-plugin operations leave the list empty')

console.log('plugin-manager: parsePluginSource json/header/default manifest parsing and the inert manager surface verified.')