// Headless validation of gimpAvailable in src/editor/plugins/gimp-host.ts. It
// detects the native GIMP bridge (window.chaysPhotoStudio.gimpRuntime); with no
// window in Node it must report false, the correct headless fallback contract.
import assert from 'node:assert/strict'
import { gimpAvailable, listAllProcedures, getProcedureInfo } from '../src/editor/plugins/gimp-host'


assert.strictEqual(typeof gimpAvailable, 'function', 'gimpAvailable is a function')
assert.strictEqual(gimpAvailable(), false, 'no native bridge headlessly -> unavailable')

// With no native bridge, the host procedure API falls through to the browser
// registry: listAllProcedures returns the sorted PDB names, getProcedureInfo
// resolves a known procedure's arguments and returns undefined for unknown.
{
  const all = await listAllProcedures()
  assert.ok(all.includes('gimp-brightness-contrast') && all.includes('plug-in-gauss'), 'browser procedures listed')
  assert.ok(all.every((n, i) => i === 0 || all[i - 1].localeCompare(n) <= 0), 'sorted')
  const info = await getProcedureInfo('gimp-brightness-contrast')
  assert.strictEqual(info?.ok, true, 'known procedure info ok')
  assert.ok(Array.isArray(info?.arguments) && info.arguments.length > 0, 'procedure has arguments')
  assert.strictEqual(await getProcedureInfo('nope'), undefined, 'unknown procedure is undefined')
}

console.log('gimp-host: gimpAvailable fallback and browser-registry procedure list/info verified.')
