// Headless validation of the UXP plugin compatibility analysis in
// src/editor/plugins/compatibility.ts: analyzeUxpCompatibility (supported /
// unsupported API detection, coverage estimate, warnings) and
// uxpManifestToPlugin (manifest -> StoredPlugin with a sanitized id). Pure.
import assert from 'node:assert/strict'
import { analyzeUxpCompatibility, uxpManifestToPlugin } from '../src/editor/plugins/compatibility'

// analyzeUxpCompatibility on an empty input: no APIs, the no-command warning,
// and the 35% fallback coverage.
{
  const r = analyzeUxpCompatibility({}, '')
  assert.strictEqual(r.ecosystem, 'photoshop-uxp', 'the ecosystem is photoshop-uxp')
  assert.deepStrictEqual(r.supported, [], 'no supported APIs in empty code')
  assert.deepStrictEqual(r.unsupported, [], 'no unsupported APIs in empty code')
  assert.strictEqual(r.coverage, 35, 'empty evidence falls back to 35% coverage')
  assert.ok(r.warnings.some(w => /No command entrypoint/.test(w)), 'the no-command warning fires')
}

// analyzeUxpCompatibility with known supported/unsupported calls and a command
// entrypoint: deterministic coverage of 80%.
{
  const code = 'entrypoints.setup(() => {}); photoshop.imaging.getPixels(); uxp.shell.openExternal();'
  const r = analyzeUxpCompatibility({ entrypoints: [{ type: 'command' }] }, code)
  assert.ok(r.supported.includes('entrypoints.setup'), 'entrypoints.setup is reported supported')
  assert.ok(r.supported.includes('photoshop.imaging.getPixels'), 'imaging getPixels is reported supported')
  assert.ok(r.unsupported.includes('uxp.shell.openExternal'), 'openExternal is reported unsupported')
  assert.strictEqual(r.coverage, 80, '4 of 5 evidence items covered is 80%')
}

// analyzeUxpCompatibility flags a panel entrypoint and a non-Photoshop host.
{
  const r = analyzeUxpCompatibility({ entrypoints: [{ type: 'panel' }], host: { app: 'illustrator' } }, 'entrypoints.setup()')
  assert.ok(r.warnings.some(w => /panel entrypoint/.test(w)), 'a panel entrypoint is warned about')
  assert.ok(r.warnings.some(w => /not Photoshop/.test(w)), 'a non-Photoshop host is warned about')
}

// uxpManifestToPlugin: sanitized id, name/version defaults, sourceFormat, code.
{
  const p = uxpManifestToPlugin({ id: 'MyPlugin', name: 'My Plugin', version: '1.2.3' }, 'CODE', 'fb')
  assert.strictEqual(p.manifest.id, 'uxp-myplugin', 'the id is lowercased and prefixed')
  assert.strictEqual(p.manifest.name, 'My Plugin', 'the name comes from the manifest')
  assert.strictEqual(p.manifest.version, '1.2.3', 'the version comes from the manifest')
  assert.strictEqual(p.sourceFormat, 'uxp', 'the source format is uxp')
  assert.strictEqual(p.enabled, true, 'the imported plugin is enabled')
  assert.strictEqual(p.code, 'CODE', 'the code is preserved')
}
{
  const p = uxpManifestToPlugin({ id: 'A B!C' }, 'CODE', 'fb')
  assert.strictEqual(p.manifest.id, 'uxp-a-b-c', 'special characters collapse to dashes')
  assert.strictEqual(p.manifest.version, '0.0.0', 'a missing version defaults to 0.0.0')
  const q = uxpManifestToPlugin({}, 'CODE', 'fb')
  assert.strictEqual(q.manifest.id, 'uxp-fb', 'a bare manifest falls back to the given name')
}

console.log('UXP compatibility: analyzeUxpCompatibility detection/coverage/warnings and uxpManifestToPlugin mapping verified.')
