// Headless validation of the SAMPLE_PLUGINS catalog in
// src/editor/plugins/sample-plugins.ts — a pure data constant of three enabled
// sample plugins, each with an apply command and non-empty source code.
import assert from 'node:assert/strict'
import { SAMPLE_PLUGINS } from '../src/editor/plugins/sample-plugins'

assert.strictEqual(SAMPLE_PLUGINS.length, 3, 'three sample plugins')
{
  const ids = SAMPLE_PLUGINS.map(p => p.manifest.id)
  assert.deepStrictEqual(ids, ['sample-golden-hour', 'sample-auto-vignette', 'sample-duotone'], 'sample ids')
}
{
  // Every sample is enabled, exposes a single apply command, and carries code.
  for (const plugin of SAMPLE_PLUGINS) {
    assert.strictEqual(plugin.enabled, true, plugin.manifest.id + ' is enabled')
    assert.deepStrictEqual(plugin.commands.map(c => c.id), ['apply'], plugin.manifest.id + ' apply command')
    assert.ok(plugin.code.length > 0, plugin.manifest.id + ' has source code')
    assert.strictEqual(plugin.manifest.version, '1.0.0', plugin.manifest.id + ' version')
  }
}

console.log('sample-plugins: SAMPLE_PLUGINS catalog ids, enabled flags, apply commands, and code verified.')