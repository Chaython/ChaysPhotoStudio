// Headless validation of the native tool host in
// src/editor/plugins/native-host.ts: with a minimal window stub and no
// chaysPhotoStudio bridge, the info/list calls no-op and the run/inspect
// calls refuse with the Electron-only messages.
import assert from 'node:assert/strict'
(globalThis as unknown as { window: unknown }).window = {}
import { nativeToolInfo, listNativeGeglOperations, runNativeGmic, runNativeGegl, inspectNativeOperation } from '../src/editor/plugins/native-host'

// Without the bridge, the read-only calls report no native tools.
assert.deepStrictEqual(await nativeToolInfo(), { electron: false, gmic: false, gegl: false }, 'no native tools headlessly')
assert.deepStrictEqual(await listNativeGeglOperations(), [], 'no GEGL operations headlessly')

// The mutating calls refuse with the Electron-only messages.
await assert.rejects(runNativeGmic('img.png', []), /only available in the Electron desktop build/)
await assert.rejects(runNativeGegl('img.png', 'blur', []), /only available in the Electron desktop build/)
await assert.rejects(inspectNativeOperation('gegl', 'blur'), /requires Electron/)

console.log('native-host: no-bridge info/list no-ops and Electron-only run/inspect rejections verified.')