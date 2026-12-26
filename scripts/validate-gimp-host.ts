// Headless validation of gimpAvailable in src/editor/plugins/gimp-host.ts. It
// detects the native GIMP bridge (window.chaysPhotoStudio.gimpRuntime); with no
// window in Node it must report false, the correct headless fallback contract.
import assert from 'node:assert/strict'
import { gimpAvailable, gimpInfo, gimpListProcedures, gimpInspectProcedure, gimpRunProcedure, gimpRunSource, listAllProcedures, getProcedureInfo, runGimpProcedure, runGimpPipeline } from '../src/editor/plugins/gimp-host'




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

// runGimpProcedure's browser fallback: a GEGL op reports it needs canvas input,
// a known procedure runs (success), and an unknown name reports unavailable.
{
  const gegl = await runGimpProcedure('gegl:box-blur', {})
  assert.strictEqual(gegl.status, 'calling_error', 'gegl op needs canvas')
  assert.ok(/requires canvas input/.test(gegl.error ?? ''), 'gegl error message')
  const proc = await runGimpProcedure('gimp-brightness-contrast', { brightness: 10 })
  assert.strictEqual(proc.status, 'success', 'known procedure succeeds')
  const none = await runGimpProcedure('nope', {})
  assert.strictEqual(none.status, 'calling_error', 'unknown procedure unavailable')
  assert.ok(/not available in browser fallback/.test(none.error ?? ''), 'unavailable message')
}

// runGimpPipeline runs steps in order and stops at the first non-success step.
{
  const ok = await runGimpPipeline([{ name: 'gimp-brightness-contrast', params: {} }, { name: 'gimp-color-balance', params: {} }])
  assert.strictEqual(ok.length, 2, 'all steps run when all succeed')
  assert.ok(ok.every(r => r.status === 'success'), 'all succeed')
  const stopped = await runGimpPipeline([{ name: 'gimp-brightness-contrast', params: {} }, { name: 'nope', params: {} }, { name: 'gimp-color-balance', params: {} }])
  assert.strictEqual(stopped.length, 2, 'pipeline stops after the failing step')
  assert.strictEqual(stopped[1].status, 'calling_error', 'failing step status')
}

// Native bridge calls refuse headlessly: nativeBridge throws before any
// bridge access when window is undefined.
await assert.rejects(gimpInfo(), /GIMP runtime is available in Electron only/)
await assert.rejects(gimpListProcedures(), /GIMP runtime is available in Electron only/)
await assert.rejects(gimpInspectProcedure('gimp-brightness-contrast'), /GIMP runtime is available in Electron only/)
await assert.rejects(gimpRunProcedure('img.png', 'gimp-brightness-contrast', {}), /GIMP runtime is available in Electron only/)
await assert.rejects(gimpRunSource('img.png', 'scheme', '(gimp-message "x")'), /GIMP runtime is available in Electron only/)

console.log('gimp-host: gimpAvailable fallback, browser-registry procedure list/info, runGimpProcedure fallback, runGimpPipeline break-on-error and native-bridge refusals verified.')


